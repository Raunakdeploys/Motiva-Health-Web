import React, { useState } from 'react';
import {
  ClaimRecord,
  EvidencePassage,
  PaperRecord,
} from '../types';
import { runValidationEngine } from '../utils/validationEngine';
import { authenticatedApiFetch } from '../utils/sqlApiClient';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Edit3,
  ExternalLink,
  Sparkles,
  Plus,
  RefreshCw,
  Check,
  X,
  ArrowRight,
  ShieldCheck,
  Quote,
  Search,
} from 'lucide-react';

interface ClaimLedgerProps {
  activePaper: PaperRecord | null;
  passages: EvidencePassage[];
  claims: ClaimRecord[];
  onUpdateClaim: (claim: ClaimRecord, wasApprovedEdited: boolean) => void;
  onAddClaim: (claim: ClaimRecord) => void;
  onDeleteClaim: (claimId: string) => void;
  onBatchAddClaims: (claims: ClaimRecord[]) => void;
  onBatchUpdateClaims?: (claims: ClaimRecord[]) => void;
  onViewSourcePassage: (evidenceId: string) => void;
  onNavigateToStudio: () => void;
  onNavigateToVerify?: (query: string) => void;
  selectedClaimId?: string | null;
  onSelectClaim?: (claim: ClaimRecord) => void;
  onResumeContentGeneration?: () => void;
}

export const ClaimLedger: React.FC<ClaimLedgerProps> = ({
  activePaper,
  passages,
  claims,
  onUpdateClaim,
  onAddClaim,
  onDeleteClaim,
  onViewSourcePassage,
  onNavigateToStudio,
  onNavigateToVerify,
  selectedClaimId: externalSelectedClaimId,
  onSelectClaim,
  onResumeContentGeneration,
}) => {
  const [internalSelectedClaimId, setInternalSelectedClaimId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isGeneratingAiClaims, setIsGeneratingAiClaims] = useState(false);
  const [isAuditingClaims, setIsAuditingClaims] = useState(false);
  const [auditSummary, setAuditSummary] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  // Inline flag & reject states (no window.prompt / window.confirm)
  const [showFlagForm, setShowFlagForm] = useState(false);
  const [flagNote, setFlagNote] = useState('');
  const [confirmRejectId, setConfirmRejectId] = useState<string | null>(null);

  // Modals
  const [editingClaim, setEditingClaim] = useState<ClaimRecord | null>(null);
  const [showNewClaimModal, setShowNewClaimModal] = useState(false);
  const [newClaimText, setNewClaimText] = useState('');
  const [newSelectedEvidenceId, setNewSelectedEvidenceId] = useState('');
  const [newQuote, setNewQuote] = useState('');
  const [newPopulation, setNewPopulation] = useState('NOT REPORTED');
  const [newStudyDesign, setNewStudyDesign] = useState('NOT REPORTED');
  const [newNumbers, setNewNumbers] = useState('NOT REPORTED');
  const [newLimitations, setNewLimitations] = useState('NOT REPORTED');

  if (!activePaper) {
    return (
      <div className="max-w-2xl mx-auto py-20 px-4 text-center space-y-2">
        <h2 className="font-serif text-[24px] text-[#252E29]">No document selected</h2>
        <p className="text-[13.5px] text-[#627067]">
          Upload a PDF, import a PubMed/DOI link, or load a sample fixture in Paper Intake to review claims.
        </p>
      </div>
    );
  }

  const paperPassages = passages.filter((p) => p.paper_id === activePaper.paper_id);
  const paperClaims = claims.filter((c) => c.paper_id === activePaper.paper_id);

  const validatedClaims = paperClaims.map((claim) => {
    const { findings, calculatedStatus } = runValidationEngine(claim, paperPassages, paperClaims);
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
      review_status: resolvedStatus,
    };
  });

  const filteredClaims = validatedClaims.filter((claim) => {
    if (statusFilter === 'ALL' && claim.review_status === 'REJECTED') return false;
    const matchesFilter = statusFilter === 'ALL' || claim.review_status === statusFilter;
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !q ||
      claim.claim_text.toLowerCase().includes(q) ||
      claim.exact_supporting_quote.toLowerCase().includes(q) ||
      claim.population.toLowerCase().includes(q);
    return matchesFilter && matchesSearch;
  });

  const activeClaimId = externalSelectedClaimId || internalSelectedClaimId;
  const activeClaim =
    validatedClaims.find((c) => c.claim_id === activeClaimId) ||
    filteredClaims[0] ||
    validatedClaims[0] ||
    null;

  const linkedPassage = activeClaim
    ? paperPassages.find((p) => activeClaim.evidence_ids.includes(p.evidence_id))
    : null;

  const approvedCount = validatedClaims.filter((c) => c.review_status === 'HUMAN_APPROVED').length;
  const blockedCount = validatedClaims.filter((c) => c.review_status === 'BLOCKED').length;
  const flaggedCount = validatedClaims.filter((c) => c.review_status === 'FLAGGED').length;

  const handleSelectClaimRecord = (claim: ClaimRecord) => {
    setInternalSelectedClaimId(claim.claim_id);
    setShowFlagForm(false);
    setConfirmRejectId(null);
    if (onSelectClaim) onSelectClaim(claim);
  };

  const handleDraftClaims = async () => {
    if (paperPassages.length === 0) {
      setAiError('No extracted passages found for this document yet.');
      return;
    }

    setIsGeneratingAiClaims(true);
    setAiError(null);
    setAuditSummary(null);

    try {
      const response = await authenticatedApiFetch('/api/generate-claims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paper_id: activePaper.paper_id,
          paper_title: activePaper.title,
          passages: paperPassages.map((p) => ({
            evidence_id: p.evidence_id,
            pdf_page_index: p.pdf_page_index,
            verbatim_text: p.verbatim_text,
            section: p.section,
          })),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not draft claims.');

      if (Array.isArray(data.claims)) {
        for (const claim of data.claims) {
          onAddClaim(claim);
        }
        setAuditSummary(`Drafted ${data.claims.length} unapproved claim${data.claims.length === 1 ? '' : 's'} for human review.`);
      }
    } catch (err: any) {
      setAiError(err.message || 'Claim drafting is unavailable right now.');
    } finally {
      setIsGeneratingAiClaims(false);
    }
  };

  const handleAutoAuditAll = async () => {
    if (paperClaims.length === 0) return;
    setIsAuditingClaims(true);
    setAiError(null);
    setAuditSummary(null);

    try {
      const response = await authenticatedApiFetch('/api/audit-claims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paper_title: activePaper.title,
          claims: paperClaims,
          passages: paperPassages,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Audit failed.');

      if (Array.isArray(data.audited_claims)) {
        for (const audited of data.audited_claims) {
          onUpdateClaim(audited, false);
        }
        setAuditSummary(
          data.warning ||
            `Checked ${data.audited_claims.length} claims against source text. Human approval is still required.`
        );
      }
    } catch (err: any) {
      setAiError(err.message || 'Audit encountered an error.');
    } finally {
      setIsAuditingClaims(false);
    }
  };

  const handleAuditSingleClaim = async (claim: ClaimRecord) => {
    setIsAuditingClaims(true);
    setAiError(null);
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
      if (!response.ok) throw new Error(data.error || 'Audit failed.');
      if (data.audited_claims?.[0]) {
        onUpdateClaim(data.audited_claims[0], false);
        setAuditSummary(data.warning || 'Claim audited. Review the updated status and note.');
      }
    } catch (err: any) {
      setAiError(err.message || 'Could not audit this claim.');
    } finally {
      setIsAuditingClaims(false);
    }
  };

  const handleApprove = (claim: ClaimRecord) => {
    const hasBlockers = claim.validation_findings?.some((f) => f.severity === 'BLOCKER');
    if (hasBlockers) {
      setAiError('Cannot approve this claim until blocking validation issues are resolved.');
      return;
    }
    setAiError(null);
    onUpdateClaim(
      {
        ...claim,
        review_status: 'HUMAN_APPROVED',
        approved_version: {
          claim_text: claim.claim_text,
          approved_at: new Date().toISOString(),
          approved_by: 'Human Reviewer',
        },
        updated_at: new Date().toISOString(),
      },
      false
    );
  };

  const handleFlagSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClaim) return;
    const wasApproved = activeClaim.review_status === 'HUMAN_APPROVED';
    onUpdateClaim(
      {
        ...activeClaim,
        review_status: 'FLAGGED',
        reviewer_note: flagNote.trim() || 'Flagged for caveat or source review.',
        updated_at: new Date().toISOString(),
      },
      wasApproved
    );
    setShowFlagForm(false);
    setAuditSummary('Claim flagged and isolated from content generation.');
    const remainingPending = validatedClaims.filter(
      (c) => c.claim_id !== activeClaim.claim_id && c.review_status === 'READY_FOR_HUMAN_REVIEW'
    );
    if (remainingPending[0]) handleSelectClaimRecord(remainingPending[0]);
    onResumeContentGeneration?.();
  };

  const handleConfirmReject = (claim: ClaimRecord) => {
    if (onDeleteClaim) {
      onDeleteClaim(claim.claim_id);
    } else {
      onUpdateClaim(
        { ...claim, review_status: 'REJECTED', updated_at: new Date().toISOString() },
        claim.review_status === 'HUMAN_APPROVED'
      );
    }
    setConfirmRejectId(null);
    setAuditSummary('Claim removed from the review ledger.');
    const remaining = validatedClaims.filter(
      (c) => c.claim_id !== claim.claim_id && c.review_status !== 'REJECTED'
    );
    if (remaining[0]) handleSelectClaimRecord(remaining[0]);
    else setInternalSelectedClaimId(null);
    onResumeContentGeneration?.();
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClaim) return;
    const wasApproved = editingClaim.review_status === 'HUMAN_APPROVED';
    onUpdateClaim({ ...editingClaim, updated_at: new Date().toISOString() }, wasApproved);
    setEditingClaim(null);
  };

  const handleCreateManualClaim = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClaimText.trim() || !newSelectedEvidenceId) {
      setAiError('Select a linked passage and enter a claim statement.');
      return;
    }
    const newClaim: ClaimRecord = {
      claim_id: `claim_${activePaper.paper_id}_manual_${Date.now().toString(36)}`,
      paper_id: activePaper.paper_id,
      claim_text: newClaimText.trim(),
      evidence_ids: [newSelectedEvidenceId],
      exact_supporting_quote: newQuote.trim(),
      population: newPopulation.trim() || 'NOT REPORTED',
      study_design: newStudyDesign.trim() || 'NOT REPORTED',
      intervention_or_exposure: 'NOT REPORTED',
      comparison: 'NOT REPORTED',
      outcome: 'NOT REPORTED',
      numbers_and_units: newNumbers.trim() || 'NOT REPORTED',
      limitations: newLimitations.trim() || 'NOT REPORTED',
      certainty_notes: 'Drafted manually from verbatim passage.',
      risk_flags: [],
      review_status: 'READY_FOR_HUMAN_REVIEW',
      reviewer_note: 'Manually drafted claim.',
      updated_at: new Date().toISOString(),
    };
    onAddClaim(newClaim);
    setShowNewClaimModal(false);
    setNewClaimText('');
    setNewQuote('');
    handleSelectClaimRecord(newClaim);
  };

  const statusTone = (status: ClaimRecord['review_status']) => {
    if (status === 'HUMAN_APPROVED') return 'text-[#24483C] bg-[#EDF3EE]';
    if (status === 'FLAGGED') return 'text-[#8D5338] bg-[#FAF2EC]';
    if (status === 'BLOCKED' || status === 'REJECTED') return 'text-[#9B2C2C] bg-[#FDF0EE]';
    return 'text-[#4F5D55] bg-[#F2F5F1]';
  };

  return (
    <div className="max-w-[1440px] mx-auto p-4 sm:p-6 space-y-6">
      {/* Header */}
      <div className="bg-white border border-[#E3E9E3] rounded-xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-serif text-[26px] leading-tight text-[#252E29]">
            Claim Review Ledger
          </h1>
          <p className="text-[13px] text-[#627067]">
            12-rule deterministic checks validate verbatim quotes, numbers, and caveats. Only a human reviewer can approve claims for publishing.
          </p>
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] pt-1 tabular-nums">
            <span className="text-[#24483C] font-medium">{approvedCount} approved</span>
            <span className="text-[#CBD4CB]">·</span>
            <span className="text-[#8D5338] font-medium">{flaggedCount} flagged</span>
            <span className="text-[#CBD4CB]">·</span>
            <span className={blockedCount > 0 ? 'text-[#9B2C2C] font-medium' : 'text-[#627067]'}>
              {blockedCount} blocked
            </span>
            <span className="text-[#CBD4CB]">·</span>
            <span className="text-[#627067]">{validatedClaims.length} total</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
          <button
            type="button"
            onClick={() => setShowNewClaimModal(true)}
            className="px-3 py-1.5 bg-white hover:bg-[#F7F8F5] text-[#252E29] border border-[#DCE4DD] rounded-lg font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#24483C]" />
            New claim
          </button>

          <button
            type="button"
            onClick={handleDraftClaims}
            disabled={isGeneratingAiClaims}
            className="px-3.5 py-1.5 bg-white hover:bg-[#F7F8F5] disabled:opacity-50 text-[#252E29] border border-[#DCE4DD] rounded-lg font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            {isGeneratingAiClaims ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-[#24483C]" />}
            {isGeneratingAiClaims ? 'Drafting…' : 'Draft claims (AI)'}
          </button>

          <button
            type="button"
            onClick={handleAutoAuditAll}
            disabled={isAuditingClaims || paperClaims.length === 0}
            className="px-3.5 py-1.5 bg-[#24483C] hover:bg-[#1B372E] disabled:opacity-50 text-white rounded-lg font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            {isAuditingClaims ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            {isAuditingClaims ? 'Auditing…' : 'Audit all claims'}
          </button>

          {approvedCount > 0 && (
            <button
              type="button"
              onClick={onNavigateToStudio}
              className="px-3.5 py-1.5 bg-[#FAFBF9] hover:bg-[#EDF3EE] border border-[#DCE4DD] text-[#24483C] rounded-lg font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              Content Studio
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {auditSummary && (
        <div className="p-3.5 bg-[#EDF3EE] border border-[#C9D8CC] text-[#24483C] text-[13px] flex items-center justify-between gap-2 rounded-lg" role="status">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {auditSummary}
          </span>
          <button type="button" onClick={() => setAuditSummary(null)} className="p-0.5 cursor-pointer" aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {aiError && (
        <div className="p-3.5 bg-[#FDF0EE] border border-[#EBCBC6] text-[#9B2C2C] text-[13px] rounded-lg flex items-center justify-between gap-2" role="alert">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {aiError}
          </span>
          <button type="button" onClick={() => setAiError(null)} className="p-0.5 cursor-pointer" aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left List */}
        <div className="lg:col-span-7 bg-white border border-[#E3E9E3] rounded-xl flex flex-col overflow-hidden">
          <div className="p-3.5 border-b border-[#E3E9E3] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 bg-[#FAFBF9]">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[#627067] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search claims, populations, quotes…"
                className="w-full h-9 bg-white border border-[#DCE4DD] text-[13px] pl-9 pr-3 text-[#252E29] placeholder:text-[#86928A] rounded-lg focus:outline-none focus:border-[#24483C]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 text-[12px]">
              {[
                { key: 'ALL', label: 'All' },
                { key: 'READY_FOR_HUMAN_REVIEW', label: 'Pending' },
                { key: 'HUMAN_APPROVED', label: 'Approved' },
                { key: 'FLAGGED', label: 'Flagged' },
                { key: 'BLOCKED', label: 'Blocked' },
                { key: 'REJECTED', label: 'Rejected' },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setStatusFilter(item.key)}
                  className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                    statusFilter === item.key
                      ? 'bg-[#24483C] text-white font-medium'
                      : 'text-[#627067] hover:text-[#252E29] hover:bg-[#EDF1EC]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-[#E3E9E3] max-h-[740px] overflow-y-auto">
            {filteredClaims.length > 0 ? (
              filteredClaims.map((claim) => {
                const isSelected = activeClaim?.claim_id === claim.claim_id;
                const hasBlockers = claim.validation_findings?.some((f) => f.severity === 'BLOCKER');
                const hasFlags = claim.validation_findings?.some((f) => f.severity === 'FLAG');

                return (
                  <button
                    key={claim.claim_id}
                    type="button"
                    onClick={() => handleSelectClaimRecord(claim)}
                    className={`w-full text-left p-4 transition-colors cursor-pointer space-y-2 ${
                      isSelected ? 'bg-[#EDF3EE]/50' : 'hover:bg-[#FAFBF9]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <span className={`px-2 py-0.5 rounded font-medium ${statusTone(claim.review_status)}`}>
                        {claim.review_status.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[#627067]">{claim.study_design}</span>
                    </div>

                    <p className="font-serif text-[15.5px] leading-snug text-[#252E29]">
                      {claim.claim_text}
                    </p>

                    <div className="flex items-center justify-between text-[12px] text-[#627067]">
                      <span className="truncate max-w-[280px]">{claim.population}</span>
                      {hasBlockers ? (
                        <span className="text-[#9B2C2C] inline-flex items-center gap-1 font-medium">
                          <XCircle className="w-3.5 h-3.5" /> Blocker
                        </span>
                      ) : hasFlags ? (
                        <span className="text-[#8D5338] inline-flex items-center gap-1 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5" /> Flagged
                        </span>
                      ) : (
                        <span className="text-[#24483C] inline-flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" /> Valid
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="p-10 text-center text-[13px] text-[#627067]">
                No claims match this filter.
              </div>
            )}
          </div>
        </div>

        {/* Right Detail Deck */}
        <div className="lg:col-span-5 bg-white border border-[#E3E9E3] rounded-xl p-5 space-y-5 sticky top-20">
          {activeClaim ? (
            <>
              <div className="flex items-center justify-between border-b border-[#E3E9E3] pb-3">
                <span className="text-[12px] font-semibold text-[#252E29]">Verification detail</span>
                <span className={`text-[11.5px] px-2 py-0.5 rounded font-medium ${statusTone(activeClaim.review_status)}`}>
                  {activeClaim.review_status.replace(/_/g, ' ')}
                </span>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11.5px] font-medium text-[#627067] block">Claim statement</span>
                <p className="font-serif text-[17px] leading-snug text-[#252E29] p-3.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-lg">
                  {activeClaim.claim_text}
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11.5px] text-[#627067]">
                  <span className="font-medium inline-flex items-center gap-1">
                    <Quote className="w-3.5 h-3.5 text-[#24483C]" />
                    Source quote
                  </span>
                  {linkedPassage && (
                    <button
                      type="button"
                      onClick={() => onViewSourcePassage(linkedPassage.evidence_id)}
                      className="text-[#24483C] hover:underline inline-flex items-center gap-1 cursor-pointer font-medium"
                    >
                      p. {linkedPassage.pdf_page_index} · {linkedPassage.section}
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <blockquote className="p-3 bg-[#FAFBF9] border border-[#E3E9E3] rounded-lg font-serif text-[13px] italic text-[#37423B] leading-relaxed">
                  “{activeClaim.exact_supporting_quote || linkedPassage?.verbatim_text || 'No verbatim quote found.'}”
                </blockquote>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-[12px] border-t border-[#E3E9E3] pt-4">
                <div className="p-2.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-lg">
                  <span className="text-[11px] text-[#627067] block">Population</span>
                  <span className="font-medium text-[#252E29] block mt-0.5">{activeClaim.population}</span>
                </div>
                <div className="p-2.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-lg">
                  <span className="text-[11px] text-[#627067] block">Study design</span>
                  <span className="font-medium text-[#252E29] block mt-0.5">{activeClaim.study_design}</span>
                </div>
              </div>

              <div className="border-t border-[#E3E9E3] pt-4 space-y-2">
                <span className="text-[11.5px] font-medium text-[#627067] block">12-rule validation</span>
                {activeClaim.validation_findings && activeClaim.validation_findings.length > 0 ? (
                  <div className="space-y-2">
                    {activeClaim.validation_findings.map((f, i) => (
                      <div
                        key={i}
                        className={`p-2.5 text-[12px] rounded-lg border space-y-0.5 ${
                          f.severity === 'BLOCKER'
                            ? 'bg-[#FDF0EE] border-[#EBCBC6] text-[#9B2C2C]'
                            : 'bg-[#FAF2EC] border-[#EBD5C6] text-[#8D5338]'
                        }`}
                      >
                        <div className="flex items-center justify-between font-mono text-[10.5px]">
                          <span>{f.rule_id}</span>
                          <span>{f.severity}</span>
                        </div>
                        <p className="text-[#252E29] font-medium">{f.reason}</p>
                        <p className="text-[11px] text-[#627067]">{f.recommended_action}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-2.5 bg-[#EDF3EE] border border-[#C9D8CC] text-[#24483C] text-[12px] flex items-center gap-2 font-medium rounded-lg">
                    <Check className="w-3.5 h-3.5" />
                    All deterministic checks passed
                  </div>
                )}
              </div>

              {/* Decision Controls */}
              <div className="border-t border-[#E3E9E3] pt-4 space-y-2">
                {activeClaim.review_status !== 'HUMAN_APPROVED' && (
                  <button
                    type="button"
                    onClick={() => handleApprove(activeClaim)}
                    className="w-full py-2.5 px-3 text-[13px] font-medium bg-[#24483C] hover:bg-[#1B372E] text-white rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Approve claim (human sign-off)
                  </button>
                )}

                <div className="grid grid-cols-3 gap-2 text-[12px]">
                  <button
                    type="button"
                    onClick={() => {
                      setFlagNote(activeClaim.reviewer_note || '');
                      setShowFlagForm((v) => !v);
                    }}
                    className="py-1.5 px-2 bg-white hover:bg-[#FAF2EC] border border-[#DCE4DD] text-[#8D5338] font-medium inline-flex items-center justify-center gap-1 cursor-pointer rounded-lg"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Flag
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingClaim(activeClaim)}
                    className="py-1.5 px-2 bg-white hover:bg-[#F7F8F5] border border-[#DCE4DD] text-[#252E29] font-medium inline-flex items-center justify-center gap-1 cursor-pointer rounded-lg"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#627067]" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRejectId(activeClaim.claim_id)}
                    className="py-1.5 px-2 bg-white hover:bg-[#FDF0EE] border border-[#DCE4DD] text-[#9B2C2C] font-medium inline-flex items-center justify-center gap-1 cursor-pointer rounded-lg"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>

                {confirmRejectId === activeClaim.claim_id && (
                  <div className="p-3 bg-[#FDF0EE] border border-[#EBCBC6] rounded-lg flex items-center justify-between gap-2 text-[12px]">
                    <span className="text-[#9B2C2C]">Remove this claim?</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleConfirmReject(activeClaim)}
                        className="px-2.5 py-1 bg-[#9B2C2C] text-white font-medium rounded-md cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRejectId(null)}
                        className="px-2 py-1 text-[#627067] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {showFlagForm && (
                  <form onSubmit={handleFlagSubmit} className="space-y-2 pt-1">
                    <textarea
                      rows={2}
                      value={flagNote}
                      onChange={(e) => setFlagNote(e.target.value)}
                      placeholder="Reviewer flag note or required caveat…"
                      className="w-full px-3 py-2 text-[12.5px] rounded-lg border border-[#DCE4DD] bg-[#FAFBF9] focus:outline-none focus:border-[#24483C]"
                      autoFocus
                    />
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setShowFlagForm(false)} className="px-2.5 py-1 text-[12px] text-[#627067] cursor-pointer">
                        Cancel
                      </button>
                      <button type="submit" className="px-3 py-1 text-[12px] font-medium bg-[#C47B5A] text-white rounded-lg cursor-pointer">
                        Save flag
                      </button>
                    </div>
                  </form>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleAuditSingleClaim(activeClaim)}
                    disabled={isAuditingClaims}
                    className="py-1.5 px-2.5 text-[12px] font-medium bg-white hover:bg-[#F7F8F5] border border-[#DCE4DD] text-[#252E29] rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isAuditingClaims ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-[#24483C]" />}
                    Audit draft
                  </button>
                  {onNavigateToVerify && (
                    <button
                      type="button"
                      onClick={() => onNavigateToVerify(activeClaim.claim_text)}
                      className="py-1.5 px-2.5 text-[12px] font-medium bg-[#FAFBF9] hover:bg-[#EDF3EE] border border-[#DCE4DD] text-[#24483C] rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Verify live
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-[13px] text-[#627067]">
              Select a claim to inspect its evidence and validation findings.
            </div>
          )}
        </div>
      </div>

      {/* Edit Modal */}
      {editingClaim && (
        <div className="fixed inset-0 z-50 bg-[#1B221E]/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E9E3] max-w-lg w-full p-6 space-y-4 rounded-xl shadow-lg">
            <div className="flex items-center justify-between border-b border-[#E3E9E3] pb-3">
              <h3 className="font-serif text-[20px] text-[#252E29]">Edit claim</h3>
              <button type="button" onClick={() => setEditingClaim(null)} className="text-[#627067] p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3.5 text-[13px]">
              <div className="space-y-1">
                <label className="text-[12px] font-medium text-[#37423B]">Claim statement</label>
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
          <div className="bg-white border border-[#E3E9E3] max-w-lg w-full p-6 space-y-4 rounded-xl shadow-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E3E9E3] pb-3">
              <h3 className="font-serif text-[20px] text-[#252E29]">New claim</h3>
              <button type="button" onClick={() => setShowNewClaimModal(false)} className="text-[#627067] p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateManualClaim} className="space-y-3 text-[13px]">
              <div className="space-y-1">
                <label className="text-[12px] font-medium text-[#37423B]">Linked source passage</label>
                <select
                  value={newSelectedEvidenceId}
                  onChange={(e) => {
                    setNewSelectedEvidenceId(e.target.value);
                    const p = paperPassages.find((item) => item.evidence_id === e.target.value);
                    if (p) setNewQuote(p.verbatim_text.substring(0, 220));
                  }}
                  className="w-full h-9 px-3 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg focus:outline-none focus:border-[#24483C]"
                  required
                >
                  <option value="">Select passage…</option>
                  {paperPassages.map((p) => (
                    <option key={p.evidence_id} value={p.evidence_id}>
                      Page {p.pdf_page_index} ({p.section}): {p.verbatim_text.substring(0, 50)}…
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[12px] font-medium text-[#37423B]">Claim statement</label>
                <textarea
                  value={newClaimText}
                  onChange={(e) => setNewClaimText(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg focus:outline-none focus:border-[#24483C]"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-[12px] font-medium text-[#37423B]">Verbatim quote</label>
                <textarea
                  value={newQuote}
                  onChange={(e) => setNewQuote(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg font-serif italic focus:outline-none focus:border-[#24483C]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[#37423B]">Population</label>
                  <input type="text" value={newPopulation} onChange={(e) => setNewPopulation(e.target.value)} className="w-full h-9 px-3 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg" />
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[#37423B]">Study design</label>
                  <input type="text" value={newStudyDesign} onChange={(e) => setNewStudyDesign(e.target.value)} className="w-full h-9 px-3 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg" />
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[#37423B]">Numbers & units</label>
                  <input type="text" value={newNumbers} onChange={(e) => setNewNumbers(e.target.value)} className="w-full h-9 px-3 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg" />
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[#37423B]">Limitations</label>
                  <input type="text" value={newLimitations} onChange={(e) => setNewLimitations(e.target.value)} className="w-full h-9 px-3 bg-[#FAFBF9] border border-[#DCE4DD] rounded-lg" />
                </div>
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
