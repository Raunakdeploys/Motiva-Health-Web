import React, { useState } from 'react';
import { ClaimRecord, EvidencePassage, PaperRecord } from '../types';
import {
  CheckCircle2,
  AlertTriangle,
  BookOpen,
  Quote,
  Check,
  X,
  Edit3,
} from 'lucide-react';

interface ContextInspectorProps {
  selectedClaim: ClaimRecord | null;
  evidencePassage: EvidencePassage | null;
  activePaper: PaperRecord | null;
  onApproveClaim?: (claim: ClaimRecord) => void;
  onFlagClaim?: (claim: ClaimRecord, note: string) => void;
  onRejectClaim?: (claim: ClaimRecord) => void;
  onEditClaim?: (claim: ClaimRecord) => void;
  onClose?: () => void;
  isOpen: boolean;
}

export const ContextInspector: React.FC<ContextInspectorProps> = ({
  selectedClaim,
  evidencePassage,
  onApproveClaim,
  onFlagClaim,
  onEditClaim,
  onClose,
  isOpen,
}) => {
  const [showFlagInput, setShowFlagInput] = useState(false);
  const [flagNote, setFlagNote] = useState('');

  if (!isOpen) return null;

  const statusLabel = (s: ClaimRecord['review_status']) => s.replace(/_/g, ' ');
  const statusColor = (s: ClaimRecord['review_status']) => {
    if (s === 'HUMAN_APPROVED') return 'text-[#24483C]';
    if (s === 'FLAGGED') return 'text-[#8D5338]';
    if (s === 'BLOCKED' || s === 'REJECTED') return 'text-[#9B2C2C]';
    return 'text-[#627067]';
  };

  return (
    <aside className="w-full lg:w-[320px] shrink-0 bg-white border-l border-[#E3E9E3] flex flex-col h-full overflow-y-auto">
      <div className="h-14 px-4 border-b border-[#E3E9E3] flex items-center justify-between shrink-0 bg-[#FAFBF9]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[12px] font-semibold text-[#252E29]">Inspector</span>
          {selectedClaim && (
            <>
              <span className="text-[#CBD4CB]">·</span>
              <span className={`text-[11px] font-medium truncate ${statusColor(selectedClaim.review_status)}`}>
                {statusLabel(selectedClaim.review_status)}
              </span>
            </>
          )}
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="text-[#627067] hover:text-[#252E29] p-1 cursor-pointer"
            title="Close inspector"
            aria-label="Close inspector"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {selectedClaim ? (
        <div className="p-4 space-y-5 text-[12.5px] text-[#252E29]">
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#627067] block">Claim statement</span>
            <p className="p-3 bg-[#F7F8F5] border border-[#E3E9E3] rounded-lg leading-relaxed font-medium">
              {selectedClaim.claim_text}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[#627067]">
              <span className="font-medium inline-flex items-center gap-1">
                <Quote className="w-3 h-3 text-[#24483C]" />
                Supporting quote
              </span>
              <span className="tabular-nums">
                {evidencePassage ? `p. ${evidencePassage.pdf_page_index}` : 'Unlinked'}
              </span>
            </div>
            <blockquote className="p-3 bg-[#FAFBF9] border border-[#E3E9E3] rounded-lg font-serif text-[13px] italic leading-relaxed text-[#37423B]">
              “{selectedClaim.exact_supporting_quote || evidencePassage?.verbatim_text || 'No verbatim quote linked.'}”
            </blockquote>
            <div className="flex items-center justify-between text-[11px] text-[#627067]">
              <span>{evidencePassage?.section || 'Passage'}</span>
              <span className="font-mono truncate max-w-[140px]">{selectedClaim.evidence_ids[0] || 'none'}</span>
            </div>
          </div>

          <div className="border-t border-[#E3E9E3] pt-4 space-y-2.5">
            <span className="text-[11px] font-medium text-[#627067] block">Methodology</span>
            <div className="grid grid-cols-2 gap-2 text-[12px]">
              <div className="p-2.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-lg">
                <span className="text-[11px] text-[#627067] block">Population</span>
                <span className="font-medium block mt-0.5 leading-snug">{selectedClaim.population}</span>
              </div>
              <div className="p-2.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-lg">
                <span className="text-[11px] text-[#627067] block">Design</span>
                <span className="font-medium block mt-0.5 leading-snug">{selectedClaim.study_design}</span>
              </div>
            </div>
            {selectedClaim.numbers_and_units && selectedClaim.numbers_and_units !== 'NOT REPORTED' && (
              <div className="p-2.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-lg text-[12px]">
                <span className="text-[11px] text-[#627067] block">Reported metrics</span>
                <span className="font-mono text-[11.5px] block mt-0.5">{selectedClaim.numbers_and_units}</span>
              </div>
            )}
          </div>

          <div className="border-t border-[#E3E9E3] pt-4 space-y-2">
            <span className="text-[11px] font-medium text-[#627067] block">Validation checks</span>
            {selectedClaim.validation_findings && selectedClaim.validation_findings.length > 0 ? (
              <div className="space-y-2">
                {selectedClaim.validation_findings.map((f, idx) => (
                  <div
                    key={idx}
                    className={`p-2.5 rounded-lg border text-[11.5px] leading-snug space-y-1 ${
                      f.severity === 'BLOCKER'
                        ? 'bg-[#FDF0EE] border-[#EBCBC6] text-[#9B2C2C]'
                        : 'bg-[#FAF2EC] border-[#EBD5C6] text-[#8D5338]'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span>{f.rule_id}</span>
                      <span>{f.severity}</span>
                    </div>
                    <p className="text-[#252E29] font-medium">{f.reason}</p>
                    <p className="text-[11px] text-[#627067]">{f.recommended_action}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-2.5 bg-[#EDF3EE] border border-[#C9D8CC] text-[#24483C] flex items-center gap-2 text-[12px] font-medium rounded-lg">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>Passed deterministic checks</span>
              </div>
            )}
          </div>

          {selectedClaim.limitations && selectedClaim.limitations !== 'NOT REPORTED' && (
            <div className="border-t border-[#E3E9E3] pt-4 space-y-1">
              <span className="text-[11px] font-medium text-[#627067] block">Limitations</span>
              <p className="text-[12px] text-[#4F5D55] leading-relaxed italic">
                {selectedClaim.limitations}
              </p>
            </div>
          )}

          <div className="border-t border-[#E3E9E3] pt-4 space-y-2">
            <span className="text-[11px] font-medium text-[#627067] block">Editorial decision</span>
            {onApproveClaim && (
              <button
                type="button"
                onClick={() => onApproveClaim(selectedClaim)}
                className="w-full py-2 px-3 bg-[#24483C] hover:bg-[#1B372E] text-white text-[12.5px] font-medium flex items-center justify-center gap-1.5 cursor-pointer rounded-lg transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {selectedClaim.review_status === 'HUMAN_APPROVED'
                    ? 'Human approved'
                    : 'Approve for Studio'}
                </span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-2">
              {onFlagClaim && (
                <button
                  type="button"
                  onClick={() => {
                    setFlagNote(selectedClaim.reviewer_note || '');
                    setShowFlagInput((v) => !v);
                  }}
                  className="py-1.5 px-2 bg-white hover:bg-[#FAF2EC] border border-[#DCE4DD] text-[#8D5338] text-[12px] font-medium flex items-center justify-center gap-1 cursor-pointer rounded-lg"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Flag</span>
                </button>
              )}

              {onEditClaim && (
                <button
                  type="button"
                  onClick={() => onEditClaim(selectedClaim)}
                  className="py-1.5 px-2 bg-white hover:bg-[#F7F8F5] border border-[#DCE4DD] text-[#252E29] text-[12px] font-medium flex items-center justify-center gap-1 cursor-pointer rounded-lg"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[#627067]" />
                  <span>Edit</span>
                </button>
              )}
            </div>

            {showFlagInput && onFlagClaim && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onFlagClaim(selectedClaim, flagNote.trim());
                  setShowFlagInput(false);
                }}
                className="pt-2 space-y-2"
              >
                <textarea
                  rows={2}
                  value={flagNote}
                  onChange={(e) => setFlagNote(e.target.value)}
                  placeholder="Reason for flagging or caveat needed…"
                  className="w-full px-2.5 py-2 text-[12px] rounded-lg border border-[#DCE4DD] bg-[#FAFBF9] focus:outline-none focus:border-[#24483C]"
                  autoFocus
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowFlagInput(false)}
                    className="px-2.5 py-1 text-[11.5px] text-[#627067] hover:text-[#252E29] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1 text-[11.5px] font-medium bg-[#C47B5A] hover:bg-[#A66142] text-white rounded-lg cursor-pointer"
                  >
                    Save flag
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      ) : evidencePassage ? (
        <div className="p-4 space-y-3 text-[12.5px] text-[#252E29]">
          <div className="text-[12px] text-[#627067]">
            Page {evidencePassage.pdf_page_index} · {evidencePassage.section}
          </div>
          <blockquote className="p-3 bg-[#FAFBF9] border border-[#E3E9E3] rounded-lg font-serif italic text-[13px] leading-relaxed text-[#37423B]">
            “{evidencePassage.verbatim_text}”
          </blockquote>
          <div className="text-[11.5px] text-[#627067] tabular-nums">
            {evidencePassage.char_count} characters
          </div>
        </div>
      ) : (
        <div className="p-6 text-center text-[#627067] space-y-2">
          <BookOpen className="w-5 h-5 mx-auto text-[#8A968D]" />
          <p className="text-[12.5px]">Select any claim or passage to inspect its source provenance and validation checks.</p>
        </div>
      )}
    </aside>
  );
};
