import React, { useEffect, useMemo, useState } from 'react';
import {
  PaperRecord,
  EvidencePassage,
  ClaimRecord,
  CarouselContent,
  StaticPostContent,
  ReelContent,
} from '../types';
import { SourceViewer } from './SourceViewer';
import { runValidationEngine } from '../utils/validationEngine';
import { analyzeClaimImpact } from '../utils/impactAnalysis';
import { authenticatedApiFetch } from '../utils/sqlApiClient';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Edit3,
  Quote,
  ExternalLink,
  Plus,
  RefreshCw,
  ArrowRight,
  PanelRightClose,
  PanelRightOpen,
  History,
  Layers,
  ChevronDown,
  Check,
  X,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

interface InvestigationDeskProps {
  activePaper: PaperRecord | null;
  passages: EvidencePassage[];
  claims: ClaimRecord[];
  carousel: CarouselContent | null;
  staticPost: StaticPostContent | null;
  reel: ReelContent | null;
  onUpdateClaim: (claim: ClaimRecord, wasApprovedEdited: boolean) => void;
  onAddClaim: (claim: ClaimRecord) => void;
  onNavigateToStudio: () => void;
  onNavigateToVerify?: (query: string) => void;
  initialSelectedClaimId?: string | null;
  initialSelectedEvidenceId?: string | null;
}

export const InvestigationDesk: React.FC<InvestigationDeskProps> = ({
  activePaper,
  passages,
  claims,
  carousel,
  staticPost,
  reel,
  onUpdateClaim,
  onAddClaim,
  onNavigateToStudio,
  onNavigateToVerify,
  initialSelectedClaimId,
  initialSelectedEvidenceId,
}) => {
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(
    initialSelectedClaimId || null
  );
  const [selectedPassageId, setSelectedPassageId] = useState<string | null>(
    initialSelectedEvidenceId || null
  );
  const [isInspectorOpen, setIsInspectorOpen] = useState(true);
  const [isAuditing, setIsAuditing] = useState(false);
  const [mobileTab, setMobileTab] = useState<'source' | 'claim' | 'inspector'>('claim');
  const [notice, setNotice] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  // Inline flag input state (replaces window.prompt)
  const [showFlagForm, setShowFlagForm] = useState(false);
  const [flagNote, setFlagNote] = useState('');

  // Modals
  const [editingClaim, setEditingClaim] = useState<ClaimRecord | null>(null);
  const [showNewClaimModal, setShowNewClaimModal] = useState(false);
  const [newClaimText, setNewClaimText] = useState('');
  const [newEvidenceId, setNewEvidenceId] = useState('');
  const [newQuote, setNewQuote] = useState('');
  const [targetPage, setTargetPage] = useState<number>(1);

  useEffect(() => {
    if (initialSelectedClaimId) setSelectedClaimId(initialSelectedClaimId);
  }, [initialSelectedClaimId]);

  useEffect(() => {
    if (initialSelectedEvidenceId) setSelectedPassageId(initialSelectedEvidenceId);
  }, [initialSelectedEvidenceId]);

  useEffect(() => {
    setShowFlagForm(false);
    setNotice(null);
  }, [activePaper?.paper_id, selectedClaimId]);

  // All hooks placed unconditionally above early returns (Rules of Hooks)
  const paperPassages = useMemo(
    () => (activePaper ? passages.filter((p) => p.paper_id === activePaper.paper_id) : []),
    [activePaper, passages]
  );

  const paperClaims = useMemo(
    () => (activePaper ? claims.filter((c) => c.paper_id === activePaper.paper_id) : []),
    [activePaper, claims]
  );

  const validatedClaims = useMemo(() => {
    return paperClaims.map((claim) => {
      const { findings, checks, calculatedStatus } = runValidationEngine(
        claim,
        paperPassages,
        paperClaims
      );
      let resolvedStatus: ClaimRecord['review_status'] = claim.review_status;
      if (claim.review_status === 'HUMAN_APPROVED') {
        resolvedStatus = findings.some((f) => f.severity === 'BLOCKER')
          ? 'BLOCKED'
          : 'HUMAN_APPROVED';
      } else if (claim.review_status === 'FLAGGED' || claim.review_status === 'REJECTED') {
        resolvedStatus = claim.review_status;
      } else {
        resolvedStatus = calculatedStatus;
      }
      return {
        ...claim,
        validation_findings: findings,
        validation_checks: checks,
        review_status: resolvedStatus,
      };
    });
  }, [paperClaims, paperPassages]);

  const activeClaim =
    validatedClaims.find((c) => c.claim_id === selectedClaimId) ||
    validatedClaims[0] ||
    null;

  const activePassage =
    paperPassages.find((p) =>
      selectedPassageId
        ? p.evidence_id === selectedPassageId
        : activeClaim?.evidence_ids.includes(p.evidence_id)
    ) ||
    paperPassages[0] ||
    null;

  const supportingPassages = useMemo(() => {
    if (!activeClaim) return [];
    return paperPassages.filter((p) => activeClaim.evidence_ids.includes(p.evidence_id));
  }, [activeClaim, paperPassages]);

  const impactReport = useMemo(() => {
    if (!activeClaim) return null;
    return analyzeClaimImpact(
      activeClaim.claim_id,
      activeClaim.review_status,
      {
        carousels: carousel ? [carousel] : [],
        staticPosts: staticPost ? [staticPost] : [],
        reels: reel ? [reel] : [],
      }
    );
  }, [activeClaim, carousel, staticPost, reel]);

  if (!activePaper) {
    return (
      <div className="max-w-2xl mx-auto py-20 px-4 text-center space-y-2">
        <h2 className="font-serif text-[24px] text-[#252E29]">No document selected</h2>
        <p className="text-[13.5px] text-[#627067]">
          Upload a PDF, import a PubMed/DOI link, or load a sample fixture in Paper Intake to open the Investigation Desk.
        </p>
      </div>
    );
  }

  const handleSelectClaim = (c: ClaimRecord) => {
    setSelectedClaimId(c.claim_id);
    if (c.evidence_ids && c.evidence_ids.length > 0) {
      setSelectedPassageId(c.evidence_ids[0]);
      const matched = paperPassages.find((p) => p.evidence_id === c.evidence_ids[0]);
      if (matched) setTargetPage(matched.pdf_page_index);
    }
  };

  const handleSelectPassage = (p: EvidencePassage) => {
    setSelectedPassageId(p.evidence_id);
    setTargetPage(p.pdf_page_index);
  };

  const handleApprove = (claim: ClaimRecord) => {
    const hasBlockers = claim.validation_findings?.some((f) => f.severity === 'BLOCKER');
    if (hasBlockers) {
      setNotice({
        kind: 'error',
        text: 'Cannot approve this claim until blocking validation errors are resolved.',
      });
      return;
    }

    const now = new Date().toISOString();
    const updated: ClaimRecord = {
      ...claim,
      review_status: 'HUMAN_APPROVED',
      approved_version: {
        claim_text: claim.claim_text,
        approved_at: now,
        approved_by: 'Human Reviewer',
      },
      review_history: [
        {
          id: `rev_${Date.now()}`,
          timestamp: now,
          action: 'APPROVE',
          reviewer: 'Human Reviewer',
          previous_status: claim.review_status,
          new_status: 'HUMAN_APPROVED',
          note: 'Verified against source evidence passages.',
        },
        ...(claim.review_history || []),
      ],
      updated_at: now,
    };

    onUpdateClaim(updated, false);
    setNotice({ kind: 'info', text: 'Claim marked Human Approved for Content Studio.' });
  };

  const handleAuditClaim = async (claim: ClaimRecord) => {
    setIsAuditing(true);
    setNotice(null);
    try {
      const response = await authenticatedApiFetch('/api/audit-claims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paper_title: activePaper.title,
          claims: [claim],
          passages: paperPassages,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Audit request failed.');

      if (data.audited_claims && data.audited_claims[0]) {
        onUpdateClaim(data.audited_claims[0], false);
        setNotice({
          kind: 'info',
          text: data.warning || 'Audit recommendation saved. Human approval is still required.',
        });
      }
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Could not run claim audit.' });
    } finally {
      setIsAuditing(false);
    }
  };

  const handleFlagSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClaim) return;
    const now = new Date().toISOString();
    const note = flagNote.trim() || 'Flagged for source verification or caveat qualification.';
    onUpdateClaim(
      {
        ...activeClaim,
        review_status: 'FLAGGED',
        reviewer_note: note,
        review_history: [
          {
            id: `rev_${Date.now()}`,
            timestamp: now,
            action: 'FLAG',
            reviewer: 'Human Reviewer',
            previous_status: activeClaim.review_status,
            new_status: 'FLAGGED',
            note,
          },
          ...(activeClaim.review_history || []),
        ],
        updated_at: now,
      },
      activeClaim.review_status === 'HUMAN_APPROVED'
    );
    setShowFlagForm(false);
    setNotice({ kind: 'info', text: 'Claim flagged for revision.' });
  };

  const handleReject = (claim: ClaimRecord) => {
    const now = new Date().toISOString();
    onUpdateClaim(
      {
        ...claim,
        review_status: 'REJECTED',
        review_history: [
          {
            id: `rev_${Date.now()}`,
            timestamp: now,
            action: 'REJECT',
            reviewer: 'Human Reviewer',
            previous_status: claim.review_status,
            new_status: 'REJECTED',
            note: 'Rejected from publication dataset.',
          },
          ...(claim.review_history || []),
        ],
        updated_at: now,
      },
      claim.review_status === 'HUMAN_APPROVED'
    );
    setNotice({ kind: 'info', text: 'Claim rejected.' });
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClaim) return;
    const now = new Date().toISOString();
    const wasApproved = editingClaim.review_status === 'HUMAN_APPROVED';
    onUpdateClaim(
      {
        ...editingClaim,
        review_status: wasApproved ? 'READY_FOR_HUMAN_REVIEW' : editingClaim.review_status,
        review_history: [
          {
            id: `rev_${Date.now()}`,
            timestamp: now,
            action: 'EDIT',
            reviewer: 'Human Reviewer',
            previous_status: editingClaim.review_status,
            new_status: wasApproved ? 'READY_FOR_HUMAN_REVIEW' : editingClaim.review_status,
            previous_claim_text: activeClaim?.claim_text,
            note: 'Claim text amended; re-validation triggered.',
          },
          ...(editingClaim.review_history || []),
        ],
        updated_at: now,
      },
      wasApproved
    );
    setEditingClaim(null);
  };

  const handleCreateManualClaim = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClaimText.trim() || !newEvidenceId) {
      setNotice({ kind: 'error', text: 'Select a source passage and enter a claim statement.' });
      return;
    }

    const now = new Date().toISOString();
    const newClaim: ClaimRecord = {
      claim_id: `claim_${activePaper.paper_id}_${Date.now().toString(36)}`,
      paper_id: activePaper.paper_id,
      claim_text: newClaimText.trim(),
      evidence_ids: [newEvidenceId],
      exact_supporting_quote: newQuote.trim(),
      population: 'NOT REPORTED',
      study_design: 'NOT REPORTED',
      intervention_or_exposure: 'NOT REPORTED',
      comparison: 'NOT REPORTED',
      outcome: 'NOT REPORTED',
      numbers_and_units: 'NOT REPORTED',
      limitations: 'NOT REPORTED',
      certainty_notes: 'Drafted in Investigation Desk.',
      risk_flags: [],
      review_status: 'READY_FOR_HUMAN_REVIEW',
      reviewer_note: 'Drafted from source passage.',
      review_history: [
        {
          id: `rev_init_${Date.now()}`,
          timestamp: now,
          action: 'RESET',
          reviewer: 'Reviewer',
          previous_status: 'DRAFT',
          new_status: 'READY_FOR_HUMAN_REVIEW',
          note: 'Initial claim created.',
        },
      ],
      updated_at: now,
    };

    onAddClaim(newClaim);
    setShowNewClaimModal(false);
    setNewClaimText('');
    setNewQuote('');
    handleSelectClaim(newClaim);
  };

  const statusTone = (status: ClaimRecord['review_status']) => {
    if (status === 'HUMAN_APPROVED') return 'text-[#24483C] bg-[#EDF3EE]';
    if (status === 'FLAGGED') return 'text-[#8D5338] bg-[#FAF2EC]';
    if (status === 'BLOCKED' || status === 'REJECTED') return 'text-[#9B2C2C] bg-[#FDF0EE]';
    return 'text-[#4F5D55] bg-[#F2F5F1]';
  };

  return (
    <div className="max-w-[1560px] mx-auto p-3 sm:p-5 space-y-4">
      {/* Header Bar */}
      <div className="bg-white border border-[#E3E9E3] rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-serif text-[22px] leading-tight text-[#252E29]">
            Investigation Desk
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 text-[12.5px] text-[#627067] mt-0.5">
            <span className="truncate max-w-[360px] font-medium text-[#37423B]">
              {activePaper.title}
            </span>
            <span>·</span>
            <span className="tabular-nums">{paperPassages.length} passages</span>
            <span>·</span>
            <span className="tabular-nums">{paperClaims.length} claims</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
          <div className="flex lg:hidden items-center border border-[#E3E9E3] bg-[#F7F8F5] p-0.5 rounded-lg">
            {(['source', 'claim', 'inspector'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setMobileTab(tab)}
                className={`px-2.5 py-1 capitalize font-medium rounded-md cursor-pointer ${
                  mobileTab === tab ? 'bg-white text-[#24483C] border border-[#DCE4DD]' : 'text-[#627067]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowNewClaimModal(true)}
            className="px-3 py-1.5 bg-white hover:bg-[#F7F8F5] text-[#252E29] border border-[#DCE4DD] rounded-lg font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#24483C]" />
            <span>New claim</span>
          </button>

          <button
            type="button"
            onClick={() => setIsInspectorOpen(!isInspectorOpen)}
            className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#F7F8F5] border border-[#DCE4DD] text-[#252E29] rounded-lg font-medium cursor-pointer"
          >
            {isInspectorOpen ? (
              <PanelRightClose className="w-3.5 h-3.5 text-[#627067]" />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5 text-[#627067]" />
            )}
            <span>{isInspectorOpen ? 'Hide checks' : 'Show checks'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`p-3 rounded-lg border text-[13px] flex items-center justify-between gap-3 ${
            notice.kind === 'error'
              ? 'bg-[#FDF0EE] border-[#EBCBC6] text-[#9B2C2C]'
              : 'bg-[#EDF3EE] border-[#C9D8CC] text-[#24483C]'
          }`}
          role={notice.kind === 'error' ? 'alert' : 'status'}
        >
          <span className="flex items-center gap-2">
            {notice.kind === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            {notice.text}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-0.5 hover:opacity-70 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {impactReport && impactReport.has_impact && (
        <div className="p-3.5 bg-[#FAF2EC] border border-[#EBD5C6] rounded-xl text-[13px] text-[#8D5338] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="font-medium">{impactReport.summary}</span>
          </div>
          <button
            type="button"
            onClick={onNavigateToStudio}
            className="px-3 py-1 bg-white border border-[#EBD5C6] text-[#8D5338] text-[12px] font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
          >
            Review deliverables
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Three-Pane Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className={`lg:col-span-5 h-[740px] ${mobileTab === 'source' ? 'block' : 'hidden lg:block'}`}>
          <SourceViewer
            paper={activePaper}
            passages={paperPassages}
            selectedPassageId={activePassage?.evidence_id || null}
            onSelectPassage={handleSelectPassage}
            highlightText={activeClaim?.exact_supporting_quote || ''}
            targetPage={targetPage}
          />
        </div>

        <div
          className={`${isInspectorOpen ? 'lg:col-span-4' : 'lg:col-span-7'} bg-white border border-[#E3E9E3] rounded-xl flex flex-col h-[740px] overflow-hidden ${
            mobileTab === 'claim' ? 'block' : 'hidden lg:flex'
          }`}
        >
          <div className="px-4 py-3 bg-[#FAFBF9] border-b border-[#E3E9E3] flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-[#252E29] tabular-nums">
              Claims ({validatedClaims.length})
            </span>
            <div className="relative">
              <select
                value={activeClaim?.claim_id || ''}
                onChange={(e) => {
                  const c = validatedClaims.find((item) => item.claim_id === e.target.value);
                  if (c) handleSelectClaim(c);
                }}
                className="bg-white border border-[#DCE4DD] text-[#252E29] text-[12px] py-1.5 pl-2.5 pr-7 rounded-lg max-w-[230px] truncate focus:outline-none focus:border-[#24483C] cursor-pointer appearance-none font-medium"
              >
                {validatedClaims.map((c, i) => (
                  <option key={c.claim_id} value={c.claim_id}>
                    #{i + 1} · {c.claim_text.substring(0, 34)}…
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[#627067] absolute right-2 top-2 pointer-events-none" />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 text-[13px]">
            {activeClaim ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[11.5px] font-medium px-2 py-0.5 rounded ${statusTone(activeClaim.review_status)}`}>
                    {activeClaim.review_status.replace(/_/g, ' ')}
                  </span>
                  <span className="text-[11px] font-mono text-[#627067] truncate max-w-[160px]">
                    {activeClaim.claim_id}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-medium text-[#627067]">Claim statement</span>
                    <button
                      type="button"
                      onClick={() => setEditingClaim(activeClaim)}
                      className="text-[12px] text-[#24483C] hover:underline inline-flex items-center gap-1 cursor-pointer font-medium"
                    >
                      <Edit3 className="w-3 h-3" /> Edit
                    </button>
                  </div>
                  <p className="font-serif text-[17px] leading-snug text-[#252E29] p-3.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-lg">
                    {activeClaim.claim_text}
                  </p>
                </div>

                <div className="space-y-2 border-t border-[#E3E9E3] pt-4">
                  <div className="flex items-center justify-between text-[11.5px] text-[#627067]">
                    <span className="font-medium inline-flex items-center gap-1">
                      <Quote className="w-3.5 h-3.5 text-[#24483C]" />
                      Supporting passages ({supportingPassages.length})
                    </span>
                    <span>Click to locate</span>
                  </div>
                  {supportingPassages.length > 0 ? (
                    supportingPassages.map((p) => (
                      <button
                        key={p.evidence_id}
                        type="button"
                        onClick={() => handleSelectPassage(p)}
                        className="w-full text-left p-3 bg-[#FAFBF9] border border-[#E3E9E3] rounded-lg cursor-pointer hover:border-[#24483C] transition-colors space-y-1"
                      >
                        <div className="flex items-center justify-between text-[11.5px] text-[#24483C] font-medium">
                          <span>Page {p.pdf_page_index} · {p.section}</span>
                          <ExternalLink className="w-3 h-3 text-[#627067]" />
                        </div>
                        <p className="font-serif italic text-[13px] leading-relaxed text-[#37423B]">
                          “{p.verbatim_text}”
                        </p>
                      </button>
                    ))
                  ) : (
                    <div className="p-3 bg-[#FDF0EE] border border-[#EBCBC6] text-[#9B2C2C] text-[12.5px] rounded-lg">
                      No supporting passage linked yet.
                    </div>
                  )}
                </div>

                <div className="border-t border-[#E3E9E3] pt-4 space-y-2">
                  <span className="text-[11.5px] font-medium text-[#627067] block">Methodology</span>
                  <div className="grid grid-cols-2 gap-2 text-[12px]">
                    <div className="p-2.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-lg">
                      <span className="text-[11px] text-[#627067] block">Population</span>
                      <span className="font-medium text-[#252E29] block mt-0.5">{activeClaim.population}</span>
                    </div>
                    <div className="p-2.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-lg">
                      <span className="text-[11px] text-[#627067] block">Study design</span>
                      <span className="font-medium text-[#252E29] block mt-0.5">{activeClaim.study_design}</span>
                    </div>
                  </div>
                  {activeClaim.numbers_and_units && activeClaim.numbers_and_units !== 'NOT REPORTED' && (
                    <div className="p-2.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-lg text-[12px]">
                      <span className="text-[11px] text-[#627067] block">Metrics & units</span>
                      <span className="font-mono text-[#252E29] block mt-0.5">{activeClaim.numbers_and_units}</span>
                    </div>
                  )}
                  {activeClaim.limitations && activeClaim.limitations !== 'NOT REPORTED' && (
                    <div className="p-2.5 bg-[#FAF2EC]/60 border border-[#EBD5C6] rounded-lg text-[12px]">
                      <span className="text-[11px] text-[#8D5338] block font-medium">Limitations</span>
                      <span className="text-[#4F3B30] block mt-0.5">{activeClaim.limitations}</span>
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="border-t border-[#E3E9E3] pt-4 space-y-2">
                  {activeClaim.review_status !== 'HUMAN_APPROVED' && (
                    <button
                      type="button"
                      onClick={() => handleApprove(activeClaim)}
                      className="w-full py-2 px-3 bg-[#24483C] hover:bg-[#1B372E] text-white text-[13px] font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Approve for Content Studio
                    </button>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleAuditClaim(activeClaim)}
                      disabled={isAuditing}
                      className="py-1.5 px-2.5 bg-white hover:bg-[#F7F8F5] border border-[#DCE4DD] text-[#252E29] text-[12px] font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isAuditing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-[#24483C]" />}
                      Audit draft
                    </button>
                    {onNavigateToVerify && (
                      <button
                        type="button"
                        onClick={() => onNavigateToVerify(activeClaim.claim_text)}
                        className="py-1.5 px-2.5 bg-[#FAFBF9] hover:bg-[#EDF3EE] border border-[#DCE4DD] text-[#24483C] text-[12px] font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Verify live
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setFlagNote(activeClaim.reviewer_note || '');
                        setShowFlagForm((v) => !v);
                      }}
                      className="py-1.5 px-2.5 bg-white hover:bg-[#FAF2EC] border border-[#DCE4DD] text-[#8D5338] text-[12px] font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Flag
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReject(activeClaim)}
                      className="py-1.5 px-2.5 bg-white hover:bg-[#FDF0EE] border border-[#DCE4DD] text-[#9B2C2C] text-[12px] font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject
                    </button>
                  </div>

                  {showFlagForm && (
                    <form onSubmit={handleFlagSubmit} className="pt-2 space-y-2">
                      <textarea
                        rows={2}
                        value={flagNote}
                        onChange={(e) => setFlagNote(e.target.value)}
                        placeholder="Describe what needs verification or qualification…"
                        className="w-full px-3 py-2 text-[12.5px] rounded-lg border border-[#DCE4DD] bg-[#FAFBF9] focus:outline-none focus:border-[#24483C]"
                        autoFocus
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowFlagForm(false)}
                          className="px-2.5 py-1 text-[12px] text-[#627067] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-3 py-1 text-[12px] font-medium bg-[#C47B5A] text-white rounded-lg cursor-pointer"
                        >
                          Save flag
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </>
            ) : (
              <div className="p-8 text-center text-[#627067] text-[13px]">
                No claims yet for this paper. Click “New claim” to draft one from a passage.
              </div>
            )}
          </div>
        </div>

        {/* Inspector Pane */}
        {isInspectorOpen && (
          <div
            className={`lg:col-span-3 bg-white border border-[#E3E9E3] rounded-xl flex flex-col h-[740px] overflow-hidden ${
              mobileTab === 'inspector' ? 'block' : 'hidden lg:flex'
            }`}
          >
            <div className="px-4 py-3 bg-[#FAFBF9] border-b border-[#E3E9E3] flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[#252E29]">Checks & history</span>
              <button
                type="button"
                onClick={() => setIsInspectorOpen(false)}
                className="text-[#627067] hover:text-[#252E29] p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-5 text-[12px]">
              {activeClaim ? (
                <>
                  <div className="space-y-2">
                    <span className="text-[11.5px] font-medium text-[#627067] block">
                      12-rule validation
                    </span>
                    {activeClaim.validation_checks && activeClaim.validation_checks.length > 0 ? (
                      <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-1">
                        {activeClaim.validation_checks.map((chk) => (
                          <div
                            key={chk.rule_id}
                            className={`p-2.5 rounded-lg border text-[11.5px] leading-snug space-y-0.5 ${
                              chk.outcome === 'FAIL'
                                ? 'bg-[#FDF0EE] border-[#EBCBC6] text-[#9B2C2C]'
                                : chk.outcome === 'NEEDS_REVIEW'
                                ? 'bg-[#FAF2EC] border-[#EBD5C6] text-[#8D5338]'
                                : 'bg-[#EDF3EE]/70 border-[#D5E1D7] text-[#24483C]'
                            }`}
                          >
                            <div className="flex items-center justify-between font-medium">
                              <span>{chk.rule_number}. {chk.rule_name}</span>
                              <span className="text-[10.5px] font-mono">{chk.outcome}</span>
                            </div>
                            <p className="text-[#37423B]">{chk.reason}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="p-2.5 bg-[#EDF3EE] border border-[#C9D8CC] text-[#24483C] flex items-center gap-1.5 rounded-lg font-medium">
                        <Check className="w-3.5 h-3.5" />
                        All deterministic checks passed
                      </div>
                    )}
                  </div>

                  <div className="border-t border-[#E3E9E3] pt-4 space-y-2">
                    <span className="text-[11.5px] font-medium text-[#627067] inline-flex items-center gap-1">
                      <History className="w-3.5 h-3.5" />
                      Decision history
                    </span>
                    {activeClaim.review_history && activeClaim.review_history.length > 0 ? (
                      <div className="space-y-2.5 pl-3 border-l border-[#E3E9E3]">
                        {activeClaim.review_history.map((entry) => (
                          <div key={entry.id} className="space-y-0.5 text-[11.5px]">
                            <div className="flex items-center justify-between text-[#627067]">
                              <span className="font-medium text-[#24483C]">{entry.action}</span>
                              <span className="tabular-nums">
                                {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                            <p className="text-[#252E29]">{entry.note || 'Status updated'}</p>
                            <p className="text-[10.5px] text-[#627067] font-mono">
                              {entry.previous_status} → {entry.new_status}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[#627067]">No review actions recorded yet.</p>
                    )}
                  </div>

                  <div className="border-t border-[#E3E9E3] pt-4 space-y-2">
                    <span className="text-[11.5px] font-medium text-[#627067] inline-flex items-center gap-1">
                      <Layers className="w-3.5 h-3.5" />
                      Dependent deliverables
                    </span>
                    {impactReport && impactReport.affected_deliverables.length > 0 ? (
                      <div className="space-y-1.5">
                        {impactReport.affected_deliverables.map((item, idx) => (
                          <div key={idx} className="p-2.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-lg space-y-0.5">
                            <div className="flex items-center justify-between text-[11px] font-medium">
                              <span className="text-[#252E29]">{item.deliverable_type}</span>
                              <span className={item.severity === 'HIGH_BLOCKER' ? 'text-[#9B2C2C]' : 'text-[#8D5338]'}>
                                {item.severity === 'HIGH_BLOCKER' ? 'Blocked' : 'Needs re-review'}
                              </span>
                            </div>
                            <p className="text-[#4F5D55]">{item.item_label}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[#627067]">No deliverables currently depend on this claim.</p>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-[#627067] text-center py-6">Select a claim to view validation history.</p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Edit Modal */}
      {editingClaim && (
        <div className="fixed inset-0 z-50 bg-[#1B221E]/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E9E3] max-w-lg w-full p-6 space-y-4 rounded-xl shadow-lg">
            <div className="flex items-center justify-between border-b border-[#E3E9E3] pb-3">
              <h3 className="font-serif text-[20px] text-[#252E29]">Edit claim statement</h3>
              <button type="button" onClick={() => setEditingClaim(null)} className="text-[#627067] p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3.5 text-[13px]">
              <div className="space-y-1">
                <label className="text-[12px] font-medium text-[#37423B]">Claim text</label>
                <textarea
                  value={editingClaim.claim_text}
                  onChange={(e) => setEditingClaim({ ...editingClaim, claim_text: e.target.value })}
                  rows={3}
                  className="w-full px-3 py-2 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg focus:outline-none focus:border-[#24483C]"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[12px] font-medium text-[#37423B]">Exact supporting quote</label>
                <textarea
                  value={editingClaim.exact_supporting_quote}
                  onChange={(e) => setEditingClaim({ ...editingClaim, exact_supporting_quote: e.target.value })}
                  rows={2}
                  className="w-full px-3 py-2 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg font-serif italic focus:outline-none focus:border-[#24483C]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[#37423B]">Population</label>
                  <input
                    type="text"
                    value={editingClaim.population}
                    onChange={(e) => setEditingClaim({ ...editingClaim, population: e.target.value })}
                    className="w-full h-9 px-3 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg focus:outline-none focus:border-[#24483C]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[#37423B]">Study design</label>
                  <input
                    type="text"
                    value={editingClaim.study_design}
                    onChange={(e) => setEditingClaim({ ...editingClaim, study_design: e.target.value })}
                    className="w-full h-9 px-3 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg focus:outline-none focus:border-[#24483C]"
                  />
                </div>
              </div>
              <div className="pt-3 flex justify-end gap-2 border-t border-[#E3E9E3]">
                <button type="button" onClick={() => setEditingClaim(null)} className="px-3.5 py-1.5 border border-[#DCE4DD] rounded-lg cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-1.5 bg-[#24483C] hover:bg-[#1B372E] text-white font-medium rounded-lg cursor-pointer">
                  Save & re-validate
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Claim Modal */}
      {showNewClaimModal && (
        <div className="fixed inset-0 z-50 bg-[#1B221E]/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E9E3] max-w-lg w-full p-6 space-y-4 rounded-xl shadow-lg">
            <div className="flex items-center justify-between border-b border-[#E3E9E3] pb-3">
              <h3 className="font-serif text-[20px] text-[#252E29]">New claim</h3>
              <button type="button" onClick={() => setShowNewClaimModal(false)} className="text-[#627067] p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateManualClaim} className="space-y-3.5 text-[13px]">
              <div className="space-y-1">
                <label className="text-[12px] font-medium text-[#37423B]">Source passage</label>
                <select
                  value={newEvidenceId}
                  onChange={(e) => {
                    setNewEvidenceId(e.target.value);
                    const selected = paperPassages.find((p) => p.evidence_id === e.target.value);
                    if (selected) setNewQuote(selected.verbatim_text.substring(0, 220));
                  }}
                  className="w-full h-9 px-3 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg focus:outline-none focus:border-[#24483C]"
                  required
                >
                  <option value="">Select source passage…</option>
                  {paperPassages.map((p) => (
                    <option key={p.evidence_id} value={p.evidence_id}>
                      Page {p.pdf_page_index} ({p.section}): {p.verbatim_text.substring(0, 54)}…
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[12px] font-medium text-[#37423B]">Claim statement</label>
                <textarea
                  value={newClaimText}
                  onChange={(e) => setNewClaimText(e.target.value)}
                  rows={3}
                  placeholder="Write a single falsifiable claim grounded strictly in the passage…"
                  className="w-full px-3 py-2 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg focus:outline-none focus:border-[#24483C]"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-[12px] font-medium text-[#37423B]">Verbatim supporting quote</label>
                <textarea
                  value={newQuote}
                  onChange={(e) => setNewQuote(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg font-serif italic focus:outline-none focus:border-[#24483C]"
                />
              </div>
              <div className="pt-3 flex justify-end gap-2 border-t border-[#E3E9E3]">
                <button type="button" onClick={() => setShowNewClaimModal(false)} className="px-3.5 py-1.5 border border-[#DCE4DD] rounded-lg cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-1.5 bg-[#24483C] hover:bg-[#1B372E] text-white font-medium rounded-lg cursor-pointer">
                  Create & validate
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
