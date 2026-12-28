import React from 'react';
import {
  CarouselContent,
  ClaimRecord,
  EvidenceAuditReport,
  EvidencePassage,
  PaperRecord,
  ReelContent,
  StaticPostContent,
} from '../types';
import { downloadJsonFile } from '../utils/exportUtils';
import {
  Download,
  FileCheck,
  CheckCircle,
  AlertTriangle,
  XCircle,
  ShieldCheck,
  Printer,
  Quote,
  BookOpen,
} from 'lucide-react';

interface EvidenceReportViewProps {
  activePaper: PaperRecord | null;
  passages: EvidencePassage[];
  claims: ClaimRecord[];
  carousel: CarouselContent | null;
  staticPost: StaticPostContent | null;
  reel: ReelContent | null;
}

export const EvidenceReportView: React.FC<EvidenceReportViewProps> = ({
  activePaper,
  passages,
  claims,
  carousel,
  staticPost,
  reel,
}) => {
  if (!activePaper) {
    return (
      <div className="max-w-2xl mx-auto py-20 px-4 text-center space-y-4">
        <div className="w-14 h-14 mx-auto rounded-full bg-[#E3E9E3]/40 flex items-center justify-center text-[#24483C]">
          <BookOpen className="w-7 h-7" />
        </div>
        <h3 className="font-serif text-xl font-bold text-[#252E29]">No Paper Selected for Report</h3>
        <p className="text-xs text-[#627067] max-w-md mx-auto leading-relaxed">
          Please select or ingest a scientific paper to generate a clinical traceability and evidence audit report.
        </p>
      </div>
    );
  }

  const paperPassages = passages.filter((p) => p.paper_id === activePaper.paper_id);
  const paperClaims = claims.filter((c) => c.paper_id === activePaper.paper_id);

  const approvedClaims = paperClaims.filter((c) => c.review_status === 'HUMAN_APPROVED');
  const flaggedClaims = paperClaims.filter((c) => c.review_status === 'FLAGGED');
  const blockedClaims = paperClaims.filter((c) => c.review_status === 'BLOCKED');

  const overallStatus =
    blockedClaims.length > 0
      ? 'CONTAINS_BLOCKERS'
      : approvedClaims.length > 0
      ? 'VERIFIED_READY'
      : 'PENDING_HUMAN_APPROVAL';

  const reportData: EvidenceAuditReport = {
    generated_at: new Date().toISOString(),
    paper: activePaper,
    total_claims: paperClaims.length,
    approved_claims_count: approvedClaims.length,
    flagged_claims_count: flaggedClaims.length,
    blocked_claims_count: blockedClaims.length,
    claims: paperClaims,
    evidence_passages: paperPassages,
    generated_deliverables: {
      carousel: carousel || undefined,
      static_post: staticPost || undefined,
      reel: reel || undefined,
    },
    overall_status: overallStatus,
    disclaimer:
      'MOTIVA / Evidence Studio is an editorial research instrument for scientific content verification. It does not provide clinical certification, medical diagnoses, or treatment recommendations. Automated checks establish evidence traceability, not clinical truth.',
  };

  const handleDownloadReport = () => {
    downloadJsonFile(
      `motiva-evidence-report-${activePaper.paper_id}.json`,
      reportData
    );
  };

  return (
    <div className="max-w-[1400px] mx-auto p-4 sm:p-6 space-y-6">
      {/* 01. Desk Header & Print Actions */}
      <div className="bg-[#FFFFFF] border border-[#E3E9E3] p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-xs shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 bg-[#24483C] text-[#EDF3EE] text-[10px] font-mono font-bold uppercase rounded-xs">
              REPORT EXPORT
            </span>
            <h2 className="font-serif text-lg font-bold text-[#252E29] tracking-tight">
              Evidence Traceability Report
            </h2>
          </div>
          <p className="text-xs text-[#627067] leading-relaxed">
            Complete audit trail connecting published text, page citations, validation findings, and approved assets.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => window.print()}
            className="px-3.5 py-2 text-xs font-medium text-[#252E29] bg-[#FFFFFF] hover:bg-[#F2F5F1] border border-[#E3E9E3] rounded-xs flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs"
          >
            <Printer className="w-3.5 h-3.5 text-[#627067]" />
            <span>Print Report</span>
          </button>

          <button
            onClick={handleDownloadReport}
            className="px-4 py-2 text-xs font-semibold text-[#FFFFFF] bg-[#24483C] hover:bg-[#1B372D] rounded-xs flex items-center gap-2 cursor-pointer transition-colors shadow-xs"
          >
            <Download className="w-3.5 h-3.5 text-[#FFFFFF]" />
            <span>Export JSON Audit Package</span>
          </button>
        </div>
      </div>

      {/* 02. Report Body Document Frame */}
      <div className="border border-[#E3E9E3] bg-[#FFFFFF] p-6 sm:p-10 space-y-8 rounded-xs shadow-xs">
        {/* Document Masthead */}
        <div className="pb-6 border-b border-[#E3E9E3] flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex items-center gap-2 font-mono text-[10px] text-[#627067]">
              <span>AUDIT ID: {activePaper.paper_id}</span>
              <span>·</span>
              <span>DATE: {new Date().toLocaleDateString()}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-serif font-bold text-[#252E29] leading-snug">
              {activePaper.title}
            </h1>
            <p className="text-xs text-[#627067]">
              {activePaper.authors} · {activePaper.journal} ({activePaper.year}) · DOI: {activePaper.doi}
            </p>
          </div>

          <div className="text-right shrink-0">
            <span
              className={`inline-block text-[10px] font-mono font-bold px-2.5 py-1 rounded-xs uppercase ${
                overallStatus === 'VERIFIED_READY'
                  ? 'bg-[#24483C]/15 text-[#24483C] border border-[#24483C]/30'
                  : overallStatus === 'CONTAINS_BLOCKERS'
                  ? 'bg-[#24483C]/15 text-[#24483C] border border-[#24483C]/30'
                  : 'bg-[#C47B5A]/15 text-[#C47B5A] border border-[#C47B5A]/30'
              }`}
            >
              STATUS: {overallStatus.replace(/_/g, ' ')}
            </span>
          </div>
        </div>

        {/* Audit Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
          <div className="p-3.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-xs">
            <span className="text-[9px] uppercase text-[#627067] font-bold block">Parsed Passages</span>
            <span className="text-xl font-bold text-[#252E29] block mt-1">{paperPassages.length}</span>
          </div>
          <div className="p-3.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-xs">
            <span className="text-[9px] uppercase text-[#627067] font-bold block">Total Extracted Claims</span>
            <span className="text-xl font-bold text-[#252E29] block mt-1">{paperClaims.length}</span>
          </div>
          <div className="p-3.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-xs">
            <span className="text-[9px] uppercase text-[#24483C] font-bold block">Human Approved</span>
            <span className="text-xl font-bold text-[#24483C] block mt-1">{approvedClaims.length}</span>
          </div>
          <div className="p-3.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-xs">
            <span className="text-[9px] uppercase text-[#C47B5A] font-bold block">Flagged / Blocked</span>
            <span className="text-xl font-bold text-[#C47B5A] block mt-1">
              {blockedClaims.length + flaggedClaims.length}
            </span>
          </div>
        </div>

        {/* Claims Audit Table */}
        <div className="space-y-4">
          <h3 className="font-serif font-bold text-base text-[#252E29] border-b border-[#E3E9E3] pb-2">
            Claim-by-Claim Verification Ledger
          </h3>

          <div className="space-y-4">
            {paperClaims.map((claim, idx) => {
              const linkedP = paperPassages.filter((p) => claim.evidence_ids.includes(p.evidence_id));

              return (
                <div
                  key={claim.claim_id}
                  className="border border-[#E3E9E3] p-4 sm:p-5 space-y-3 bg-[#FFFFFF] rounded-xs shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[#24483C]">CLAIM #{idx + 1}</span>
                      <span
                        className={`text-[9px] px-2 py-0.5 rounded-xs font-bold uppercase ${
                          claim.review_status === 'HUMAN_APPROVED'
                            ? 'bg-[#24483C]/15 text-[#24483C]'
                            : claim.review_status === 'BLOCKED'
                            ? 'bg-[#24483C]/15 text-[#24483C]'
                            : claim.review_status === 'FLAGGED'
                            ? 'bg-[#C47B5A]/15 text-[#C47B5A]'
                            : 'bg-[#E3E9E3]/60 text-[#252E29]'
                        }`}
                      >
                        {claim.review_status}
                      </span>
                    </div>

                    <span className="text-[10px] text-[#627067]">
                      Updated: {new Date(claim.updated_at).toLocaleDateString()}
                    </span>
                  </div>

                  <p className="font-serif text-sm font-semibold text-[#252E29] leading-snug">
                    {claim.claim_text}
                  </p>

                  <div className="bg-[#F7F8F5] p-3 text-xs border-l-3 border-[#24483C] space-y-1 rounded-r-xs">
                    <span className="text-[9px] font-mono uppercase text-[#C47B5A] font-bold block">
                      VERBATIM QUOTE (Page {linkedP[0]?.pdf_page_index || 'N/A'})
                    </span>
                    <blockquote className="italic font-serif text-[#252E29] leading-relaxed">
                      "{claim.exact_supporting_quote}"
                    </blockquote>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] bg-[#F7F8F5] p-3 border border-[#E3E9E3] font-mono rounded-xs">
                    <div>
                      <span className="text-[9px] text-[#627067] font-bold block">POPULATION:</span>
                      <span className="text-[#252E29] font-medium block break-words leading-snug">{claim.population}</span>
                    </div>
                    <div>
                      <span className="text-[9px] text-[#627067] font-bold block">DESIGN:</span>
                      <span className="text-[#252E29] font-medium block break-words leading-snug">{claim.study_design}</span>
                    </div>
                    <div>
                      <span className="text-[9px] text-[#627067] font-bold block">OUTCOME:</span>
                      <span className="text-[#252E29] font-medium block break-words leading-snug">{claim.outcome || 'General'}</span>
                    </div>
                    <div>
                      <span className="text-[9px] text-[#627067] font-bold block">METRICS:</span>
                      <span className="text-[#252E29] font-medium block break-words leading-snug">{claim.numbers_and_units}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Disclaimer */}
        <div className="pt-4 border-t border-[#E3E9E3] text-[11px] text-[#627067] leading-relaxed font-mono">
          {reportData.disclaimer}
        </div>
      </div>
    </div>
  );
};
