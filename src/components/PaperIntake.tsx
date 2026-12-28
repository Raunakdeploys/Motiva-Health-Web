import React, { useState, useRef } from 'react';
import { PaperRecord, EvidencePassage } from '../types';
import {
  extractPdfDocument,
  createManualPaperEntry,
  extractPaperFromUrl,
} from '../utils/pdfExtractor';
import {
  FileUp,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  Edit2,
  ArrowRight,
  ClipboardPaste,
  Check,
  X,
  Loader2,
  Link2,
  ShieldCheck,
} from 'lucide-react';

interface PaperIntakeProps {
  papers: PaperRecord[];
  activePaper: PaperRecord | null;
  passages: EvidencePassage[];
  onAddPaper: (paper: PaperRecord, passages: EvidencePassage[]) => Promise<string | void> | string | void;
  onUpdatePaper: (paper: PaperRecord) => void;
  onDeletePaper: (paperId: string) => void;
  onSelectPaper: (paperId: string) => void;
  onNavigateToEvidence: () => void;
  onNavigateToVerify?: (query?: string) => void;
  onLoadDemo?: () => void;
}

const SAMPLE_STUDIES = [
  {
    id: 'paper_glp1_muscle_2024',
    title: 'Once-Weekly Semaglutide in Adults with Overweight or Obesity',
    summary: 'Synthetic fixture for testing page anchors, numeric checks, caveats, and human review gates.',
  },
  {
    id: 'paper_south_asian_phenotype_2024',
    title: "Insulin Resistance & The 'Thin-Fat' South Asian Phenotype",
    summary: 'Synthetic population-scope fixture for testing generalization and demographic flags.',
  },
  {
    id: 'paper_metabolic_adaptation_2024',
    title: 'Persistent Metabolic Adaptation 6 Years After Crash Dieting',
    summary: 'Synthetic time-course fixture for testing timeframe and causal-language checks.',
  },
];

export const PaperIntake: React.FC<PaperIntakeProps> = ({
  papers,
  activePaper,
  passages,
  onAddPaper,
  onUpdatePaper,
  onDeletePaper,
  onSelectPaper,
  onNavigateToEvidence,
  onNavigateToVerify,
  onLoadDemo,
}) => {
  const [intakeTab, setIntakeTab] = useState<'pdf' | 'url' | 'paste'>('pdf');
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressPercent, setProgressPercent] = useState(0);
  const [progressMessage, setProgressMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [useAiOcr, setUseAiOcr] = useState(true);

  // URL / DOI / PubMed state
  const [sourceUrl, setSourceUrl] = useState('');

  // Manual text paste state
  const [manualTitle, setManualTitle] = useState('');
  const [manualJournal, setManualJournal] = useState('');
  const [manualYear, setManualYear] = useState(new Date().getFullYear().toString());
  const [manualDoi, setManualDoi] = useState('');
  const [manualText, setManualText] = useState('');

  // Metadata editor & inline delete confirmation
  const [editingPaper, setEditingPaper] = useState<PaperRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSelectSample = (sampleId: string) => {
    const exists = papers.some((p) => p.paper_id === sampleId);
    if (exists) {
      onSelectPaper(sampleId);
    } else if (onLoadDemo) {
      onLoadDemo();
    } else {
      setErrorMessage('Load the benchmark dataset from the sidebar to inspect this sample.');
    }
  };

  const handleFileDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await processSelectedFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (file) {
      await processSelectedFile(file);
      input.value = '';
    }
  };

  const processSelectedFile = async (file: File) => {
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setErrorMessage('Please upload a research publication in PDF format (.pdf).');
      return;
    }

    const MAX_SIZE_BYTES = 25 * 1024 * 1024;
    if (file.size > MAX_SIZE_BYTES) {
      setErrorMessage(`File exceeds the 25 MB limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`);
      return;
    }

    setIsProcessing(true);
    setProgressPercent(5);
    setProgressMessage('Reading PDF file…');

    try {
      const result = await extractPdfDocument(
        file,
        (percent, msg) => {
          setProgressPercent(percent);
          setProgressMessage(msg);
        },
        { useAiOcr }
      );

      const notice = await onAddPaper(result.paper, result.passages);
      const summary = [
        notice || `Imported ${result.passages.length} page${result.passages.length === 1 ? '' : 's'}.`,
        ...result.warnings,
      ]
        .filter(Boolean)
        .join(' ');
      setSuccessMessage(summary);
    } catch (err: any) {
      setErrorMessage(
        err?.message ||
          'Extraction failed. If this PDF is scanned or encrypted, try "Import URL / DOI" or "Paste Text".'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = sourceUrl.trim();
    if (!trimmed) {
      setErrorMessage('Enter a PubMed URL, PMC URL, PMID, or DOI.');
      return;
    }
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsProcessing(true);
    setProgressPercent(15);
    setProgressMessage('Fetching publication metadata and source text…');

    try {
      const result = await extractPaperFromUrl(trimmed, (percent, msg) => {
        setProgressPercent(percent);
        setProgressMessage(msg);
      });
      const notice = await onAddPaper(result.paper, result.passages);
      setSuccessMessage(
        [
          notice || `Imported "${result.paper.title}" (${result.passages.length} verified passages).`,
          ...result.warnings,
        ]
          .filter(Boolean)
          .join(' ')
      );
      setSourceUrl('');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not ingest publication from that URL or DOI.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim()) {
      setErrorMessage('Paste at least one verbatim excerpt before adding a document.');
      return;
    }

    setIsProcessing(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const result = createManualPaperEntry(
        manualTitle.trim() || 'Manually Ingested Research Paper',
        manualJournal.trim() || 'Unverified Source',
        manualYear.trim(),
        manualDoi.trim(),
        manualText.trim()
      );
      const notice = await onAddPaper(result.paper, result.passages);
      setSuccessMessage(notice || `Saved ${result.passages.length} manual excerpt${result.passages.length === 1 ? '' : 's'}.`);
      setManualTitle('');
      setManualJournal('');
      setManualDoi('');
      setManualText('');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not save the pasted excerpt.');
    } finally {
      setIsProcessing(false);
    }
  };

  const saveMetadataEdits = () => {
    if (!editingPaper) return;
    onUpdatePaper({
      ...editingPaper,
      is_metadata_verified: true,
    });
    setEditingPaper(null);
  };

  const currentPassages = activePaper
    ? passages.filter((p) => p.paper_id === activePaper.paper_id)
    : [];

  const pageHealth = currentPassages.reduce(
    (acc, p) => {
      if (p.extraction_status === 'OK') acc.ok += 1;
      else if (p.extraction_status === 'OCR_UNVERIFIED') acc.ocr += 1;
      else if (p.extraction_status === 'MANUAL_ENTRY') acc.manual += 1;
      else acc.warn += 1;
      return acc;
    },
    { ok: 0, ocr: 0, manual: 0, warn: 0 }
  );

  return (
    <div className="max-w-[1240px] mx-auto p-4 sm:p-6 md:p-8 space-y-6">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="font-serif text-[28px] sm:text-[32px] leading-tight text-[#252E29] tracking-tight">
          Paper Intake
        </h1>
        <p className="text-[13.5px] text-[#627067] max-w-2xl">
          Upload a clinical PDF, pull a study directly by PubMed/PMC/DOI, or paste verbatim excerpts. Every passage stays linked to its source for downstream verification.
        </p>
      </div>

      {/* Unified 3-tab Intake Panel */}
      <section className="bg-white border border-[#E3E9E3] rounded-xl overflow-hidden">
        <div className="px-5 border-b border-[#E3E9E3] flex flex-wrap items-center gap-6 bg-[#FAFBF9]">
          {[
            { id: 'pdf' as const, label: 'Upload PDF', icon: <FileUp className="w-3.5 h-3.5" /> },
            { id: 'url' as const, label: 'Import URL / DOI / PubMed', icon: <Link2 className="w-3.5 h-3.5" /> },
            { id: 'paste' as const, label: 'Paste Text', icon: <ClipboardPaste className="w-3.5 h-3.5" /> },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setIntakeTab(tab.id);
                setErrorMessage(null);
              }}
              className={`py-3.5 text-[13px] font-medium border-b-2 inline-flex items-center gap-2 transition-colors cursor-pointer ${
                intakeTab === tab.id
                  ? 'border-[#24483C] text-[#24483C]'
                  : 'border-transparent text-[#627067] hover:text-[#252E29]'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          {intakeTab === 'pdf' && (
            <>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleFileDrop}
                onClick={() => !isProcessing && fileInputRef.current?.click()}
                className={`py-12 px-4 text-center border border-dashed rounded-xl transition-colors cursor-pointer ${
                  isDragging
                    ? 'border-[#24483C] bg-[#EDF3EE]/60'
                    : 'border-[#CFD9CF] bg-[#F7F8F5] hover:border-[#24483C]/60'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={handleFileInputChange}
                  className="hidden"
                />
                <FileUp className="w-7 h-7 mx-auto text-[#627067] mb-2.5" />
                <p className="text-[14px] font-medium text-[#252E29]">
                  Drop a research PDF here, or click to browse
                </p>
                <p className="text-[12px] text-[#627067] mt-1">
                  Extracts page-anchored text in-browser with table line preservation · Max 25 MB
                </p>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <label className="flex items-start gap-2.5 text-[12.5px] text-[#37423B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useAiOcr}
                    onChange={(e) => setUseAiOcr(e.target.checked)}
                    className="mt-0.5 accent-[#24483C]"
                  />
                  <span>
                    Attempt server-side OCR on scanned/low-text pages (up to 20 pages; requires a configured server AI key)
                  </span>
                </label>

                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 bg-[#24483C] hover:bg-[#1B372E] disabled:opacity-50 text-white rounded-lg text-[13px] font-medium inline-flex items-center gap-2 shrink-0 cursor-pointer transition-colors"
                >
                  <FileUp className="w-4 h-4" />
                  Select PDF
                </button>
              </div>
            </>
          )}

          {intakeTab === 'url' && (
            <form onSubmit={handleUrlSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[12.5px] font-medium text-[#37423B]">
                  PubMed URL, PubMed Central URL, DOI, or PMID
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="e.g. 10.1056/NEJMoa2032183 or https://pubmed.ncbi.nlm.nih.gov/33567185/"
                    className="flex-1 h-10 px-3.5 rounded-lg border border-[#DCE4DD] bg-[#FAFBF9] text-[13px] text-[#252E29] placeholder:text-[#86928A] focus:outline-none focus:border-[#24483C]"
                  />
                  <button
                    type="submit"
                    disabled={isProcessing || !sourceUrl.trim()}
                    className="h-10 px-5 bg-[#24483C] hover:bg-[#1B372E] disabled:opacity-50 text-white rounded-lg text-[13px] font-medium inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer transition-colors"
                  >
                    {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                    Fetch & Verify
                  </button>
                </div>
                <p className="text-[12px] text-[#627067]">
                  Accepted sources: PubMed, PubMed Central (open full-text XML), and Crossref/DOI.org abstracts. Only verbatim substrings from the retrieved source are saved.
                </p>
              </div>
            </form>
          )}

          {intakeTab === 'paste' && (
            <form onSubmit={handleManualSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[12px] font-medium text-[#37423B]">Study title</label>
                  <input
                    type="text"
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                    placeholder="e.g. Once-Weekly Semaglutide in Adults..."
                    className="w-full h-9 px-3 rounded-lg border border-[#DCE4DD] bg-[#FAFBF9] text-[13px] focus:outline-none focus:border-[#24483C]"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[#37423B]">Journal</label>
                  <input
                    type="text"
                    value={manualJournal}
                    onChange={(e) => setManualJournal(e.target.value)}
                    placeholder="NEJM, Lancet…"
                    className="w-full h-9 px-3 rounded-lg border border-[#DCE4DD] bg-[#FAFBF9] text-[13px] focus:outline-none focus:border-[#24483C]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[#37423B]">Year</label>
                  <input
                    type="text"
                    value={manualYear}
                    onChange={(e) => setManualYear(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-[#DCE4DD] bg-[#FAFBF9] text-[13px] tabular-nums focus:outline-none focus:border-[#24483C]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[12px] font-medium text-[#37423B]">DOI (optional)</label>
                <input
                  type="text"
                  value={manualDoi}
                  onChange={(e) => setManualDoi(e.target.value)}
                  placeholder="10.xxxx/..."
                  className="w-full h-9 px-3 rounded-lg border border-[#DCE4DD] bg-[#FAFBF9] text-[13px] font-mono focus:outline-none focus:border-[#24483C]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[12px] font-medium text-[#37423B]">
                  Verbatim excerpts (separate paragraphs with a blank line)
                </label>
                <textarea
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  rows={6}
                  placeholder="Paste Abstract, Methods, Results, or Limitations text directly from the paper…"
                  className="w-full px-3 py-2.5 rounded-lg border border-[#DCE4DD] bg-[#FAFBF9] text-[13px] leading-relaxed focus:outline-none focus:border-[#24483C]"
                  required
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isProcessing}
                  className="px-4 py-2 bg-[#24483C] hover:bg-[#1B372E] disabled:opacity-50 text-white rounded-lg text-[13px] font-medium cursor-pointer transition-colors"
                >
                  Save Excerpts
                </button>
              </div>
            </form>
          )}

          {/* Progress */}
          {isProcessing && (
            <div className="p-3.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-lg space-y-2">
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="flex items-center gap-2 text-[#24483C] font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {progressMessage}
                </span>
                <span className="text-[#627067] tabular-nums">{progressPercent}%</span>
              </div>
              <div className="h-1.5 bg-[#E3E9E3] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#24483C] transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="p-3.5 rounded-lg bg-[#FDF0EE] border border-[#EBCBC6] text-[#9B2C2C] text-[13px] flex items-start gap-2.5" role="alert">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div className="p-3.5 rounded-lg bg-[#EDF3EE] border border-[#C9D8CC] text-[#24483C] text-[13px] flex items-start gap-2.5" role="status">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMessage}</span>
            </div>
          )}
        </div>
      </section>

      {/* Active Document Summary */}
      {activePaper && (
        <section className="bg-white border border-[#E3E9E3] rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-[12px] text-[#627067] flex flex-wrap items-center gap-2">
              <span className="font-medium text-[#252E29]">Active document</span>
              <span>·</span>
              {activePaper.is_metadata_verified ? (
                <span className="text-[#24483C] inline-flex items-center gap-1 font-medium">
                  <Check className="w-3.5 h-3.5" /> Metadata verified
                </span>
              ) : (
                <span className="text-[#8D5338] font-medium">Metadata unverified</span>
              )}
              {activePaper.is_demo && (
                <>
                  <span>·</span>
                  <span className="text-[#8D5338]">Synthetic sample</span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingPaper(activePaper)}
                className="px-3 py-1.5 text-[12.5px] font-medium border border-[#DCE4DD] bg-white hover:bg-[#F7F8F5] text-[#252E29] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit2 className="w-3.5 h-3.5 text-[#627067]" />
                Edit metadata
              </button>
              {onNavigateToVerify && (
                <button
                  type="button"
                  onClick={() => onNavigateToVerify(activePaper.title)}
                  className="px-3 py-1.5 text-[12.5px] font-medium border border-[#DCE4DD] bg-[#FAFBF9] hover:bg-[#EDF3EE] text-[#24483C] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Verify live
                </button>
              )}
              <button
                type="button"
                onClick={onNavigateToEvidence}
                className="px-3.5 py-1.5 text-[12.5px] font-medium bg-[#24483C] hover:bg-[#1B372E] text-white rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                Open desk ({currentPassages.length})
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div>
            <h2 className="font-serif text-[22px] text-[#252E29] leading-snug">
              {activePaper.title}
            </h2>
            <p className="text-[12.5px] text-[#627067] mt-1">
              {activePaper.authors} · {activePaper.journal || 'Journal not specified'} · {activePaper.year || 'Year unknown'}
              {activePaper.doi ? ` · DOI: ${activePaper.doi}` : ''}
            </p>
          </div>

          {/* Extraction breakdown */}
          <div className="pt-3 border-t border-[#E3E9E3] grid grid-cols-2 sm:grid-cols-4 gap-4 text-[12.5px]">
            <div>
              <span className="text-[#627067] block">Pages</span>
              <span className="text-[18px] font-semibold text-[#252E29] tabular-nums">{activePaper.total_pages}</span>
            </div>
            <div>
              <span className="text-[#627067] block">Text passages</span>
              <span className="text-[18px] font-semibold text-[#24483C] tabular-nums">{pageHealth.ok + pageHealth.manual}</span>
            </div>
            <div>
              <span className="text-[#627067] block">OCR passages</span>
              <span className="text-[18px] font-semibold text-[#8D5338] tabular-nums">{pageHealth.ocr}</span>
            </div>
            <div>
              <span className="text-[#627067] block">Needs review</span>
              <span className={`text-[18px] font-semibold tabular-nums ${pageHealth.warn > 0 ? 'text-[#9B2C2C]' : 'text-[#252E29]'}`}>
                {pageHealth.warn}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* Synthetic Benchmark Fixtures */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[14px] font-semibold text-[#252E29]">
            Synthetic sample fixtures
          </h3>
          <span className="text-[12px] text-[#627067]">For workflow testing only — not clinical records</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {SAMPLE_STUDIES.map((study) => {
            const isActive = activePaper?.paper_id === study.id;
            return (
              <button
                key={study.id}
                type="button"
                onClick={() => handleSelectSample(study.id)}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between gap-3 ${
                  isActive
                    ? 'bg-[#EDF3EE]/50 border-[#24483C]'
                    : 'bg-white border-[#E3E9E3] hover:border-[#B9C8BC]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="text-[11.5px] text-[#627067] flex items-center justify-between">
                    <span>Synthetic sample</span>
                    {isActive && <span className="text-[#24483C] font-medium">Active</span>}
                  </div>
                  <div className="font-serif text-[16px] leading-snug text-[#252E29]">
                    {study.title}
                  </div>
                  <p className="text-[12px] text-[#627067] leading-relaxed">{study.summary}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Document Library */}
      <section className="bg-white border border-[#E3E9E3] rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[14px] font-semibold text-[#252E29]">
            Document library
          </h3>
          <span className="text-[12px] text-[#627067] tabular-nums">
            {papers.length} document{papers.length === 1 ? '' : 's'}
          </span>
        </div>

        {papers.length === 0 ? (
          <p className="text-[13px] text-[#627067] py-4">
            No documents loaded yet. Upload a PDF, import a DOI/PubMed link, or select a sample fixture above.
          </p>
        ) : (
          <div className="divide-y divide-[#E3E9E3]">
            {papers.map((p) => {
              const isCurrent = p.paper_id === activePaper?.paper_id;
              const isConfirming = confirmDeleteId === p.paper_id;
              return (
                <div
                  key={p.paper_id}
                  className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-[12px] text-[#627067] flex flex-wrap items-center gap-1.5">
                      <span>{p.year || 'n.d.'}</span>
                      <span>·</span>
                      <span>{p.journal || 'Unspecified journal'}</span>
                      {p.is_demo && (
                        <>
                          <span>·</span>
                          <span className="text-[#8D5338]">Synthetic</span>
                        </>
                      )}
                      {isCurrent && (
                        <>
                          <span>·</span>
                          <span className="text-[#24483C] font-medium">Active</span>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectPaper(p.paper_id)}
                      className="text-left font-medium text-[14px] text-[#252E29] hover:text-[#24483C] cursor-pointer block truncate max-w-full"
                    >
                      {p.title}
                    </button>
                  </div>

                  <div className="shrink-0 flex items-center gap-2">
                    {!isCurrent && !isConfirming && (
                      <button
                        type="button"
                        onClick={() => onSelectPaper(p.paper_id)}
                        className="px-2.5 py-1 text-[12px] font-medium border border-[#DCE4DD] hover:bg-[#F7F8F5] text-[#252E29] rounded-lg cursor-pointer"
                      >
                        Select
                      </button>
                    )}

                    {isConfirming ? (
                      <div className="inline-flex items-center gap-1.5">
                        <span className="text-[12px] text-[#9B2C2C]">Delete?</span>
                        <button
                          type="button"
                          onClick={() => {
                            onDeletePaper(p.paper_id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2.5 py-1 text-[12px] font-medium bg-[#9B2C2C] text-white rounded-lg cursor-pointer"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 text-[12px] border border-[#DCE4DD] text-[#627067] rounded-lg cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(p.paper_id)}
                        className="p-1.5 text-[#627067] hover:text-[#9B2C2C] rounded-lg hover:bg-[#FDF0EE] cursor-pointer transition-colors"
                        title="Remove document"
                        aria-label={`Remove ${p.title}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Metadata Edit Modal */}
      {editingPaper && (
        <div className="fixed inset-0 z-50 bg-[#1B221E]/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E9E3] max-w-lg w-full p-6 space-y-4 rounded-xl shadow-lg">
            <div className="flex items-center justify-between border-b border-[#E3E9E3] pb-3">
              <h3 className="font-serif text-[20px] text-[#252E29]">Edit publication metadata</h3>
              <button
                type="button"
                onClick={() => setEditingPaper(null)}
                className="text-[#627067] hover:text-[#252E29] p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-[13px]">
              <div>
                <label className="text-[12px] font-medium text-[#37423B] block mb-1">Title</label>
                <input
                  type="text"
                  value={editingPaper.title}
                  onChange={(e) => setEditingPaper({ ...editingPaper, title: e.target.value })}
                  className="w-full h-9 px-3 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg focus:outline-none focus:border-[#24483C]"
                />
              </div>
              <div>
                <label className="text-[12px] font-medium text-[#37423B] block mb-1">Authors</label>
                <input
                  type="text"
                  value={editingPaper.authors}
                  onChange={(e) => setEditingPaper({ ...editingPaper, authors: e.target.value })}
                  className="w-full h-9 px-3 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg focus:outline-none focus:border-[#24483C]"
                />
              </div>
              <div>
                <label className="text-[12px] font-medium text-[#37423B] block mb-1">Journal</label>
                <input
                  type="text"
                  value={editingPaper.journal}
                  onChange={(e) => setEditingPaper({ ...editingPaper, journal: e.target.value })}
                  className="w-full h-9 px-3 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg focus:outline-none focus:border-[#24483C]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[12px] font-medium text-[#37423B] block mb-1">Year</label>
                  <input
                    type="text"
                    value={editingPaper.year}
                    onChange={(e) => setEditingPaper({ ...editingPaper, year: e.target.value })}
                    className="w-full h-9 px-3 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg tabular-nums focus:outline-none focus:border-[#24483C]"
                  />
                </div>
                <div>
                  <label className="text-[12px] font-medium text-[#37423B] block mb-1">DOI</label>
                  <input
                    type="text"
                    value={editingPaper.doi}
                    onChange={(e) => setEditingPaper({ ...editingPaper, doi: e.target.value })}
                    className="w-full h-9 px-3 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg font-mono focus:outline-none focus:border-[#24483C]"
                  />
                </div>
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-[#E3E9E3]">
                <button
                  type="button"
                  onClick={() => setEditingPaper(null)}
                  className="px-3.5 py-1.5 border border-[#DCE4DD] hover:bg-[#F7F8F5] text-[#252E29] rounded-lg text-[13px] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveMetadataEdits}
                  className="px-4 py-1.5 bg-[#24483C] hover:bg-[#1B372E] text-white rounded-lg text-[13px] font-medium cursor-pointer"
                >
                  Save & mark verified
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
