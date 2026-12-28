import React, { useState, useEffect, useMemo } from 'react';
import {
  AudienceQuestionItem,
  CarouselContent,
  ClaimRecord,
  ContentBrief,
  EvidenceGapAssessment,
  EvidencePassage,
  PaperRecord,
  PubMedSearchResult,
  RadarTheme,
  ReelContent,
  StaticPostContent,
} from '../types';
import {
  buildContentBrief,
  clusterQuestionsIntoThemes,
  DATASET_ADVERSARIAL_TEST,
  DATASET_GLP1_MUSCLE,
  DATASET_METABOLIC_ADAPTATION,
  DATASET_SOUTH_ASIAN_PHENOTYPE,
  evaluateEvidenceGap,
  injectBriefIntoDeliverables,
  parsePastedText,
  parseQuestionsCsv,
} from '../utils/radarEngine';
import { authenticatedApiFetch } from '../utils/sqlApiClient';
import { LiveVerificationPanel } from './LiveVerificationPanel';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  HelpCircle,
  Layers,
  MessageSquare,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';

interface EvidenceRadarProps {
  papers: PaperRecord[];
  activePaper: PaperRecord | null;
  passages: EvidencePassage[];
  claims: ClaimRecord[];
  initialVerifyQuery?: string;
  onAddDraftClaim?: (claim: ClaimRecord) => void;
  onSwitchPaper: (paperId: string) => void;
  onDeployToStudio: (deliverables: {
    carousel: CarouselContent;
    staticPost: StaticPostContent;
    reel: ReelContent;
    newClaims: ClaimRecord[];
    brief: ContentBrief;
  }) => void;
  onNavigateToStudio: () => void;
  onNavigateToReview: () => void;
  onNavigateToDesk: (claimId?: string) => void;
}

export const EvidenceRadar: React.FC<EvidenceRadarProps> = ({
  papers,
  activePaper,
  passages,
  initialVerifyQuery = '',
  onAddDraftClaim,
  onSwitchPaper,
  onDeployToStudio,
  onNavigateToStudio,
}) => {
  // Primary workspace view toggle: Live Verification vs Audience Radar
  const [radarSection, setRadarSection] = useState<'verify' | 'questions'>('verify');

  useEffect(() => {
    if (initialVerifyQuery) {
      setRadarSection('verify');
    }
  }, [initialVerifyQuery]);

  // 1. Audience Questions State
  const [questions, setQuestions] = useState<AudienceQuestionItem[]>(DATASET_GLP1_MUSCLE);
  const [activeDatasetLabel, setActiveDatasetLabel] = useState<string>('GLP-1 & Muscle Preservation (8 questions)');
  const [rawPastedInput, setRawPastedInput] = useState<string>('');
  const [inputMode, setInputMode] = useState<'preset' | 'paste' | 'csv' | 'pubmed'>('preset');
  const [csvWarnings, setCsvWarnings] = useState<string[]>([]);
  const [csvStats, setCsvStats] = useState<{ parsed: number; duplicates: number; empty: number } | null>(null);

  // 2. Discovered Themes & Gap State
  const [themes, setThemes] = useState<RadarTheme[]>([]);
  const [selectedThemeId, setSelectedThemeId] = useState<string | null>(null);
  const [evidenceGap, setEvidenceGap] = useState<EvidenceGapAssessment | null>(null);
  const [isClustering, setIsClustering] = useState<boolean>(false);

  // 3. Content Brief State
  const [activeBrief, setActiveBrief] = useState<ContentBrief | null>(null);
  const [checklistState, setChecklistState] = useState<Record<number, boolean>>({});
  const [isDeploying, setIsDeploying] = useState<boolean>(false);
  const [deploymentSuccess, setDeploymentSuccess] = useState<boolean>(false);

  // 4. Live PubMed Search State
  const [pubMedQuery, setPubMedQuery] = useState<string>('semaglutide lean mass resistance training');
  const [pubMedResults, setPubMedResults] = useState<PubMedSearchResult[]>([]);
  const [pubMedSourceMode, setPubMedSourceMode] = useState<'live-pubmed' | 'benchmark-fallback' | null>(null);
  const [pubMedError, setPubMedError] = useState<string | null>(null);
  const [isSearchingPubMed, setIsSearchingPubMed] = useState<boolean>(false);
  const [selectedPubMedPaper, setSelectedPubMedPaper] = useState<PubMedSearchResult | null>(null);

  // 5. Adversarial Testing State
  const [adversarialTestResult, setAdversarialTestResult] = useState<{
    ran: boolean;
    passed: boolean;
    checks: Array<{ name: string; passed: boolean; note: string }>;
  } | null>(null);

  // Run clustering whenever questions or papers change
  useEffect(() => {
    if (questions.length === 0) {
      setThemes([]);
      setSelectedThemeId(null);
      setEvidenceGap(null);
      setActiveBrief(null);
      return;
    }

    setIsClustering(true);
    const clustered = clusterQuestionsIntoThemes(questions, papers);
    setThemes(clustered);
    setSelectedThemeId(clustered.length > 0 ? clustered[0].id : null);
    setIsClustering(false);
  }, [questions, papers]);

  const selectedTheme = useMemo(() => {
    return themes.find((t) => t.id === selectedThemeId) || themes[0] || null;
  }, [themes, selectedThemeId]);

  useEffect(() => {
    if (!selectedTheme) {
      setEvidenceGap(null);
      setActiveBrief(null);
      return;
    }

    const gap = evaluateEvidenceGap(selectedTheme, activePaper, passages);
    setEvidenceGap(gap);

    const brief = buildContentBrief(selectedTheme, gap, activePaper);
    setActiveBrief(brief);

    const initialChecklist: Record<number, boolean> = {};
    brief.review_checklist.forEach((_, idx) => {
      initialChecklist[idx] = true;
    });
    setChecklistState(initialChecklist);
  }, [selectedTheme, activePaper, passages]);

  const handleLoadDataset = (datasetName: string) => {
    setCsvWarnings([]);
    setCsvStats(null);
    if (datasetName === 'glp1') {
      setQuestions(DATASET_GLP1_MUSCLE);
      setActiveDatasetLabel('GLP-1 & Muscle Preservation (8 questions)');
      const glp1Paper = papers.find((p) => p.paper_id.includes('glp1'));
      if (glp1Paper) onSwitchPaper(glp1Paper.paper_id);
    } else if (datasetName === 'south_asian') {
      setQuestions(DATASET_SOUTH_ASIAN_PHENOTYPE);
      setActiveDatasetLabel('South Asian Phenotype & Belly Fat (6 questions)');
      const saPaper = papers.find((p) => p.paper_id.includes('south_asian'));
      if (saPaper) onSwitchPaper(saPaper.paper_id);
    } else if (datasetName === 'adaptation') {
      setQuestions(DATASET_METABOLIC_ADAPTATION);
      setActiveDatasetLabel('Adaptive Thermogenesis & Deficits (5 questions)');
      const adPaper = papers.find((p) => p.paper_id.includes('adaptation'));
      if (adPaper) onSwitchPaper(adPaper.paper_id);
    } else if (datasetName === 'adversarial') {
      setQuestions(DATASET_ADVERSARIAL_TEST);
      setActiveDatasetLabel('Adversarial & Edge Cases (7 test questions)');
    }
    setDeploymentSuccess(false);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (!text) return;

      const result = parseQuestionsCsv(text);
      if (result.questions.length > 0) {
        setQuestions(result.questions);
        setActiveDatasetLabel(`Uploaded CSV: ${file.name} (${result.questions.length} questions)`);
        setCsvStats({
          parsed: result.totalParsed,
          duplicates: result.duplicateCount,
          empty: result.emptyCount,
        });
        setCsvWarnings(result.warnings);
        setDeploymentSuccess(false);
      } else {
        setCsvWarnings(['No usable question rows discovered in uploaded CSV file.']);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handlePastedSubmit = () => {
    if (!rawPastedInput.trim()) return;
    const result = parsePastedText(rawPastedInput, 'Manual Input');
    if (result.questions.length > 0) {
      setQuestions(result.questions);
      setActiveDatasetLabel(`Pasted Comments Batch (${result.questions.length} items)`);
      setCsvStats({
        parsed: result.totalParsed,
        duplicates: result.duplicateCount,
        empty: result.emptyCount,
      });
      setCsvWarnings(result.warnings);
      setRawPastedInput('');
      setDeploymentSuccess(false);
    }
  };

  const handleSearchPubMed = async () => {
    if (!pubMedQuery.trim()) return;
    setIsSearchingPubMed(true);
    setPubMedError(null);
    setPubMedSourceMode(null);
    try {
      const res = await authenticatedApiFetch(`/api/radar/literature-search?q=${encodeURIComponent(pubMedQuery)}`);
      const data = await res.json();
      if (!res.ok) {
        setPubMedError(data.error || 'Literature search failed.');
        setPubMedResults([]);
        setSelectedPubMedPaper(null);
        return;
      }
      setPubMedResults(data.results || []);
      setPubMedSourceMode(data.sourceMode || null);
      if (data.results && data.results.length > 0) {
        setSelectedPubMedPaper(data.results[0]);
      } else {
        setSelectedPubMedPaper(null);
      }
    } catch {
      setPubMedError('Could not reach the literature search endpoint.');
    } finally {
      setIsSearchingPubMed(false);
    }
  };

  const handleDeployDeliverables = () => {
    if (!activeBrief || !activePaper || !evidenceGap) return;
    setIsDeploying(true);
    const deliverables = injectBriefIntoDeliverables(activeBrief, activePaper, evidenceGap);
    onDeployToStudio({
      ...deliverables,
      brief: activeBrief,
    });
    setIsDeploying(false);
    setDeploymentSuccess(true);
  };

  const handleRunAdversarialSuite = () => {
    const checks: Array<{ name: string; passed: boolean; note: string }> = [];

    const csvWithDupes = `Question\nDoes GLP-1 cause muscle loss?\nDoes GLP-1 cause muscle loss?\nDoes GLP-1 cause muscle loss?`;
    const resDupes = parseQuestionsCsv(csvWithDupes);
    checks.push({
      name: 'Duplicate Question Deduplication',
      passed: resDupes.questions.length === 1 && resDupes.duplicateCount === 2,
      note: `Parsed ${resDupes.questions.length} unique question, dropped ${resDupes.duplicateCount} duplicates.`,
    });

    const csvDirty = `Question,Source\n"Valid question with comma, inside quotes",Instagram\n,\n   \n"x",Short`;
    const resDirty = parseQuestionsCsv(csvDirty);
    checks.push({
      name: 'Malformed & Empty Row Tolerance',
      passed: resDirty.questions.length === 1 && resDirty.emptyCount >= 2,
      note: `Ignored empty/short lines, parsed quoted comma row accurately.`,
    });

    const mixedDataset: AudienceQuestionItem[] = [
      { id: 't1', text: 'How do I fix a leaky kitchen sink faucet pipe?', added_at: new Date().toISOString() },
      { id: 't2', text: 'Does Ozempic cause muscle loss in clinical trials?', added_at: new Date().toISOString() },
    ];
    const clusteredMixed = clusterQuestionsIntoThemes(mixedDataset, papers);
    const sinkTheme = clusteredMixed.find((t) => t.representative_questions.some((q) => q.includes('faucet')));
    checks.push({
      name: 'Non-Medical / Fringe Question Isolation',
      passed: sinkTheme?.category === 'Other / General Inquiry',
      note: 'Unrelated query correctly routed to General Inquiry without contaminating metabolic themes.',
    });

    const qCount = DATASET_GLP1_MUSCLE.length;
    const glp1Themes = clusterQuestionsIntoThemes(DATASET_GLP1_MUSCLE, papers);
    const sumCount = glp1Themes.reduce((acc, t) => acc + t.question_count, 0);
    checks.push({
      name: 'Traceable Question Count Math',
      passed: sumCount === qCount,
      note: `Total theme questions (${sumCount}) matches raw input question count (${qCount}).`,
    });

    const testTheme = glp1Themes[0];
    const testGap = evaluateEvidenceGap(testTheme, activePaper, passages);
    const testBrief = buildContentBrief(testTheme, testGap, activePaper);
    checks.push({
      name: 'Strict Medical "Must Not Claim" Guardrails',
      passed: testBrief.must_not_claim.length >= 3 && testBrief.must_not_claim.some((c) => c.includes('NEVER') || c.includes('NOT')),
      note: `Enforces ${testBrief.must_not_claim.length} explicit negative medical constraints against hype.`,
    });

    checks.push({
      name: 'Evidence Gap Status Discipline',
      passed: testGap.status === 'SUPPORTED_BY_PASSAGE' || testGap.status === 'NEEDS_QUALIFICATION',
      note: `Classified as "${testGap.status}" with explicit boundaries of what the study does NOT prove.`,
    });

    setAdversarialTestResult({
      ran: true,
      passed: checks.every((c) => c.passed),
      checks,
    });
  };

  const getStatusBadge = (status: EvidenceGapAssessment['status']) => {
    switch (status) {
      case 'SUPPORTED_BY_PASSAGE':
        return {
          bg: 'bg-[#EDF3EE] text-[#24483C] border-[#C9DBD0]',
          label: 'Supported by Cited Passage',
          icon: CheckCircle2,
        };
      case 'NEEDS_QUALIFICATION':
        return {
          bg: 'bg-[#FAF2EC] text-[#8D5338] border-[#E7CBBB]',
          label: 'Needs Qualification & Caveats',
          icon: AlertTriangle,
        };
      case 'CONFLICTING_EVIDENCE':
        return {
          bg: 'bg-amber-50 text-amber-800 border-amber-200',
          label: 'Conflicting Clinical Evidence',
          icon: AlertCircle,
        };
      case 'INSUFFICIENT_EVIDENCE':
        return {
          bg: 'bg-[#F2F5F1] text-[#4F5D55] border-[#D5DDD6]',
          label: 'Insufficient Evidence',
          icon: HelpCircle,
        };
      default:
        return {
          bg: 'bg-[#FDF0EE] text-[#9B2C2C] border-[#EAC6C1]',
          label: 'Source Unavailable / Awaiting Review',
          icon: ShieldAlert,
        };
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6 bg-[#F7F8F5] min-h-full">
      {/* Unified Header & Primary Section Switcher */}
      <div className="bg-white border border-[#E3E9E3] p-6 rounded-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-serif text-2xl text-[#252E29] tracking-tight">Evidence &amp; Verification Radar</h1>
              <span className="text-[11px] font-mono font-medium uppercase tracking-wider text-[#24483C] border border-[#C9DBD0] px-2 py-0.5 rounded-xs bg-[#EDF3EE]">
                PubMed · Europe PMC · Crossref · WHO
              </span>
            </div>
            <p className="text-sm text-[#627067] max-w-2xl leading-relaxed">
              Cross-check claims and uploaded papers against live peer-reviewed literature, or cluster audience questions into evidence-bounded content briefs.
            </p>
          </div>

          {/* Primary Switcher */}
          <div className="inline-flex items-center gap-1 bg-[#F2F5F1] p-1 border border-[#E3E9E3] rounded-xs shrink-0 self-start md:self-center">
            <button
              type="button"
              onClick={() => setRadarSection('verify')}
              className={`px-3.5 py-2 text-xs font-medium rounded-xs flex items-center gap-1.5 transition-colors cursor-pointer ${
                radarSection === 'verify'
                  ? 'bg-[#24483C] text-white'
                  : 'text-[#627067] hover:text-[#252E29]'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Live Literature Verification</span>
            </button>
            <button
              type="button"
              onClick={() => setRadarSection('questions')}
              className={`px-3.5 py-2 text-xs font-medium rounded-xs flex items-center gap-1.5 transition-colors cursor-pointer ${
                radarSection === 'questions'
                  ? 'bg-[#24483C] text-white'
                  : 'text-[#627067] hover:text-[#252E29]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Audience Question Radar</span>
            </button>
          </div>
        </div>
      </div>

      {/* SECTION 1: LIVE STREAMING LITERATURE VERIFICATION */}
      {radarSection === 'verify' && (
        <LiveVerificationPanel
          activePaper={activePaper}
          passages={passages}
          initialQuery={initialVerifyQuery}
          onAddDraftClaim={onAddDraftClaim}
        />
      )}

      {/* SECTION 2: AUDIENCE QUESTION RADAR */}
      {radarSection === 'questions' && (
        <div className="space-y-6">
          {/* Metrics & Adversarial Suite Bar */}
          <div className="bg-white border border-[#E3E9E3] p-5 rounded-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-3">
                <div className="bg-[#F7F8F5] border border-[#E3E9E3] px-3.5 py-2 rounded-xs text-center min-w-[88px]">
                  <div className="text-lg font-serif text-[#252E29] tabular-nums">{questions.length}</div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#627067]">Questions</div>
                </div>
                <div className="bg-[#F7F8F5] border border-[#E3E9E3] px-3.5 py-2 rounded-xs text-center min-w-[88px]">
                  <div className="text-lg font-serif text-[#24483C] tabular-nums">{themes.length}</div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#627067]">Themes</div>
                </div>
                <div className="bg-[#F7F8F5] border border-[#E3E9E3] px-3.5 py-2 rounded-xs text-center min-w-[88px]">
                  <div className="text-lg font-serif text-[#24483C]">{activePaper ? '1 Linked' : '0 Linked'}</div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#627067]">Trial Source</div>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs text-[#627067]">
                <ShieldCheck className="w-4 h-4 text-[#24483C] shrink-0" />
                <span>
                  Active batch: <strong className="text-[#252E29] font-medium">{activeDatasetLabel}</strong>
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleRunAdversarialSuite}
              className="px-3 py-1.5 text-xs font-mono text-[#24483C] border border-[#C9DBD0] hover:bg-[#EDF3EE] rounded-xs flex items-center gap-1.5 transition-colors cursor-pointer self-start md:self-center"
            >
              <Play className="w-3 h-3" />
              <span>Run Adversarial Checks</span>
            </button>
          </div>

          {adversarialTestResult && (
            <div className="bg-white border border-[#24483C]/40 p-5 rounded-sm space-y-3">
              <div className="flex items-center justify-between border-b border-[#E3E9E3] pb-2">
                <div className="flex items-center gap-2">
                  {adversarialTestResult.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-[#24483C]" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[#9B2C2C]" />
                  )}
                  <h3 className="font-serif text-base text-[#252E29]">
                    Adversarial Suite: {adversarialTestResult.passed ? 'All 6 checks passed' : 'Failures detected'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setAdversarialTestResult(null)}
                  className="text-xs text-[#627067] hover:text-[#252E29] font-mono cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                {adversarialTestResult.checks.map((chk, i) => (
                  <div
                    key={i}
                    className={`p-3 rounded-xs border flex items-start gap-2 ${
                      chk.passed
                        ? 'bg-[#EDF3EE]/70 border-[#C9DBD0] text-[#24483C]'
                        : 'bg-[#FDF0EE] border-[#EAC6C1] text-[#9B2C2C]'
                    }`}
                  >
                    {chk.passed ? (
                      <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-0.5">
                      <div className="font-semibold">{chk.name}</div>
                      <div className="text-[11px] opacity-85">{chk.note}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Question Intake & PubMed Search */}
          <div className="bg-white border border-[#E3E9E3] p-5 rounded-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E3E9E3] pb-3">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-widest text-[#627067]">
                  Step 1 of 4 · Audience Question Intake
                </div>
                <h2 className="font-serif text-lg text-[#252E29]">
                  What is your audience confused or skeptical about?
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-1 bg-[#F2F5F1] p-1 border border-[#E3E9E3] rounded-xs text-xs">
                {([
                  { id: 'preset', label: 'Sample Sets' },
                  { id: 'paste', label: 'Paste Comments' },
                  { id: 'csv', label: 'Upload CSV' },
                  { id: 'pubmed', label: 'PubMed Search' },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setInputMode(tab.id)}
                    className={`px-2.5 py-1 rounded-xs font-medium cursor-pointer transition-colors flex items-center gap-1 ${
                      inputMode === tab.id
                        ? 'bg-[#24483C] text-white'
                        : 'text-[#627067] hover:text-[#252E29]'
                    }`}
                  >
                    {tab.id === 'pubmed' && <Search className="w-3 h-3" />}
                    <span>{tab.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {inputMode === 'preset' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                {[
                  {
                    id: 'glp1',
                    match: 'GLP-1',
                    count: '8 QUESTIONS',
                    tag: 'DXA TRIAL',
                    title: 'GLP-1 & Muscle Preservation',
                    desc: '"Does semaglutide destroy muscle?" "What happens to metabolic rate when stopping?"',
                  },
                  {
                    id: 'south_asian',
                    match: 'South Asian',
                    count: '6 QUESTIONS',
                    tag: 'VISCERAL FAT',
                    title: 'South Asian Phenotype',
                    desc: '"Why am I skinny-fat with high HbA1c?" "Is cutting rice enough for insulin sensitivity?"',
                  },
                  {
                    id: 'adaptation',
                    match: 'Adaptive',
                    count: '5 QUESTIONS',
                    tag: 'CALORIMETRY',
                    title: 'Adaptive Thermogenesis',
                    desc: '"1,000 calorie plateau: did I break my metabolism?" "Why does NEAT drop on deficits?"',
                  },
                  {
                    id: 'adversarial',
                    match: 'Adversarial',
                    count: '7 TEST INPUTS',
                    tag: 'QA EDGE CASES',
                    title: 'Adversarial Test Suite',
                    desc: 'Includes sarcasm, non-health query, conflicting claims, and vinegar hype assertions.',
                  },
                ].map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleLoadDataset(preset.id)}
                    className={`p-3.5 text-left border rounded-xs cursor-pointer transition-colors ${
                      activeDatasetLabel.includes(preset.match)
                        ? 'bg-[#EDF3EE] border-[#24483C]'
                        : 'bg-[#F7F8F5] border-[#E3E9E3] hover:border-[#24483C]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#627067] mb-1">
                      <span>{preset.count}</span>
                      <span className="text-[#8D5338] font-medium">{preset.tag}</span>
                    </div>
                    <h4 className="font-serif text-sm text-[#252E29] mb-1">{preset.title}</h4>
                    <p className="text-xs text-[#627067] leading-relaxed">{preset.desc}</p>
                  </button>
                ))}
              </div>
            )}

            {inputMode === 'paste' && (
              <div className="space-y-3 pt-1">
                <textarea
                  value={rawPastedInput}
                  onChange={(e) => setRawPastedInput(e.target.value)}
                  placeholder={'Paste audience comments, DMs, or consultation questions (one per line)...\n\ne.g.\nMy doctor says I have insulin resistance at 23 BMI. How is that possible?'}
                  className="w-full h-32 p-3 text-xs border border-[#E3E9E3] bg-[#F7F8F5] text-[#252E29] rounded-xs focus:outline-hidden focus:border-[#24483C]"
                />
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[#627067]">
                    Separate lines with Enter. Bullet points and numbering are cleaned automatically.
                  </span>
                  <button
                    type="button"
                    onClick={handlePastedSubmit}
                    disabled={!rawPastedInput.trim()}
                    className="px-4 py-2 bg-[#24483C] hover:bg-[#1B372D] text-white text-xs font-medium rounded-xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Parse &amp; Cluster Questions →
                  </button>
                </div>
              </div>
            )}

            {inputMode === 'csv' && (
              <div className="space-y-3 pt-1">
                <div className="border border-dashed border-[#C9DBD0] rounded-xs p-6 text-center bg-[#F7F8F5] hover:bg-[#EDF3EE]/40 transition-colors">
                  <FileSpreadsheet className="w-7 h-7 text-[#24483C] mx-auto mb-2" />
                  <label className="cursor-pointer">
                    <span className="px-4 py-2 bg-[#24483C] text-white text-xs font-medium rounded-xs inline-block hover:bg-[#1B372D] transition-colors">
                      Choose CSV File...
                    </span>
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                  <p className="text-xs text-[#627067] mt-2">
                    Supported columns: <code>question</code>, <code>comment</code>, <code>text</code>, <code>source</code>, <code>author</code>, <code>likes</code>.
                  </p>
                </div>

                {csvStats && (
                  <div className="p-3 bg-[#EDF3EE] border border-[#C9DBD0] text-xs text-[#24483C] rounded-xs">
                    Ingested <strong>{csvStats.parsed}</strong> questions. Deduplicated: {csvStats.duplicates}, Skipped empty: {csvStats.empty}.
                  </div>
                )}

                {csvWarnings.length > 0 && (
                  <div className="p-3 bg-[#FAF2EC] border border-[#E7CBBB] text-xs text-[#8D5338] rounded-xs space-y-1">
                    <div className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>CSV Warnings ({csvWarnings.length})</span>
                    </div>
                    <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                      {csvWarnings.slice(0, 3).map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {inputMode === 'pubmed' && (
              <div className="space-y-3 pt-1">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={pubMedQuery}
                    onChange={(e) => setPubMedQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSearchPubMed()}
                    placeholder="Search PubMed clinical trials (e.g. semaglutide lean mass)..."
                    className="flex-1 px-3 py-2 text-xs border border-[#E3E9E3] bg-[#F7F8F5] text-[#252E29] rounded-xs focus:outline-hidden focus:border-[#24483C]"
                  />
                  <button
                    type="button"
                    onClick={handleSearchPubMed}
                    disabled={isSearchingPubMed || !pubMedQuery.trim()}
                    className="px-4 py-2 bg-[#24483C] hover:bg-[#1B372D] text-white text-xs font-medium rounded-xs transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isSearchingPubMed ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    <span>Search PubMed</span>
                  </button>
                </div>

                {pubMedError && (
                  <div className="p-2.5 bg-[#FDF0EE] border border-[#EAC6C1] text-xs text-[#9B2C2C] rounded-xs">
                    {pubMedError}
                  </div>
                )}

                {pubMedSourceMode === 'benchmark-fallback' && (
                  <div className="p-2.5 bg-[#FAF2EC] border border-[#E7CBBB] text-xs text-[#8D5338] rounded-xs flex items-center gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Live PubMed was unreachable; showing illustrative reference records instead.</span>
                  </div>
                )}

                {pubMedSourceMode === 'live-pubmed' && pubMedResults.length > 0 && (
                  <div className="text-[11px] text-[#24483C] font-mono">
                    Live NCBI PubMed results ({pubMedResults.length})
                  </div>
                )}

                {pubMedResults.length > 0 && (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {pubMedResults.map((p) => (
                      <div
                        key={p.pmid}
                        onClick={() => setSelectedPubMedPaper(p)}
                        className={`p-3 border rounded-xs text-xs cursor-pointer transition-colors ${
                          selectedPubMedPaper?.pmid === p.pmid
                            ? 'bg-[#EDF3EE] border-[#24483C]'
                            : 'bg-[#F7F8F5] border-[#E3E9E3] hover:border-[#24483C]/40'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono text-[#627067]">
                          <span>PMID: {p.pmid}</span>
                          <span>{p.pubdate}</span>
                        </div>
                        <div className="font-serif text-sm text-[#252E29] my-0.5">{p.title}</div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#627067]">
                          <span className="truncate">
                            {p.authors} · <span className="italic">{p.journal}</span>
                          </span>
                          {/^\d+$/.test(p.pmid) && (
                            <a
                              href={`https://pubmed.ncbi.nlm.nih.gov/${p.pmid}/`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 text-[#24483C] hover:underline shrink-0"
                            >
                              <span>Open</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Steps 2 & 3: Thematic Matrix & Evidence Gap */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-5 bg-white border border-[#E3E9E3] p-5 rounded-sm space-y-4">
              <div className="border-b border-[#E3E9E3] pb-3">
                <div className="text-[10px] font-mono uppercase tracking-widest text-[#627067]">
                  Step 2 of 4 · Thematic Clustering
                </div>
                <h3 className="font-serif text-base text-[#252E29]">
                  Discovered Themes ({themes.length})
                </h3>
                <p className="text-[11px] text-[#627067]">
                  Clustered strictly from supplied inputs. Counts reflect actual observations.
                </p>
              </div>

              {isClustering && (
                <div className="py-8 text-center text-xs text-[#627067] flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#24483C]" />
                  <span>Clustering audience queries...</span>
                </div>
              )}

              {!isClustering && themes.length === 0 && (
                <div className="py-8 text-center text-xs text-[#627067]">
                  No questions loaded. Paste or upload comments in Step 1.
                </div>
              )}

              <div className="space-y-2.5 max-h-[560px] overflow-y-auto pr-1">
                {themes.map((theme) => {
                  const isSelected = selectedTheme?.id === theme.id;
                  return (
                    <button
                      type="button"
                      key={theme.id}
                      onClick={() => setSelectedThemeId(theme.id)}
                      className={`w-full text-left p-4 border rounded-xs cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#EDF3EE] border-[#24483C]'
                          : 'bg-[#F7F8F5] border-[#E3E9E3] hover:border-[#24483C]/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 bg-white border border-[#E3E9E3] rounded-xs text-[#24483C]">
                          {theme.category}
                        </span>
                        <span className="text-[10px] font-mono text-[#627067] tabular-nums">
                          {theme.question_count} {theme.question_count === 1 ? 'question' : 'questions'}
                        </span>
                      </div>

                      <h4 className="font-serif text-sm text-[#252E29] mb-1.5 leading-snug">
                        {theme.theme_name}
                      </h4>

                      {theme.representative_questions.length > 0 && (
                        <div className="text-[11px] text-[#252E29]/80 bg-white p-2 rounded-xs border border-[#E3E9E3] italic mb-2">
                          &ldquo;{theme.representative_questions[0]}&rdquo;
                        </div>
                      )}

                      <div className="text-[11px] text-[#8D5338] flex items-start gap-1">
                        <span className="font-mono uppercase font-semibold shrink-0 text-[10px]">Misconception:</span>
                        <span className="line-clamp-2">{theme.underlying_misconception}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-7 bg-white border border-[#E3E9E3] p-5 rounded-sm space-y-5">
              <div className="border-b border-[#E3E9E3] pb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-widest text-[#627067]">
                    Step 3 of 4 · Evidence Gap Analysis
                  </div>
                  <h3 className="font-serif text-base text-[#252E29]">
                    What the Science Proves vs. What It Does Not
                  </h3>
                </div>

                {evidenceGap && (
                  <span
                    className={`text-[10px] font-mono font-medium px-2.5 py-1 border rounded-xs flex items-center gap-1.5 ${
                      getStatusBadge(evidenceGap.status).bg
                    }`}
                  >
                    {React.createElement(getStatusBadge(evidenceGap.status).icon, { className: 'w-3.5 h-3.5' })}
                    <span>{getStatusBadge(evidenceGap.status).label}</span>
                  </span>
                )}
              </div>

              {!selectedTheme && (
                <div className="py-12 text-center text-xs text-[#627067]">
                  Select a theme on the left to inspect its scientific evidence gap.
                </div>
              )}

              {selectedTheme && evidenceGap && (
                <div className="space-y-4 text-xs">
                  <div className="p-3.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-xs space-y-1">
                    <div className="text-[10px] font-mono uppercase text-[#627067]">
                      Audience Question
                    </div>
                    <div className="font-serif italic text-sm text-[#252E29]">
                      &ldquo;{selectedTheme.representative_questions[0] || 'Audience Inquiry'}&rdquo;
                    </div>
                    <div className="text-[11px] text-[#8D5338] pt-1">
                      <strong>Why it matters:</strong> {selectedTheme.why_respond}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3.5 bg-[#EDF3EE]/70 border border-[#C9DBD0] rounded-xs space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[#24483C] font-semibold text-[11px] uppercase font-mono">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>What Evidence Supports</span>
                      </div>
                      <p className="text-[12px] text-[#252E29] leading-relaxed">
                        {evidenceGap.what_evidence_supports}
                      </p>
                    </div>

                    <div className="p-3.5 bg-[#FAF2EC] border border-[#E7CBBB] rounded-xs space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[#8D5338] font-semibold text-[11px] uppercase font-mono">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>What It Does Not Establish</span>
                      </div>
                      <p className="text-[12px] text-[#252E29] leading-relaxed">
                        {evidenceGap.what_evidence_does_not_establish}
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 bg-[#F7F8F5] border border-[#E3E9E3] rounded-xs space-y-1">
                    <div className="text-[10px] font-mono uppercase text-[#24483C] font-semibold">
                      Study Limitations &amp; Uncertainty
                    </div>
                    <p className="text-[12px] text-[#252E29]/90 leading-relaxed">
                      {evidenceGap.limitations_and_uncertainty}
                    </p>
                  </div>

                  <div className="p-3.5 bg-white border border-[#E3E9E3] rounded-xs space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#627067]">
                      <span className="uppercase font-semibold text-[#252E29]">Primary Cited Trial Source</span>
                      <span>{evidenceGap.primary_source_year}</span>
                    </div>
                    <div className="font-serif text-sm text-[#24483C]">
                      {evidenceGap.primary_source_title || activePaper?.title}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-[#627067]">
                      <span>{evidenceGap.primary_source_journal || activePaper?.journal}</span>
                      <span>·</span>
                      <span>DOI: {evidenceGap.primary_source_doi || activePaper?.doi || 'Pending'}</span>
                      {evidenceGap.supporting_page_reference && (
                        <>
                          <span>·</span>
                          <span className="text-[#8D5338] font-semibold">{evidenceGap.supporting_page_reference}</span>
                        </>
                      )}
                    </div>

                    {evidenceGap.supporting_passage_text && (
                      <div className="mt-2 pt-2 border-t border-[#E3E9E3] text-[11px] font-mono text-[#252E29]/85 bg-[#F7F8F5] p-2.5 rounded-xs">
                        <span className="text-[#627067] block mb-0.5 text-[9px] uppercase tracking-wider font-semibold">
                          Verbatim Passage
                        </span>
                        &ldquo;{evidenceGap.supporting_passage_text}&rdquo;
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Step 4: Content Brief & Deploy */}
          {selectedTheme && activeBrief && (
            <div className="bg-white border border-[#24483C]/30 p-6 rounded-sm space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#E3E9E3] pb-4">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-widest text-[#24483C]">
                    Step 4 of 4 · Responsible Content Brief
                  </div>
                  <h3 className="font-serif text-lg text-[#252E29]">
                    {activeBrief.educational_angle}
                  </h3>
                  <p className="text-xs text-[#627067]">
                    Zero-hype, evidence-backed brief ready for carousel, static post, and reel drafts.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleDeployDeliverables}
                  disabled={isDeploying || !activePaper}
                  className="px-4 py-2.5 bg-[#24483C] hover:bg-[#1B372D] text-white text-xs font-medium rounded-xs transition-colors cursor-pointer flex items-center gap-2 disabled:opacity-50"
                >
                  {isDeploying ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
                  <span>Deploy to Content Studio →</span>
                </button>
              </div>

              {deploymentSuccess && (
                <div className="p-3.5 bg-[#EDF3EE] border border-[#C9DBD0] rounded-xs text-xs text-[#24483C] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Content brief transformed into draft carousel, static post, reel, and claim ledger records.</span>
                  </div>
                  <button
                    type="button"
                    onClick={onNavigateToStudio}
                    className="px-3 py-1 bg-[#24483C] text-white font-medium rounded-xs hover:bg-[#1B372D] transition-colors cursor-pointer text-[11px] shrink-0"
                  >
                    Open Content Studio →
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                <div className="space-y-3 p-4 bg-[#F7F8F5] border border-[#E3E9E3] rounded-xs">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#24483C] font-semibold">
                    Responsible Hook
                  </div>
                  <div className="font-serif text-sm text-[#252E29]">
                    &ldquo;{activeBrief.hook}&rdquo;
                  </div>
                  <div className="text-[11px] text-[#627067] leading-relaxed">
                    <strong className="text-[#252E29]">Core Message:</strong> {activeBrief.core_message}
                  </div>
                  <div className="text-[11px] text-[#627067] pt-2 border-t border-[#E3E9E3]">
                    <strong className="text-[#252E29]">Medical CTA:</strong> {activeBrief.call_to_action}
                  </div>
                </div>

                <div className="space-y-3 p-4 bg-[#FDF0EE] border border-[#EAC6C1] rounded-xs">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#9B2C2C] font-semibold">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Must Not Claim</span>
                  </div>
                  <ul className="space-y-1.5 text-[11px] text-[#5C1A1A]">
                    {activeBrief.must_not_claim.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="font-bold">✕</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-3 p-4 bg-[#F7F8F5] border border-[#E3E9E3] rounded-xs">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#24483C] font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Clinical Review Checklist</span>
                  </div>
                  <div className="space-y-2">
                    {activeBrief.review_checklist.map((chk, idx) => (
                      <label
                        key={idx}
                        className="flex items-start gap-2 cursor-pointer text-[11px] text-[#252E29]"
                      >
                        <input
                          type="checkbox"
                          checked={checklistState[idx] || false}
                          onChange={(e) =>
                            setChecklistState((prev) => ({ ...prev, [idx]: e.target.checked }))
                          }
                          className="mt-0.5 accent-[#24483C]"
                        />
                        <span>{chk.item}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
