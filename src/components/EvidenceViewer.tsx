import React, { useState } from 'react';
import { EvidencePassage, PaperRecord, ClaimRecord } from '../types';
import {
  Search,
  BookOpen,
  Plus,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Quote,
  CheckCircle2,
  FileText,
  ExternalLink,
} from 'lucide-react';

interface EvidenceViewerProps {
  activePaper: PaperRecord | null;
  passages: EvidencePassage[];
  claims: ClaimRecord[];
  highlightEvidenceId?: string | null;
  onFormulateClaim: (passage: EvidencePassage) => void;
  onNavigateToReview: () => void;
  onVerifyPassage: (passage: EvidencePassage) => void;
}

export const EvidenceViewer: React.FC<EvidenceViewerProps> = ({
  activePaper,
  passages,
  claims,
  highlightEvidenceId,
  onFormulateClaim,
  onNavigateToReview,
  onVerifyPassage,
}) => {
  const [selectedPageIndex, setSelectedPageIndex] = useState<number>(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSection, setSelectedSection] = useState<string>('ALL');
  const [selectedPassageId, setSelectedPassageId] = useState<string | null>(
    highlightEvidenceId || null
  );

  if (!activePaper) {
    return (
      <div className="max-w-2xl mx-auto py-20 px-4 text-center space-y-4">
        <div className="w-14 h-14 mx-auto rounded-full bg-[#E3E9E3]/40 flex items-center justify-center text-[#24483C]">
          <BookOpen className="w-7 h-7" />
        </div>
        <h3 className="font-serif text-xl font-bold text-[#252E29]">No Active Scientific Paper</h3>
        <p className="text-xs text-[#627067] max-w-md mx-auto leading-relaxed">
          Please ingest or select a scientific paper in the library to inspect verbatim evidence passages and verify source provenance.
        </p>
      </div>
    );
  }

  const paperPassages = passages.filter((p) => p.paper_id === activePaper.paper_id);
  const totalPages = Math.max(
    activePaper.total_pages || 1,
    ...paperPassages.map((p) => p.pdf_page_index)
  );

  // Filter passages for current page
  const pagePassages = paperPassages.filter((p) => p.pdf_page_index === selectedPageIndex);
  const filteredPassages = (
    selectedSection === 'ALL'
      ? pagePassages
      : pagePassages.filter((p) => p.section === selectedSection)
  ).filter((p) =>
    searchQuery === ''
      ? true
      : p.verbatim_text.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const activePassage =
    paperPassages.find((p) => p.evidence_id === selectedPassageId) ||
    filteredPassages[0] ||
    paperPassages[0] ||
    null;

  const linkedClaimsToActive = activePassage
    ? claims.filter((c) => c.evidence_ids.includes(activePassage.evidence_id))
    : [];

  const sections = ['ALL', 'Abstract', 'Methods', 'Results', 'Discussion', 'Limitations', 'Other'];

  return (
    <div className="max-w-[1500px] mx-auto p-4 sm:p-6 space-y-6">
      {/* 01. Desk Header & Toolbar */}
      <div className="bg-[#FFFFFF] border border-[#E3E9E3] p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-xs shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 bg-[#24483C] text-[#EDF3EE] text-[10px] font-mono font-bold uppercase rounded-xs">
              EVIDENCE STITCH
            </span>
            <h2 className="font-serif text-lg font-bold text-[#252E29] tracking-tight">
              Verbatim Evidence & Source Provenance
            </h2>
          </div>
          <p className="text-xs text-[#627067] leading-relaxed">
            Examine verbatim document passages extracted page by page from{' '}
            <span className="font-semibold text-[#252E29]">{activePaper.title}</span>.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onNavigateToReview}
            className="px-4 py-2 text-xs font-semibold bg-[#24483C] hover:bg-[#1B372D] text-[#FFFFFF] rounded-xs flex items-center gap-2 cursor-pointer transition-colors shadow-xs"
          >
            <span>Proceed to Doctor Review</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 02. Two-Column Workspace: Left Page & Passages Explorer, Right Passage Provenance Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Galley Proof Document View (7 Cols) */}
        <div className="lg:col-span-7 bg-[#FFFFFF] border border-[#E3E9E3] rounded-xs shadow-xs flex flex-col overflow-hidden">
          {/* Page Pagination Strip */}
          <div className="p-3 border-b border-[#E3E9E3] flex flex-wrap items-center justify-between gap-2 bg-[#F7F8F5]">
            <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
              <span className="text-[10px] font-mono uppercase text-[#627067] font-bold mr-1 shrink-0">
                PDF Page:
              </span>
              {Array.from({ length: totalPages }).map((_, i) => {
                const pageNum = i + 1;
                const isSelected = selectedPageIndex === pageNum;
                const pageCount = paperPassages.filter((p) => p.pdf_page_index === pageNum).length;
                return (
                  <button
                    key={pageNum}
                    onClick={() => setSelectedPageIndex(pageNum)}
                    className={`w-7 h-7 text-xs font-mono font-medium rounded-xs border transition-colors cursor-pointer flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'bg-[#24483C] text-[#FFFFFF] border-[#24483C] font-bold shadow-xs'
                        : pageCount > 0
                        ? 'bg-[#FFFFFF] text-[#252E29] border-[#E3E9E3] hover:bg-[#F2F5F1]'
                        : 'bg-transparent text-[#627067]/40 border-transparent hover:border-[#E3E9E3]'
                    }`}
                  >
                    {pageNum}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                disabled={selectedPageIndex <= 1}
                onClick={() => setSelectedPageIndex((prev) => Math.max(1, prev - 1))}
                className="p-1.5 border border-[#E3E9E3] bg-[#FFFFFF] hover:bg-[#F2F5F1] disabled:opacity-30 rounded-xs cursor-pointer text-[#252E29]"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                disabled={selectedPageIndex >= totalPages}
                onClick={() => setSelectedPageIndex((prev) => Math.min(totalPages, prev + 1))}
                className="p-1.5 border border-[#E3E9E3] bg-[#FFFFFF] hover:bg-[#F2F5F1] disabled:opacity-30 rounded-xs cursor-pointer text-[#252E29]"
                aria-label="Next page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Section Filter and Search */}
          <div className="p-3 border-b border-[#E3E9E3] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 text-xs bg-[#FFFFFF]">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[#627067] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search verbatim text on this page..."
                className="w-full bg-[#F7F8F5] border border-[#E3E9E3] text-xs py-1.5 pl-8 pr-3 text-[#252E29] rounded-xs focus:outline-hidden focus:border-[#24483C]"
              />
            </div>

            <div className="flex items-center gap-1 text-[10px] font-mono overflow-x-auto py-0.5">
              {sections.map((sec) => (
                <button
                  key={sec}
                  onClick={() => setSelectedSection(sec)}
                  className={`px-2 py-1 rounded-xs transition-colors cursor-pointer whitespace-nowrap font-medium ${
                    selectedSection === sec
                      ? 'bg-[#24483C] text-[#FFFFFF] font-bold shadow-xs'
                      : 'text-[#627067] hover:text-[#252E29] hover:bg-[#F7F8F5]'
                  }`}
                >
                  {sec}
                </button>
              ))}
            </div>
          </div>

          {/* Verbatim Passages List on Selected Page */}
          <div className="divide-y divide-[#E3E9E3] max-h-[680px] overflow-y-auto">
            {filteredPassages.length > 0 ? (
              filteredPassages.map((passage) => {
                const isSelected = activePassage?.evidence_id === passage.evidence_id;
                const linkedCount = claims.filter((c) =>
                  c.evidence_ids.includes(passage.evidence_id)
                ).length;

                return (
                  <div
                    key={passage.evidence_id}
                    id={passage.evidence_id}
                    onClick={() => setSelectedPassageId(passage.evidence_id)}
                    className={`p-4 transition-colors cursor-pointer space-y-2 ${
                      isSelected
                        ? 'bg-[#F7F8F5] border-l-3 border-[#24483C]'
                        : 'hover:bg-[#F7F8F5]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#627067]">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[#24483C]">
                          Page {passage.pdf_page_index}
                        </span>
                        <span>·</span>
                        <span className="text-[#252E29] font-bold uppercase tracking-wider">
                          {passage.section}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {linkedCount > 0 ? (
                          <span className="text-[#24483C] font-bold flex items-center gap-1">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            {linkedCount} claim{linkedCount === 1 ? '' : 's'} linked
                          </span>
                        ) : (
                          <span className="text-[#627067]">Unlinked</span>
                        )}
                        <span>·</span>
                        <span>{passage.char_count} chars</span>
                        {passage.extraction_status === 'OCR_UNVERIFIED' && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                            OCR · VERIFY
                          </span>
                        )}
                        {passage.extraction_status === 'OCR_VERIFIED' && (
                          <span className="rounded-full bg-[#24483C]/15 px-2 py-0.5 font-semibold text-[#24483C]">
                            OCR · CHECKED
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="font-serif text-xs leading-relaxed text-[#252E29]">
                      {passage.verbatim_text}
                    </p>
                  </div>
                );
              })
            ) : (
              <div className="p-10 text-center text-[#627067] text-xs">
                No extracted passages found on Page {selectedPageIndex} matching this filter.
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Active Passage Detail & Claims Formulation Desk (5 Cols) */}
        <div className="lg:col-span-5 bg-[#FFFFFF] border border-[#E3E9E3] p-5 sm:p-6 space-y-5 rounded-xs shadow-xs sticky top-20">
          {activePassage ? (
            <>
              <div className="flex items-center justify-between border-b border-[#E3E9E3] pb-3 text-xs">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#627067] font-bold">
                  EVIDENCE PROVENANCE
                </span>
                <span className="font-mono text-[10px] text-[#627067]">
                  ID: {activePassage.evidence_id.substring(0, 16)}...
                </span>
              </div>

              {activePassage.extraction_status === 'OCR_UNVERIFIED' && (
                <div className="rounded-xs border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                  <p className="font-semibold">AI transcription · human check required</p>
                  <p className="mt-1 leading-relaxed">
                    Compare this text with page {activePassage.pdf_page_index} in the original PDF. Claims linked to this passage stay blocked until you confirm the transcription.
                  </p>
                  <button
                    type="button"
                    onClick={() => onVerifyPassage(activePassage)}
                    className="mt-2 rounded-xs bg-amber-900 px-3 py-1.5 font-semibold text-white transition-colors hover:bg-amber-800"
                  >
                    Mark transcription checked against PDF
                  </button>
                </div>
              )}
              {activePassage.extraction_status === 'OCR_VERIFIED' && (
                <p className="text-xs font-medium text-[#24483C]">
                  Transcription checked against the source by {activePassage.reviewed_by || 'a reviewer'}.
                </p>
              )}

              {/* Passage Verbatim Quotation */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#627067] font-bold flex items-center gap-1">
                    <Quote className="w-3.5 h-3.5 text-[#C47B5A]" />
                    VERBATIM PASSAGE TEXT
                  </span>
                  <span className="text-[10px] font-mono text-[#627067]">
                    p. {activePassage.pdf_page_index} ({activePassage.section})
                  </span>
                </div>

                <div className="p-4 bg-[#F7F8F5] border-l-3 border-[#24483C] font-serif text-xs italic leading-relaxed text-[#252E29] rounded-r-xs">
                  "{activePassage.verbatim_text}"
                </div>
              </div>

              {/* Formulate Action Button */}
              <button
                onClick={() => onFormulateClaim(activePassage)}
                className="w-full py-2.5 px-3 text-xs font-semibold bg-[#24483C] hover:bg-[#1B372D] text-[#FFFFFF] rounded-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-xs"
              >
                <Plus className="w-3.5 h-3.5 text-[#FFFFFF]" />
                <span>Formulate Health Claim from this Passage</span>
              </button>

              {/* Linked Claims List */}
              <div className="border-t border-[#E3E9E3] pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#627067] font-bold">
                    DERIVED HEALTH CLAIMS ({linkedClaimsToActive.length})
                  </span>
                </div>

                {linkedClaimsToActive.length > 0 ? (
                  <div className="space-y-2">
                    {linkedClaimsToActive.map((claim) => (
                      <div
                        key={claim.claim_id}
                        className="p-3 border border-[#E3E9E3] bg-[#F7F8F5] text-xs space-y-1.5 rounded-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className={`text-[9px] font-mono px-1.5 py-0.5 rounded-xs font-bold uppercase ${
                              claim.review_status === 'HUMAN_APPROVED'
                                ? 'bg-[#24483C]/15 text-[#24483C]'
                                : 'bg-[#E3E9E3]/60 text-[#252E29]'
                            }`}
                          >
                            {claim.review_status.replace(/_/g, ' ')}
                          </span>
                          <span className="text-[10px] font-mono text-[#627067]">
                            {claim.study_design}
                          </span>
                        </div>
                        <p className="font-serif font-semibold text-[#252E29] leading-snug">
                          {claim.claim_text}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-4 text-center text-[#627067] text-xs bg-[#F7F8F5] border border-dashed border-[#E3E9E3] rounded-xs">
                    No claims have been formulated from this specific passage yet.
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-[#627067] text-xs">
              Select an extracted passage to inspect provenance.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
