import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { EvidencePassage, PaperRecord } from '../types';
import { authenticatedApiFetch } from './sqlApiClient';

// Configure PDF.js worker using Vite asset URL
if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;
}

export interface ExtractionResult {
  paper: PaperRecord;
  passages: EvidencePassage[];
  warnings: string[];
  hasScannedPages: boolean;
}

async function transcribePageWithAI(page: pdfjsLib.PDFPageProxy, pageNumber: number): Promise<string> {
  const originalViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(1.6, 1800 / Math.max(originalViewport.width, originalViewport.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');

  if (!context) throw new Error('Canvas is unavailable for OCR rendering.');

  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, canvasContext: context, viewport }).promise;
  const imageBase64 = canvas.toDataURL('image/jpeg', 0.82).split(',')[1];
  canvas.width = 0;
  canvas.height = 0;

  const response = await authenticatedApiFetch('/api/ocr-page', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64, pageNumber }),
  });

  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || `OCR failed for page ${pageNumber}.`);
  }

  const result = await response.json();
  return typeof result.text === 'string' ? result.text.trim() : '';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function reconstructPageLines(contentItems: any[]): string {
  const lines: { y: number; parts: { x: number; str: string }[] }[] = [];
  for (const item of contentItems) {
    if (!item || !('str' in item) || !item.str.trim()) continue;
    const y = Math.round(item.transform?.[5] ?? 0);
    const x = Math.round(item.transform?.[4] ?? 0);
    const existing = lines.find((l) => Math.abs(l.y - y) <= 2.5);
    if (existing) {
      existing.parts.push({ x, str: item.str });
    } else {
      lines.push({ y, parts: [{ x, str: item.str }] });
    }
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .map((line) =>
      line.parts
        .sort((a, b) => a.x - b.x)
        .map((p) => p.str)
        .join(' ')
        .replace(/\s{2,}/g, ' ')
        .trim()
    )
    .filter(Boolean)
    .join('\n');
}

function classifySection(text: string, pageNumber: number): EvidencePassage['section'] {
  const head = text.slice(0, 350).toLowerCase();
  const full = text.toLowerCase();
  if (/^\s*abstract\b|\nabstract\b/.test(head)) return 'Abstract';
  if (/^\s*(materials and )?methods?\b|\n(materials and )?methods?\b|\bstudy design\b/.test(head)) return 'Methods';
  if (/^\s*results?\b|\nresults?\b|\bfindings\b/.test(head)) return 'Results';
  if (/^\s*discussion\b|\ndiscussion\b|\bconclusions?\b/.test(head)) return 'Discussion';
  if (/\blimitations?\b|\bstrengths and limitations\b/.test(head)) return 'Limitations';
  if (/^\s*introduction\b|\nintroduction\b|\bbackground\b/.test(head)) return 'Introduction';
  if (pageNumber === 1) return 'Abstract';
  if (/\blimitations?\b/.test(full)) return 'Limitations';
  if (/\btable\s+\d|\b95%\s*ci\b|\bp\s*[<=>]\s*0?\.\d+/.test(full)) return 'Results';
  if (/\brandomiz|\bdouble-blind|\bparticipants\b/.test(full)) return 'Methods';
  return 'Other';
}

/**
 * Extracts structured evidence passages and metadata from a PDF file.
 * Strategy: PDF.js (with metadata & line preservation) -> optional AI OCR for scanned pages -> Server /api/parse-pdf fallback -> Honest error passage
 */
export async function extractPdfDocument(
  file: File,
  onProgress?: (percent: number, message: string) => void,
  options: { useAiOcr?: boolean } = { useAiOcr: true }
): Promise<ExtractionResult> {
  const paperId = 'paper_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 6);
  const warnings: string[] = [];

  onProgress?.(5, 'Reading PDF file...');
  const arrayBuffer = await file.arrayBuffer();

  onProgress?.(15, 'Initializing PDF parser...');
  let pdfDoc: pdfjsLib.PDFDocumentProxy | null = null;
  let pdfJsFailed = false;

  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer.slice(0)),
      useWorkerFetch: true,
    });
    pdfDoc = await loadingTask.promise;
  } catch (err: any) {
    console.warn('PDF.js could not open document, trying server fallback:', err?.message || err);
    pdfJsFailed = true;
  }

  // Tier 1: PDF.js extraction
  if (pdfDoc && !pdfJsFailed) {
    try {
      const numPages = pdfDoc.numPages;
      let pdfMetaTitle = '';
      let pdfMetaAuthor = '';
      try {
        const meta = await pdfDoc.getMetadata();
        const info = (meta?.info || {}) as Record<string, any>;
        if (typeof info.Title === 'string' && info.Title.trim().length > 6) {
          pdfMetaTitle = info.Title.trim();
        }
        if (typeof info.Author === 'string' && info.Author.trim().length > 2) {
          pdfMetaAuthor = info.Author.trim();
        }
      } catch {
        // Optional metadata read
      }

      if (numPages > 0) {
        const passages: EvidencePassage[] = [];
        let scannedPagesCount = 0;
        let ocrPagesAttempted = 0;
        let fullAccumulatedText = '';

        for (let i = 1; i <= numPages; i++) {
          const percent = Math.round(15 + (i / numPages) * 75);
          onProgress?.(percent, `Reading page ${i} of ${numPages}...`);

          try {
            const page = await pdfDoc.getPage(i);
            const textContent = await page.getTextContent();
            const pageText = reconstructPageLines(textContent.items as any[]);
            let passageText = pageText;
            const charCount = pageText.replace(/\s+/g, '').length;
            let extractionStatus: EvidencePassage['extraction_status'] = 'OK';

            if (charCount < 20) {
              extractionStatus = 'NO_TEXT';
              scannedPagesCount++;
              warnings.push(`Page ${i} has no usable text layer.`);
            } else if (charCount < 150) {
              extractionStatus = 'LOW_CONFIDENCE';
              scannedPagesCount++;
            }

            if (options.useAiOcr && charCount < 150) {
              if (ocrPagesAttempted >= 20) {
                if (ocrPagesAttempted === 20) {
                  warnings.push('AI OCR is limited to 20 pages per document. Review remaining pages manually.');
                  ocrPagesAttempted++;
                }
              } else {
                ocrPagesAttempted++;
                onProgress?.(percent, `Running OCR on low-text page ${i} of ${numPages}...`);
                try {
                  const transcribedText = await transcribePageWithAI(page, i);
                  if (transcribedText.length >= 20) {
                    passageText = transcribedText;
                    extractionStatus = 'OCR_UNVERIFIED';
                    warnings.push(`Page ${i} was transcribed with AI OCR — verify against the original PDF.`);
                  }
                } catch (ocrError) {
                  const reason = ocrError instanceof Error ? ocrError.message : 'OCR service unavailable.';
                  warnings.push(`Page ${i} OCR skipped: ${reason}`);
                }
              }
            }

            fullAccumulatedText += '\n\n' + passageText;

            passages.push({
              evidence_id: `ev_${paperId}_p${i}`,
              paper_id: paperId,
              pdf_page_index: i,
              printed_page_label_if_known: `p. ${i}`,
              section: classifySection(passageText, i),
              verbatim_text: passageText || '[No searchable text layer on this page. Enable AI OCR (requires server key) or paste the excerpt manually.]',
              extraction_status: extractionStatus,
              char_count: passageText.length,
            });
            page.cleanup();
          } catch (pageErr: any) {
            warnings.push(`Page ${i} extraction fault: ${pageErr?.message || 'Text stream issue'}`);
            passages.push({
              evidence_id: `ev_${paperId}_p${i}`,
              paper_id: paperId,
              pdf_page_index: i,
              printed_page_label_if_known: `p. ${i}`,
              section: 'Other',
              verbatim_text: `[Unable to read text layer for page ${i}]`,
              extraction_status: 'NO_TEXT',
              char_count: 0,
            });
          }
        }

        await (pdfDoc as { destroy?: () => Promise<void> }).destroy?.();
        onProgress?.(95, 'Preparing page-anchored evidence...');
        if (scannedPagesCount > 0 && !options.useAiOcr) {
          warnings.push('Some pages had little or no text. Enable AI OCR and re-upload, or paste key excerpts manually.');
        }

        return buildPaperResult(
          paperId,
          file.name,
          file.size,
          numPages,
          fullAccumulatedText,
          passages,
          warnings,
          scannedPagesCount > 0,
          { metaTitle: pdfMetaTitle, metaAuthor: pdfMetaAuthor }
        );
      }
    } catch (e) {
      console.warn('PDF.js loop failed, trying server fallback:', e);
    }
  }

  // Tier 2: Real server /api/parse-pdf fallback (if under 18 MB)
  if (file.size <= 18 * 1024 * 1024) {
    try {
      onProgress?.(55, 'Attempting server-side PDF extraction...');
      const base64 = arrayBufferToBase64(arrayBuffer);
      const response = await authenticatedApiFetch('/api/parse-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, base64 }),
      });
      if (response.ok) {
        const data = await response.json();
        if (data?.paper && Array.isArray(data?.passages) && data.passages.length > 0) {
          onProgress?.(100, 'Server PDF extraction complete.');
          return {
            paper: data.paper,
            passages: data.passages,
            warnings: data.paper.extraction_warnings || [],
            hasScannedPages: Boolean(data.paper.has_unreadable_pages),
          };
        }
      } else {
        const errData = await response.json().catch(() => ({}));
        if (errData?.error) warnings.push(errData.error);
      }
    } catch (serverErr) {
      warnings.push(serverErr instanceof Error ? serverErr.message : 'Server PDF fallback unavailable.');
    }
  } else {
    warnings.push('File exceeds the 18 MB server fallback limit.');
  }

  // Tier 3: Honest fallback explaining next step
  const fallbackPassages: EvidencePassage[] = [
    {
      evidence_id: `ev_${paperId}_p1`,
      paper_id: paperId,
      pdf_page_index: 1,
      printed_page_label_if_known: 'p. 1',
      section: 'Abstract',
      verbatim_text: '[PDF could not be parsed automatically. Switch to "Paste Text" or "Import URL / DOI" to bring in verified excerpts.]',
      extraction_status: 'NO_TEXT',
      char_count: 0,
    },
  ];
  if (!warnings.length) {
    warnings.push('This PDF appears to be scanned, encrypted, or restricted. Use "Paste Text" or "Import URL / DOI" instead.');
  }

  return buildPaperResult(paperId, file.name, file.size, 1, file.name, fallbackPassages, warnings, true);
}

function buildPaperResult(
  paperId: string,
  filename: string,
  filesize: number,
  numPages: number,
  fullText: string,
  passages: EvidencePassage[],
  warnings: string[],
  hasScannedPages: boolean,
  metaHints: { metaTitle?: string; metaAuthor?: string } = {}
): ExtractionResult {
  const doiMatch = fullText.match(/\b10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+\b/);
  const foundDoi = doiMatch ? doiMatch[0].replace(/[.;,)]+$/, '') : '';

  let detectedJournal = 'Not detected';
  if (/\bthe lancet\b|lancet diabetes/i.test(fullText)) detectedJournal = 'The Lancet';
  else if (/new england journal of medicine|\bnejm\b/i.test(fullText)) detectedJournal = 'New England Journal of Medicine';
  else if (/\bjama\b|journal of the american medical/i.test(fullText)) detectedJournal = 'JAMA';
  else if (/nature medicine/i.test(fullText)) detectedJournal = 'Nature Medicine';
  else if (/cell metabolism/i.test(fullText)) detectedJournal = 'Cell Metabolism';
  else if (/\bbmj\b|british medical journal/i.test(fullText)) detectedJournal = 'The BMJ';
  else if (/american journal of clinical nutrition|\bajcn\b/i.test(fullText)) detectedJournal = 'Am J Clin Nutr';
  else if (/diabetes care/i.test(fullText)) detectedJournal = 'Diabetes Care';

  // Prefer year in first page header (before references) over random citations
  const firstPageText = passages[0]?.verbatim_text || fullText.slice(0, 2500);
  const currentYear = new Date().getFullYear() + 1;
  const headerYears = [...firstPageText.matchAll(/\b(19[89]\d|20[0-3]\d)\b/g)]
    .map((m) => parseInt(m[1], 10))
    .filter((y) => y >= 1980 && y <= currentYear);
  const detectedYear = headerYears.length > 0 ? String(Math.max(...headerYears)) : 'Not detected';

  const cleanBaseName = filename.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
  const candidateLines = firstPageText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= 18 && l.length <= 200)
    .filter((l) => !/^(downloaded from|copyright|doi:|http|www\.|original article|research article|open access|vol\.|volume|issn|received|accepted)/i.test(l));

  const detectedTitle =
    metaHints.metaTitle && !/microsoft word|untitled|acrobat/i.test(metaHints.metaTitle)
      ? metaHints.metaTitle
      : candidateLines[0] || cleanBaseName;

  const paper: PaperRecord = {
    paper_id: paperId,
    title: detectedTitle,
    authors: metaHints.metaAuthor || 'Not extracted — verify manually',
    journal: detectedJournal,
    year: detectedYear,
    doi: foundDoi,
    is_metadata_verified: false,
    filename,
    filesize_bytes: filesize,
    uploaded_at: new Date().toISOString(),
    total_pages: Math.max(1, numPages),
    is_demo: false,
    extraction_warnings: warnings,
    has_unreadable_pages: hasScannedPages,
  };

  return { paper, passages, warnings, hasScannedPages };
}

/**
 * Full-document extraction for the research analyst: every page, line structure preserved
 * (keeps table rows intact), AI OCR for scanned/low-text pages. Text only leaves the browser,
 * so the server never holds the PDF binary in memory.
 */
export async function extractPdfPagesForResearch(
  file: File,
  onProgress?: (percent: number, message: string) => void
): Promise<{ pageCount: number; pages: { page: number; text: string; method: 'text' | 'ocr' }[]; warnings: string[] }> {
  const warnings: string[] = [];
  const pdfDoc = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: { page: number; text: string; method: 'text' | 'ocr' }[] = [];
  let ocrCount = 0;
  for (let i = 1; i <= pdfDoc.numPages; i++) {
    onProgress?.(Math.round((i / pdfDoc.numPages) * 100), `Reading page ${i} of ${pdfDoc.numPages}`);
    const page = await pdfDoc.getPage(i);
    const content = await page.getTextContent();
    const lines: { y: number; parts: string[] }[] = [];
    for (const item of content.items as any[]) {
      if (!('str' in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5]);
      const line = lines.find((l) => Math.abs(l.y - y) <= 2);
      if (line) line.parts.push(item.str); else lines.push({ y, parts: [item.str] });
    }
    let text = lines.sort((a, b) => b.y - a.y).map((l) => l.parts.join(' ').replace(/\s{2,}/g, ' ')).join('\n');
    let method: 'text' | 'ocr' = 'text';
    if (text.replace(/\s/g, '').length < 150) {
      if (ocrCount < 20) {
        ocrCount++;
        onProgress?.(Math.round((i / pdfDoc.numPages) * 100), `Running OCR on scanned page ${i}`);
        try {
          const ocr = await transcribePageWithAI(page, i);
          if (ocr.length > text.length) { text = ocr; method = 'ocr'; }
        } catch (error) {
          warnings.push(`OCR failed on page ${i}: ${error instanceof Error ? error.message : 'unavailable'}`);
        }
      } else if (ocrCount === 20) {
        ocrCount++;
        warnings.push('OCR is limited to 20 pages per document.');
      }
    }
    pages.push({ page: i, text: text.slice(0, 60_000), method });
    page.cleanup();
  }
  await (pdfDoc as { destroy?: () => Promise<void> }).destroy?.();
  return { pageCount: pages.length, pages, warnings };
}

/**
 * Creates manual paper entry when user pastes text from a research paper
 */
export function createManualPaperEntry(
  title: string,
  journal: string,
  year: string,
  doi: string,
  rawText: string
): ExtractionResult {
  const paperId = 'paper_manual_' + Date.now().toString(36);
  const paragraphs = rawText.split(/\n\s*\n/).filter((p) => p.trim().length > 0);

  const passages: EvidencePassage[] = paragraphs.map((para, index) => {
    const pageIndex = Math.floor(index / 2) + 1;
    let section: EvidencePassage['section'] = 'Results';
    const lower = para.toLowerCase();
    if (index === 0 || lower.includes('abstract')) section = 'Abstract';
    else if (lower.includes('method') || lower.includes('design')) section = 'Methods';
    else if (lower.includes('discuss') || lower.includes('conclude')) section = 'Discussion';
    else if (lower.includes('limit') || lower.includes('caveat')) section = 'Limitations';

    return {
      evidence_id: `ev_${paperId}_p${pageIndex}_s${index + 1}`,
      paper_id: paperId,
      pdf_page_index: pageIndex,
      printed_page_label_if_known: `p. ${pageIndex}`,
      section,
      verbatim_text: para.trim(),
      extraction_status: 'MANUAL_ENTRY',
      char_count: para.trim().length,
    };
  });

  const paper: PaperRecord = {
    paper_id: paperId,
    title: title || 'Ingested Research Paper',
    authors: 'Not supplied',
    journal: journal || 'Not supplied',
    year: year || 'Not supplied',
    doi: doi || '',
    is_metadata_verified: false,
    filename: 'ingested_paper_text.txt',
    filesize_bytes: rawText.length,
    uploaded_at: new Date().toISOString(),
    total_pages: Math.max(1, Math.ceil(passages.length / 2)),
    is_demo: false,
    extraction_warnings: [],
    has_unreadable_pages: false,
  };

  return {
    paper,
    passages: passages.length > 0 ? passages : [
      {
        evidence_id: `ev_${paperId}_p1`,
        paper_id: paperId,
        pdf_page_index: 1,
        printed_page_label_if_known: 'p. 1',
        section: 'Abstract',
        verbatim_text: rawText.trim() || 'No text provided.',
        extraction_status: 'MANUAL_ENTRY',
        char_count: rawText.trim().length,
      },
    ],
    warnings: [],
    hasScannedPages: false,
  };
}

/**
 * Ingest paper via public URL / PubMed / DOI link
 */
export async function extractPaperFromUrl(
  url: string,
  onProgress?: (percent: number, message: string) => void
): Promise<ExtractionResult> {
  onProgress?.(15, `Fetching research publication from ${url}...`);

  const response = await authenticatedApiFetch('/api/ingest-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({ error: 'Failed to fetch paper URL' }));
    throw new Error(errorData.error || `HTTP ${response.status} fetching paper`);
  }

  onProgress?.(80, 'Processing scientific passages and citations...');
  const data = await response.json();
  onProgress?.(100, 'URL publication ingested successfully.');

  return {
    paper: data.paper,
    passages: data.passages,
    warnings: data.warnings || [],
    hasScannedPages: false,
  };
}
