import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSearch,
  Globe,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { ClaimRecord, EvidencePassage, PaperRecord } from '../types';
import { authenticatedApiFetch } from '../utils/sqlApiClient';
import type { ClaimVerification, ExternalSource, ResearchReport, ResearchStreamEvent } from '../research/types';

interface LiveVerificationPanelProps {
  activePaper?: PaperRecord | null;
  passages?: EvidencePassage[];
  initialQuery?: string;
  initialClaims?: string[];
  onAddDraftClaim?: (claim: ClaimRecord) => void;
}

const VERDICT_META: Record<
  ClaimVerification['verdict'],
  { label: string; color: string; bg: string; icon: React.ReactNode }
> = {
  supported: {
    label: 'Supported',
    color: '#24483C',
    bg: '#EDF3EE',
    icon: <CheckCircle2 className="w-3.5 h-3.5" />,
  },
  partially_supported: {
    label: 'Partially supported',
    color: '#8D5338',
    bg: '#FAF2EC',
    icon: <AlertTriangle className="w-3.5 h-3.5" />,
  },
  contradicted: {
    label: 'Contradicted',
    color: '#9B2C2C',
    bg: '#FDF0EE',
    icon: <XCircle className="w-3.5 h-3.5" />,
  },
  insufficient: {
    label: 'Needs review',
    color: '#4F5D55',
    bg: '#F2F5F1',
    icon: <FileSearch className="w-3.5 h-3.5" />,
  },
};

export const LiveVerificationPanel: React.FC<LiveVerificationPanelProps> = ({
  activePaper,
  passages = [],
  initialQuery = '',
  initialClaims = [],
  onAddDraftClaim,
}) => {
  const [mode, setMode] = useState<'web' | 'combined' | 'pdf'>(
    activePaper && passages.length > 0 && !initialQuery ? 'combined' : 'web'
  );
  const [query, setQuery] = useState(initialQuery || activePaper?.title || '');
  const [claimsInput, setClaimsInput] = useState(initialClaims.join('\n'));
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState<{ stage: string; message: string; percent: number } | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ResearchReport | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [activeResultTab, setActiveResultTab] = useState<'verifications' | 'sources' | 'gaps' | 'log'>('verifications');

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
      setMode('web');
    }
  }, [initialQuery]);

  useEffect(() => {
    if (initialClaims.length > 0) {
      setClaimsInput(initialClaims.join('\n'));
    }
  }, [initialClaims]);

  const paperPassages = activePaper
    ? passages.filter((p) => p.paper_id === activePaper.paper_id && p.verbatim_text.trim().length > 20)
    : [];

  const canRunPaperMode = Boolean(activePaper && paperPassages.length > 0);

  const handleRunVerification = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    setSavedNotice(null);
    setWarnings([]);
    setReport(null);

    const parsedClaims = claimsInput
      .split('\n')
      .map((c) => c.trim())
      .filter((c) => c.length >= 8)
      .slice(0, 10);

    const trimmedQuery = query.trim();

    if (mode === 'web' && trimmedQuery.length < 3 && parsedClaims.length === 0) {
      setError('Enter a clinical research question or at least one claim to verify.');
      return;
    }

    if (mode !== 'web' && !canRunPaperMode) {
      setError('Select a paper with extracted passages first, or switch to Question / Claims mode.');
      return;
    }

    setIsRunning(true);
    setProgress({ stage: 'init', message: 'Connecting to live literature pipeline…', percent: 4 });

    try {
      const payload: Record<string, any> = {
        mode,
        query: trimmedQuery || undefined,
        claims: parsedClaims.length > 0 ? parsedClaims : undefined,
      };

      if (mode !== 'web' && activePaper) {
        const groupedPages = paperPassages.map((p, idx) => ({
          page: p.pdf_page_index || idx + 1,
          text: p.verbatim_text.slice(0, 58_000),
          method: (p.extraction_status === 'OCR_UNVERIFIED' ? 'ocr' : 'text') as 'text' | 'ocr',
        }));
        payload.document = {
          filename: activePaper.filename || `${activePaper.title}.pdf`,
          pageCount: Math.max(activePaper.total_pages || 1, groupedPages.length),
          pages: groupedPages,
        };
      }

      const response = await authenticatedApiFetch('/api/research/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
        throw new Error(errData.error || `Verification failed (HTTP ${response.status}).`);
      }

      if (!response.body) {
        throw new Error('Streaming response unavailable.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          let event: ResearchStreamEvent | { type: 'ping' };
          try {
            event = JSON.parse(trimmed);
          } catch {
            continue;
          }

          if (event.type === 'progress') {
            setProgress({ stage: event.stage, message: event.message, percent: event.percent });
          } else if (event.type === 'warning') {
            setWarnings((prev) => (prev.includes(event.message) ? prev : [...prev, event.message]));
          } else if (event.type === 'error') {
            setError(event.message);
          } else if (event.type === 'report') {
            setReport(event.report);
            setProgress({ stage: 'done', message: 'Verification complete.', percent: 100 });
            setActiveResultTab('verifications');
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Live verification could not be completed.');
    } finally {
      setIsRunning(false);
    }
  };

  const handleExportReport = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `motiva-verification-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePromoteToClaim = (v: ClaimVerification) => {
    if (!onAddDraftClaim || !activePaper) return;
    const firstVerifiedPdf = v.pdfEvidence.find((c) => c.verified);
    const firstVerifiedExt = v.externalEvidence.find((e) => e.excerptVerified);
    const matchedPassage = firstVerifiedPdf
      ? paperPassages.find((p) => p.pdf_page_index === firstVerifiedPdf.page)
      : paperPassages[0];

    const newClaim: ClaimRecord = {
      claim_id: `claim_live_${Date.now().toString(36)}`,
      paper_id: activePaper.paper_id,
      claim_text: v.claim,
      evidence_ids: matchedPassage ? [matchedPassage.evidence_id] : [],
      exact_supporting_quote:
        firstVerifiedPdf?.quote || firstVerifiedExt?.excerpt || v.claim,
      population: 'NOT REPORTED',
      study_design: report?.document?.studyDesign || 'NOT REPORTED',
      intervention_or_exposure: 'NOT REPORTED',
      comparison: 'NOT REPORTED',
      outcome: 'NOT REPORTED',
      numbers_and_units: 'NOT REPORTED',
      limitations: report?.document?.limitations?.[0]?.statement || 'Verify limitations against primary source.',
      certainty_notes: `Live verification: ${v.verdict} (${v.confidence} confidence). ${v.rationale}`,
      risk_flags: v.verdict === 'contradicted' ? ['EXTERNAL_CONTRADICTION'] : [],
      review_status: 'DRAFT',
      reviewer_note: `Imported from live verification (${report?.sources.length || 0} sources checked). Human review required.`,
      updated_at: new Date().toISOString(),
    };
    onAddDraftClaim(newClaim);
    setSavedNotice('Added as an unapproved Draft Claim in the Claim Ledger.');
  };

  const sourceMap = new Map<string, ExternalSource>(
    (report?.sources || []).map((s) => [s.id, s])
  );

  return (
    <div className="space-y-6">
      {/* Header & Input Form */}
      <form
        onSubmit={handleRunVerification}
        className="bg-white border border-[#E3E9E3] rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-semibold text-[#252E29] tracking-tight flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#24483C]" />
              Live Literature Verification
            </h2>
            <p className="text-[13px] text-[#627067] mt-1">
              Checks claims and uploaded papers against PubMed, Europe PMC, Crossref, and WHO records with verbatim quote matching.
            </p>
          </div>

          <div className="inline-flex rounded-lg border border-[#E3E9E3] bg-[#F7F8F5] p-0.5 self-start">
            {[
              { id: 'web' as const, label: 'Search & verify', icon: <Globe className="w-3.5 h-3.5" /> },
              { id: 'combined' as const, label: 'Verify active paper', icon: <FileSearch className="w-3.5 h-3.5" /> },
              { id: 'pdf' as const, label: 'Paper audit only', icon: <Search className="w-3.5 h-3.5" /> },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium rounded-md transition-colors cursor-pointer ${
                  mode === opt.id
                    ? 'bg-white text-[#24483C] border border-[#DCE4DD]'
                    : 'text-[#627067] hover:text-[#252E29]'
                }`}
              >
                {opt.icon}
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {mode !== 'web' && (
          <div className="text-[12.5px] bg-[#F7F8F5] border border-[#E3E9E3] rounded-lg px-3.5 py-2.5 text-[#37423B] flex items-center justify-between gap-2">
            {canRunPaperMode && activePaper ? (
              <span>
                Active document: <strong className="font-semibold text-[#252E29]">{activePaper.title}</strong>
                <span className="text-[#627067]"> · {paperPassages.length} extracted passage{paperPassages.length === 1 ? '' : 's'}</span>
              </span>
            ) : (
              <span className="text-[#8D5338]">
                No extracted paper selected. Upload a PDF or import a PubMed/DOI link in Paper Intake first, or switch to Search & verify.
              </span>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-[12px] font-medium text-[#37423B]">
              {mode === 'web' ? 'Clinical question or topic' : 'Optional focus question'}
            </label>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g., Does semaglutide cause disproportionate lean mass loss vs fat loss?"
              className="w-full h-10 px-3.5 rounded-lg border border-[#DCE4DD] bg-[#FAFBF9] text-[13px] text-[#252E29] placeholder:text-[#86928A] focus:outline-none focus:border-[#24483C]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-medium text-[#37423B]">
              Specific claims to verify (one per line, optional)
            </label>
            <textarea
              rows={2}
              value={claimsInput}
              onChange={(e) => setClaimsInput(e.target.value)}
              placeholder="GLP-1 therapy preserves 100% of skeletal muscle mass without resistance training."
              className="w-full px-3.5 py-2 rounded-lg border border-[#DCE4DD] bg-[#FAFBF9] text-[13px] text-[#252E29] placeholder:text-[#86928A] focus:outline-none focus:border-[#24483C] resize-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[12px] text-[#627067]">
            Always pulls live metadata & abstracts. AI synthesis requires a server Gemini key; otherwise deterministic source matching is returned.
          </p>
          <button
            type="submit"
            disabled={isRunning || (mode !== 'web' && !canRunPaperMode)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#24483C] hover:bg-[#1B372E] disabled:opacity-50 text-white text-[13px] font-medium transition-colors cursor-pointer"
          >
            {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            {isRunning ? 'Verifying…' : 'Run live verification'}
          </button>
        </div>

        {/* Streaming Progress */}
        {isRunning && progress && (
          <div className="space-y-2 pt-2 border-t border-[#E3E9E3]">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-[#24483C] font-medium">{progress.message}</span>
              <span className="text-[#627067] tabular-nums">{progress.percent}%</span>
            </div>
            <div className="h-1.5 w-full bg-[#EDF1EC] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#24483C] transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(4, progress.percent))}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-[#FDF0EE] border border-[#EBCBC6] text-[#9B2C2C] text-[13px] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {savedNotice && (
          <div className="p-3 rounded-lg bg-[#EDF3EE] border border-[#C9D8CC] text-[#24483C] text-[13px] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{savedNotice}</span>
          </div>
        )}

        {warnings.length > 0 && (
          <div className="p-3 rounded-lg bg-[#FAF2EC] border border-[#EBD5C6] text-[#8D5338] text-[12.5px] space-y-1">
            {warnings.map((w, idx) => (
              <div key={idx} className="flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}
      </form>

      {/* Report Results */}
      {report && (
        <div className="bg-white border border-[#E3E9E3] rounded-xl overflow-hidden">
          {/* Summary Strip */}
          <div className="p-5 border-b border-[#E3E9E3] flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-[#FAFBF9]">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#627067]">
                <span className="font-semibold text-[#252E29]">
                  {report.aiAvailable ? 'AI-assisted verification' : 'Deterministic source check'}
                </span>
                <span>·</span>
                <span className="tabular-nums">{report.sources.length} sources retrieved</span>
                <span>·</span>
                <span className="tabular-nums">{report.verifications.length} claim{report.verifications.length === 1 ? '' : 's'} checked</span>
                {report.document?.metadataVerifiedBy === 'crossref' && (
                  <>
                    <span>·</span>
                    <span className="text-[#24483C] font-medium">Metadata verified via Crossref</span>
                  </>
                )}
              </div>
              {report.synthesis?.currentConsensus && (
                <p className="text-[13.5px] text-[#252E29] leading-relaxed max-w-4xl">
                  {report.synthesis.currentConsensus}
                </p>
              )}
              {report.synthesis?.evidenceStrength && (
                <p className="text-[12px] text-[#627067]">
                  Overall strength: <strong className="uppercase text-[#252E29]">{report.synthesis.evidenceStrength.grade.replace('_', ' ')}</strong> — {report.synthesis.evidenceStrength.rationale}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={handleExportReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE4DD] bg-white hover:bg-[#F7F8F5] text-[12px] font-medium text-[#252E29] shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
          </div>

          {/* Result Tabs */}
          <div className="px-5 border-b border-[#E3E9E3] flex items-center gap-6 overflow-x-auto">
            {[
              { id: 'verifications' as const, label: `Claims (${report.verifications.length})` },
              { id: 'sources' as const, label: `Sources (${report.sources.length})` },
              { id: 'gaps' as const, label: `Gaps & caveats (${(report.synthesis?.researchGaps.length || 0) + (report.synthesis?.methodologicalWeaknesses.length || 0)})` },
              { id: 'log' as const, label: `Search log (${report.searchLog.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveResultTab(tab.id)}
                className={`py-3 text-[13px] font-medium border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                  activeResultTab === tab.id
                    ? 'border-[#24483C] text-[#24483C]'
                    : 'border-transparent text-[#627067] hover:text-[#252E29]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="p-5">
            {activeResultTab === 'verifications' && (
              <div className="divide-y divide-[#E3E9E3]">
                {report.verifications.length === 0 ? (
                  <p className="text-[13px] text-[#627067] py-4">
                    No discrete claims were evaluated. Browse the Sources tab to review retrieved papers.
                  </p>
                ) : (
                  report.verifications.map((v) => {
                    const meta = VERDICT_META[v.verdict] || VERDICT_META.insufficient;
                    return (
                      <div key={v.claimId} className="py-4 first:pt-0 last:pb-0 space-y-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1 flex-1 min-w-[240px]">
                            <div className="flex flex-wrap items-center gap-2 text-[12px]">
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-medium"
                                style={{ color: meta.color, backgroundColor: meta.bg }}
                              >
                                {meta.icon}
                                {meta.label}
                              </span>
                              <span className="text-[#627067] capitalize">{v.confidence} confidence</span>
                              <span className="text-[#627067]">·</span>
                              <span className="text-[#627067]">{v.engine === 'ai' ? 'AI-evaluated' : 'Deterministic match'}</span>
                            </div>
                            <p className="text-[14px] font-medium text-[#252E29] leading-snug">
                              {v.claim}
                            </p>
                          </div>

                          {activePaper && onAddDraftClaim && (
                            <button
                              type="button"
                              onClick={() => handlePromoteToClaim(v)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#DCE4DD] bg-[#F7F8F5] hover:bg-[#EDF3EE] text-[12px] font-medium text-[#24483C] cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Add as draft claim
                            </button>
                          )}
                        </div>

                        <p className="text-[13px] text-[#4F5D55] leading-relaxed">{v.rationale}</p>

                        {v.externalEvidence.length > 0 && (
                          <div className="space-y-1.5 pt-1">
                            {v.externalEvidence.map((ev, idx) => {
                              const src = sourceMap.get(ev.sourceId);
                              return (
                                <div
                                  key={idx}
                                  className="pl-3 border-l-2 border-[#DCE4DD] text-[12.5px] text-[#37423B] space-y-0.5"
                                >
                                  <p className="italic">“{ev.excerpt}”</p>
                                  <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[#627067]">
                                    <span className="font-medium capitalize text-[#252E29]">{ev.stance}</span>
                                    <span>·</span>
                                    <span>{ev.excerptVerified ? 'Verbatim excerpt verified' : 'Excerpt unverified'}</span>
                                    {src && (
                                      <>
                                        <span>·</span>
                                        <a
                                          href={src.url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="text-[#24483C] hover:underline inline-flex items-center gap-1"
                                        >
                                          {src.title.slice(0, 56)}{src.title.length > 56 ? '…' : ''} ({src.year || 'n.d.'})
                                          <ExternalLink className="w-3 h-3" />
                                        </a>
                                      </>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {activeResultTab === 'sources' && (
              <div className="divide-y divide-[#E3E9E3]">
                {report.sources.length === 0 ? (
                  <p className="text-[13px] text-[#627067] py-4">No external sources retrieved for this run.</p>
                ) : (
                  report.sources.map((src) => (
                    <div key={src.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                      <div className="flex items-start justify-between gap-3">
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[14px] font-medium text-[#24483C] hover:underline leading-snug inline-flex items-center gap-1.5"
                        >
                          {src.title}
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        </a>
                        <span className="text-[11.5px] font-mono text-[#627067] shrink-0">{src.id}</span>
                      </div>
                      <div className="text-[12px] text-[#627067] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{src.authors || 'Authors not listed'}</span>
                        <span>·</span>
                        <span>{src.journal || src.providers.join(', ')}</span>
                        {src.year && (
                          <>
                            <span>·</span>
                            <span className="tabular-nums">{src.year}</span>
                          </>
                        )}
                        <span>·</span>
                        <span className="capitalize">{src.evidenceType.replace(/_/g, ' ')}</span>
                        {src.pmid && (
                          <>
                            <span>·</span>
                            <span className="font-mono">PMID {src.pmid}</span>
                          </>
                        )}
                        {src.doi && (
                          <>
                            <span>·</span>
                            <span className="font-mono">{src.doi}</span>
                          </>
                        )}
                      </div>
                      {src.abstract && src.contentOrigin !== 'metadata_only' && (
                        <p className="text-[12.5px] text-[#4F5D55] line-clamp-3 leading-relaxed">
                          {src.abstract}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {activeResultTab === 'gaps' && (
              <div className="space-y-5">
                {!report.synthesis ? (
                  <p className="text-[13px] text-[#627067]">
                    No synthesis caveats available for this run. Configure GEMINI_API_KEY on the server to generate GRADE-style synthesis and research gap analysis.
                  </p>
                ) : (
                  <>
                    {report.synthesis.researchGaps.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-[13px] font-semibold text-[#252E29]">Research gaps</h3>
                        {report.synthesis.researchGaps.map((g, i) => (
                          <div key={i} className="p-3 rounded-lg bg-[#F7F8F5] border border-[#E3E9E3] text-[13px]">
                            <div className="font-medium text-[#252E29]">
                              {g.gap} <span className="text-[11.5px] font-normal text-[#627067]">· {g.type}</span>
                            </div>
                            <p className="text-[#4F5D55] mt-1">{g.rationale}</p>
                          </div>
                        ))}
                      </div>
                    )}
                    {report.synthesis.methodologicalWeaknesses.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-[13px] font-semibold text-[#252E29]">Methodological limitations</h3>
                        {report.synthesis.methodologicalWeaknesses.map((w, i) => (
                          <div key={i} className="p-3 rounded-lg bg-[#FAF2EC] border border-[#EBD5C6] text-[13px]">
                            <div className="font-medium text-[#252E29]">{w.weakness}</div>
                            <p className="text-[#624838] mt-1">{w.rationale}</p>
                          </div>
                        ))}
                      </div>
                    )}
                    {report.synthesis.outdatedConclusions.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-[13px] font-semibold text-[#252E29]">Potentially outdated conclusions</h3>
                        {report.synthesis.outdatedConclusions.map((o, i) => (
                          <div key={i} className="p-3 rounded-lg bg-[#FDF0EE] border border-[#EBCBC6] text-[13px]">
                            <div className="font-medium text-[#9B2C2C]">{o.statement}</div>
                            <p className="text-[#7A2F2F] mt-1">{o.rationale}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {activeResultTab === 'log' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12.5px]">
                  <thead>
                    <tr className="border-b border-[#E3E9E3] text-[#627067]">
                      <th className="py-2 pr-4 font-medium">Provider</th>
                      <th className="py-2 pr-4 font-medium">Query</th>
                      <th className="py-2 pr-4 font-medium">Returned</th>
                      <th className="py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3E9E3]">
                    {report.searchLog.map((entry, idx) => (
                      <tr key={idx}>
                        <td className="py-2 pr-4 font-medium text-[#252E29] capitalize">{entry.provider}</td>
                        <td className="py-2 pr-4 text-[#4F5D55]">{entry.query}</td>
                        <td className="py-2 pr-4 tabular-nums">{entry.returned}</td>
                        <td className="py-2">
                          {entry.status === 'ok' ? (
                            <span className="text-[#24483C]">OK</span>
                          ) : entry.status === 'skipped' ? (
                            <span className="text-[#627067]">{entry.detail || 'Skipped'}</span>
                          ) : (
                            <span className="text-[#9B2C2C]">{entry.detail || 'Error'}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
