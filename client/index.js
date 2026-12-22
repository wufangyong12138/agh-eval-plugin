import { homeNavigation } from '@agnes/web-client';
import { Button } from './components/shared/Button.jsx';
import { preventLabelActivation } from './components/shared/Input.jsx';
import { RunHistoryButton, useRunHistory } from './components/reports/RunHistory.jsx';
import {ChatTools} from './components/chat/ChatTools.jsx'
import { ActiveRunsPanel, useRunColors } from './components/reports/ActiveRunsPanel.jsx';
import { isActiveRun, useRunProgress } from './hooks/useRunProgress.js';
import React from 'react';
import { evaluateReleaseGates, wilson95CI } from './lib/stats.js';
import {
  buildCsvReport,
  buildMarkdownReport,
  buildSftJsonlFromCases,
  copyText,
  downloadFile,
} from './lib/exports.js';
import { I18nContext, lookupLabel, resolveLocale, translate, useEvalLocale, useI18n } from './lib/i18n.js';
import { openChatWithPrompt } from './lib/chatBridge.js';
import { EvalErrorBoundary } from './components/shared/EvalErrorBoundary.js';
import { QuickStartBar } from './components/shared/QuickStartBar.jsx';
import { ReportSkeleton } from './components/shared/Skeleton.jsx';
import { ReportsView } from './views/ReportsView.jsx';
import { LaunchView } from './views/LaunchView.jsx';
import { BenchmarksView } from './views/BenchmarksView.jsx';
import { TargetsView } from './views/TargetsView.jsx';
import { SandboxView } from './views/SandboxView.jsx';

import {Icon} from './components/icons/Icon.js'
const h = React.createElement;
const glyph=(name,size=16)=>h(Icon,{name,size})

const BOOTSTRAP_CACHE_KEY = 'agh_eval_workbench_bootstrap_v1';
const QUICKSTART_DISMISSED_KEY = 'agh_eval_quickstart_dismissed_v1';

// Read AGH-sanctioned `?page=eval&tab=runs&view=<runId>/<caseId>` (with legacy `?runId=&caseId=` fallback).
function readEvalRouteParams() {
  try {
    const search = window.location.search || '';
    const sp = new URLSearchParams(search);
    const rawViewMatch = /[?&]view=([^&#]*)/.exec(search);
    if (rawViewMatch?.[1]) {
      const levels = rawViewMatch[1]
        .split('/')
        .filter(Boolean)
        .map((seg) => {
          try {
            return decodeURIComponent(seg.replace(/\+/g, ' '));
          } catch {
            return seg;
          }
        });
      if (levels.length > 0) {
        return { runId: levels[0] || '', caseId: levels[1] || '' };
      }
    }
    return { runId: sp.get('runId') || '', caseId: sp.get('caseId') || '' };
  } catch {
    return { runId: '', caseId: '' };
  }
}

function buildEvalDeepLink(origin, runId, caseId) {
  const base = `${origin}/?page=eval&pagePackage=%40wufangyong12138%2Feval-workbench&tab=runs`;
  if (!runId) return base;
  const view = caseId ? `${encodeURIComponent(runId)}/${encodeURIComponent(caseId)}` : encodeURIComponent(runId);
  return `${base}&view=${view}`;
}

// Live summaries can contain partial scores. Keep them out of saved results.
function runSummaries(list) {
  return list.map(run => !['completed', 'completed_with_failures', 'degraded'].includes(run.status)
    ? { ...run, overallScore: null, baselineOverallScore: null, pairedDelta: null }
    : run);
}

// A long run can move past the server's history window while new jobs arrive.
function mergeHistory(previous, recent) {
  const ids = new Set(recent.map(run => run.runId));
  return [...recent, ...previous.filter(run => isActiveRun(run) && !ids.has(run.runId))];
}

function EvalWorkbenchPage({ clientCtx, extensionContext, hostTheme }) {
  const { locale, setLocale, t } = useI18n();
  const initialSelection =
    extensionContext?.selection && typeof extensionContext.selection === 'object'
      ? extensionContext.selection
      : null;
  const [activeTab, setActiveTab] = React.useState(() => {
    const selTab = initialSelection?.tab;
    if (selTab && ['lifecycle', 'runs', 'launch', 'benchmarks', 'targets'].includes(selTab)) return selTab;
    try {
      const sp = new URLSearchParams(window.location.search);
      const tab = sp.get('tab');
      if (tab && ['lifecycle', 'runs', 'launch', 'benchmarks', 'targets'].includes(tab)) return tab;
    } catch {}
    return 'runs';
  });
  const root=React.useRef(null)
  const historyPanel = useRunHistory(root, activeTab === 'runs');
  const zh=locale==='zh-CN'

  const isSample=typeof document!=='undefined' && document.documentElement.hasAttribute('data-eval-preview')
  const [reportMode, setReportMode] = React.useState(()=>{
    const requested=new URLSearchParams(window.location.search).get('report')
    return requested==='models'||(!requested&&isSample&&document.documentElement.dataset.evalPreview==='models')?'models':'run'
  })
  const showLeaderboard=reportMode==='board'
  const setShowLeaderboard=flag=>setReportMode(flag?'board':'run')
  const [chartOptions,setChartOptions]=React.useState({})
  const scoresCache=React.useRef(new Map())
  const querySavedReport=React.useCallback(runId=>clientCtx.profile.services.query('eval.run.report',{runId}),[clientCtx])
  const [boardIncludeSmoke, setBoardIncludeSmoke] = React.useState(false);
  const [showAgentPrompts, setShowAgentPrompts] = React.useState(false);
  const [showShortcuts, setShowShortcuts] = React.useState(false);
  const [quickStartDismissed, setQuickStartDismissed] = React.useState(() => {
    try {
      return localStorage.getItem(QUICKSTART_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const dismissQuickStart = React.useCallback(() => {
    setQuickStartDismissed(true);
    try {
      localStorage.setItem(QUICKSTART_DISMISSED_KEY, '1');
    } catch {}
  }, []);

  const cachedBoot = React.useMemo(() => {
    try {
      const raw = window.sessionStorage?.getItem(BOOTSTRAP_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      const requested = readEvalRouteParams().runId;
      return requested && requested !== parsed.selectedRunId ? null : parsed;
    } catch {
      return null;
    }
  }, []);

  const [workerStatus, setWorkerStatus] = React.useState(() => cachedBoot?.workerStatus ?? null);
  const [benchmarks, setBenchmarks] = React.useState(() => (Array.isArray(cachedBoot?.benchmarks) ? cachedBoot.benchmarks : []));
  const [targets, setTargets] = React.useState(() => (Array.isArray(cachedBoot?.targets) ? cachedBoot.targets : []));
  const [runners, setRunners] = React.useState(() => (Array.isArray(cachedBoot?.runners) ? cachedBoot.runners : []));
  const [runs, setRuns] = React.useState(() => (Array.isArray(cachedBoot?.runs) ? runSummaries(cachedBoot.runs) : []));
  const [catalog, setCatalog] = React.useState(() => (Array.isArray(cachedBoot?.catalog) ? cachedBoot.catalog : []));
  const [historyBenchmarkFilter, setHistoryBenchmarkFilter] = React.useState('all');
  const [historySearch, setHistorySearch] = React.useState('');
  const [selectedRunId, setSelectedRunId] = React.useState(() => cachedBoot?.selectedRunId || '');
  const selectedRunIdRef = React.useRef(selectedRunId);
  selectedRunIdRef.current = selectedRunId;
  const [pendingOp, setPendingOp] = React.useState(null);

  const [report, setReport] = React.useState(() => cachedBoot?.report ?? null);
  const [memoryCard, setMemoryCard] = React.useState(() => cachedBoot?.memoryCard ?? null);
  const [casesPage, setCasesPage] = React.useState(() => cachedBoot?.casesPage ?? null);
  const [loadingMoreCases, setLoadingMoreCases] = React.useState(false);
  const [onlyExtractorSuspects, setOnlyExtractorSuspects] = React.useState(false);
  const [selectedCase, setSelectedCase] = React.useState(null);
  const [selectedTrace, setSelectedTrace] = React.useState(null);
  const [expandedRuns, setExpandedRuns] = React.useState(true);
  const [expandedAside, setExpandedAside] = React.useState(false);
  const [compactRuns, setCompactRuns] = React.useState(false);
  const [reportError, setReportError] = React.useState('');
  const activeRuns = React.useMemo(() => runs.filter(isActiveRun), [runs]);
  const colors = useRunColors(activeRuns);
  const watching = activeRuns.some(run => run.runId === selectedRunId);
  const historyRevision = React.useRef(0);
  const [filter, setFilter] = React.useState('all');
  const [tagFilter, setTagFilter] = React.useState('');
  const [sortBy, setSortBy] = React.useState('default');
  const [diffMode, setDiffMode] = React.useState('side');
  const [searchQuery, setSearchQuery] = React.useState('');

  const [statusMsg, setStatusMsg] = React.useState('');
  const [statusTone, setStatusTone] = React.useState('info');
  const [errorMsg, setErrorMsg] = React.useState('');
  const [initializing, setInitializing] = React.useState(!cachedBoot);
  const [loadingReport, setLoadingReport] = React.useState(false);
  const [loadingCases, setLoadingCases] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  // Launch form state
  const [launchMode, setLaunchMode] = React.useState('single');
  const [launchRunnerId, setLaunchRunnerId] = React.useState('local');
  const [matrixBenchmarkIds, setMatrixBenchmarkIds] = React.useState([]);
  const [matrixTargetIds, setMatrixTargetIds] = React.useState([]);
  const pendingMatrixQueueRef = React.useRef([]);
  const pendingDeepLinkCaseIdRef = React.useRef(readEvalRouteParams().caseId);
  const [benchmarkVersionId, setBenchmarkVersionId] = React.useState('');
  const [candidateTargetId, setCandidateTargetId] = React.useState('');
  const [baselineTargetId, setBaselineTargetId] = React.useState('');
  const [temperature, setTemperature] = React.useState('0');
  const [maxTokens, setMaxTokens] = React.useState('2048');
  const [timeoutMs, setTimeoutMs] = React.useState('120000');
  const [concurrency, setConcurrency] = React.useState('2');
  const [smokeLimit, setSmokeLimit] = React.useState('6');
  const [trialsPerCase, setTrialsPerCase] = React.useState('1');
  const [smokeSeed, setSmokeSeed] = React.useState('');
  const [disableThinking, setDisableThinking] = React.useState(false);
  const [launchSystemPrompt, setLaunchSystemPrompt] = React.useState('');
  const [launchJudgeTargetId, setLaunchJudgeTargetId] = React.useState('');

  // Benchmark import & preview state
  const [importKind, setImportKind] = React.useState('url');
  const [importRef, setImportRef] = React.useState(
    'https://github.com/openai/evals/blob/main/evals/registry/data/test_fuzzy_match/samples.jsonl',
  );
  const [importGitRef, setImportGitRef] = React.useState('');
  const [importSubDir, setImportSubDir] = React.useState('');
  const [importName, setImportName] = React.useState('');
  const [importMaxCases, setImportMaxCases] = React.useState('50');
  const [previewVersionId, setPreviewVersionId] = React.useState('');
  const [previewCases, setPreviewCases] = React.useState(null);
  const [previewSearch, setPreviewSearch] = React.useState('');
  const [previewTag, setPreviewTag] = React.useState('');

  // Custom inline benchmark upload state (.jsonl / .json / .csv)
  const [uploadName, setUploadName] = React.useState('');
  const [uploadFormat, setUploadFormat] = React.useState('auto');
  const [uploadGrader, setUploadGrader] = React.useState('contains');
  const [uploadExtractor, setUploadExtractor] = React.useState('trim_full_text');
  const [uploadContent, setUploadContent] = React.useState('');
  const [uploadFileName, setUploadFileName] = React.useState('');
  const [uploadColumnMap, setUploadColumnMap] = React.useState({});
  const [uploading, setUploading] = React.useState(false);
  const [deletingBenchmarkId, setDeletingBenchmarkId] = React.useState('');

  // Target & SSH Compute Runner registration state
  const [targetsSubTab, setTargetsSubTab] = React.useState('models');
  const [targetUrlInput, setTargetUrlInput] = React.useState('https://api.openai.com/v1');
  const [targetApiKeyInput, setTargetApiKeyInput] = React.useState('');
  const [targetModelInput, setTargetModelInput] = React.useState('');
  const [targetIdInput, setTargetIdInput] = React.useState('');
  const [targetDisplayInput, setTargetDisplayInput] = React.useState('');
  const [targetProtocolInput, setTargetProtocolInput] = React.useState('');
  const [targetCredRefInput, setTargetCredRefInput] = React.useState('');
  const [targetProbeRunnerId, setTargetProbeRunnerId] = React.useState('');
  const [discoveredModels, setDiscoveredModels] = React.useState([]);
  const [discoveringModels, setDiscoveringModels] = React.useState(false);
  const [probeResults, setProbeResults] = React.useState({});
  const [probingTargetId, setProbingTargetId] = React.useState('');
  const [sshHosts, setSshHosts] = React.useState([]);
  const [scanningSshHosts, setScanningSshHosts] = React.useState(false);
  const [runnerProbeResults, setRunnerProbeResults] = React.useState({});
  const [probingRunnerId, setProbingRunnerId] = React.useState('');
  const [envStatuses, setEnvStatuses] = React.useState({});
  const [envBusyId, setEnvBusyId] = React.useState('');

  // Review state
  const [reviewDecision, setReviewDecision] = React.useState('approved');
  const [reviewerName, setReviewerName] = React.useState('agh-operator');
  const [reviewComment, setReviewComment] = React.useState('');

  // Configurable Release Gate policy state
  const [gatePolicy, setGatePolicy] = React.useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('agh_eval_gate_policy_v2') || 'null');
      if (saved && typeof saved.minAccuracyPct === 'number') return saved;
    } catch {}
    return { minAccuracyPct: 80, maxTruncationPct: 2, maxRegressions: 0, abRelativeGate: true };
  });

  // Grader & Fenced LLM-as-a-Judge Sandbox state
  const [pgType, setPgType] = React.useState('tool_call_match');
  const [pgPrompt, setPgPrompt] = React.useState(() => translate(locale, 'sandbox.defaultPrompt'));
  const [pgResponse, setPgResponse] = React.useState(
    '{"name":"get_weather","arguments":{"city":"Beijing","unit":"celsius"}}',
  );
  const [pgExpected, setPgExpected] = React.useState('{"name":"get_weather","arguments":{"city":"Beijing"}}');
  const [pgRubric, setPgRubric] = React.useState(() => translate(locale, 'sandbox.defaultRubric'));
  const [pgMinScore, setPgMinScore] = React.useState('0.7');
  const [pgJudgeTargetId, setPgJudgeTargetId] = React.useState('');
  const [pgCodeLang, setPgCodeLang] = React.useState('javascript');
  const [pgResult, setPgResult] = React.useState(null);
  const [pgBusy, setPgBusy] = React.useState(false);

  // Apply benchmark-declared generationConfig once when switching benchmarks (not on background refreshAll)
  const appliedBmGenRef = React.useRef('');
  React.useEffect(() => {
    if (!benchmarkVersionId) {
      appliedBmGenRef.current = '';
      return;
    }
    if (appliedBmGenRef.current === benchmarkVersionId) return;
    const bm = benchmarks.find((b) => b.versionId === benchmarkVersionId);
    if (!bm) return;
    appliedBmGenRef.current = benchmarkVersionId;
    const gen = bm.manifest?.generationConfig;
    if (!gen) return;
    if (typeof gen.maxTokens === 'number') setMaxTokens(String(gen.maxTokens));
    if (typeof gen.temperature === 'number') setTemperature(String(gen.temperature));
    if (typeof gen.timeoutMs === 'number') setTimeoutMs(String(gen.timeoutMs));
  }, [benchmarkVersionId, benchmarks]);

  // Recommend safe concurrency=1 once when selecting a single-GPU managed cloud deployment
  const appliedCandidateRef = React.useRef('');
  React.useEffect(() => {
    if (!candidateTargetId) {
      appliedCandidateRef.current = '';
      return;
    }
    if (appliedCandidateRef.current === candidateTargetId) return;
    const targetObj = targets.find((x) => x.targetId === candidateTargetId);
    if (!targetObj) return;
    appliedCandidateRef.current = candidateTargetId;
    const isManaged =
      targetObj.targetId.startsWith('agh-') || (targetObj.endpoint?.baseUrl ?? '').includes('/deployments/');
    if (isManaged) setConcurrency('1');
  }, [candidateTargetId, targets]);

  // Keep untouched default sandbox prompt/rubric in sync when switching language
  React.useEffect(() => {
    setPgPrompt((prev) =>
      prev === translate('zh-CN', 'sandbox.defaultPrompt') || prev === translate('en', 'sandbox.defaultPrompt')
        ? translate(locale, 'sandbox.defaultPrompt')
        : prev,
    );
    setPgRubric((prev) =>
      prev === translate('zh-CN', 'sandbox.defaultRubric') || prev === translate('en', 'sandbox.defaultRubric')
        ? translate(locale, 'sandbox.defaultRubric')
        : prev,
    );
  }, [locale]);

  const toastTimerRef = React.useRef(null);
  const keepToastNextTabRef = React.useRef(false);
  const notify = React.useCallback((msg, tone = 'info') => {
    setStatusMsg(msg);
    setStatusTone(tone);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const ttlMs = tone === 'ok' || tone === 'info' ? 3600 : 7000;
    toastTimerRef.current = setTimeout(() => setStatusMsg(''), ttlMs);
  }, []);

  React.useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  React.useEffect(() => {
    if (keepToastNextTabRef.current) {
      keepToastNextTabRef.current = false;
    } else {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setStatusMsg('');
      setErrorMsg('');
    }
    try {
      const url = new URL(window.location.href);
      // Only synchronize tab/view query params while on our own eval page so we never pollute host routes.
      if (url.searchParams.get('page') !== 'eval') return;
      const prevTab = url.searchParams.get('tab');
      url.searchParams.set('tab', activeTab);
      let nextHref = url.toString();
      if (activeTab === 'runs') {
        const rawView = /[?&]view=([^&#]*)/.exec(window.location.search || '')?.[1];
        if (rawView && url.searchParams.has('view')) {
          nextHref = nextHref.replace(/([?&]view=)[^&#]*/, `$1${rawView}`);
        }
      } else if (prevTab === 'runs') {
        url.searchParams.delete('view');
        nextHref = url.toString();
      }
      window.history.replaceState(window.history.state, '', nextHref);
    } catch {}
  }, [activeTab]);

  const syncRunUrl = React.useCallback((runId, caseId) => {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('page') !== 'eval') return;
      url.searchParams.delete('runId');
      url.searchParams.delete('caseId');
      if (runId) {
        const viewRaw = caseId
          ? `${encodeURIComponent(runId)}/${encodeURIComponent(caseId)}`
          : encodeURIComponent(runId);
        url.searchParams.set('view', '__EVAL_VIEW__');
        const nextHref = url.toString().replace('__EVAL_VIEW__', viewRaw);
        window.history.replaceState(window.history.state, '', nextHref);
      } else {
        url.searchParams.delete('view');
        window.history.replaceState(window.history.state, '', url.toString());
      }
    } catch {}
  }, []);

  const loadSeqRef = React.useRef(0);
  const traceRequest = React.useRef(0);

  const handleInspectCase = React.useCallback(
    async (item, explicitRunId) => {
      if (!item) return;
      const request = ++traceRequest.current;
      setSelectedCase(item);
      setSelectedTrace(item.traceRefId ? undefined : null);
      const rid = explicitRunId || selectedRunIdRef.current || '';
      if (rid) syncRunUrl(rid, item.caseId);
      if (item.traceRefId) {
        const trc = await clientCtx.profile.services
          .query('eval.trace.lookup', { traceRefId: item.traceRefId })
          .catch(() => null);
        if (request === traceRequest.current) setSelectedTrace(trc);
      }
    },
    [clientCtx, syncRunUrl],
  );

  const handleCloseCase = React.useCallback(() => {
    setSelectedCase(null);
    setSelectedTrace(null);
    const rid = selectedRunIdRef.current || '';
    syncRunUrl(rid, '');
  }, [syncRunUrl]);

  const openDeepLinkedCaseIfNeeded = React.useCallback(
    async (runId, loadedItems) => {
      const targetCaseId = pendingDeepLinkCaseIdRef.current;
      if (!targetCaseId || !runId) return;
      pendingDeepLinkCaseIdRef.current = '';
      const fromPage = (loadedItems ?? []).find((it) => it.caseId === targetCaseId);
      if (fromPage) {
        void handleInspectCase(fromPage, runId);
        return;
      }
      try {
        const exact = await clientCtx.profile.services.query('eval.run.cases', {
          runId,
          filter: 'all',
          caseIds: [targetCaseId],
          limit: 1,
        });
        const match = exact?.items?.[0];
        if (match) {
          void handleInspectCase(match, runId);
        } else {
          syncRunUrl(runId, '');
          notify(t('drawer.deepLinkMissing', { caseId: targetCaseId, runId }), 'warn');
        }
      } catch {
        syncRunUrl(runId, '');
      }
    },
    [clientCtx, handleInspectCase, syncRunUrl, notify, t],
  );

  const queryCasesSafe = React.useCallback(
    async ({ runId, filter: caseFilter, tag, offset }) => {
      const limits = [15, 8, 4, 2, 1];
      let lastErr = null;
      for (const lim of limits) {
        try {
          const params = { runId, filter: caseFilter, limit: lim };
          if (typeof tag === 'string' && tag.trim()) params.tag = tag.trim();
          if (typeof offset === 'number' && offset > 0) params.offset = offset;
          return await clientCtx.profile.services.query('eval.run.cases', params);
        } catch (err) {
          lastErr = err;
          if (lim === 1) throw err;
        }
      }
      throw lastErr;
    },
    [clientCtx],
  );

  const loadRunDetails = React.useCallback(
    async (runId, caseFilter = 'all', caseTag = '') => {
      if (!runId) return;
      const reqSeq = ++loadSeqRef.current;
      setReportError('');
      setLoadingMoreCases(false);
      setLoadingReport(true);
      syncRunUrl(runId, pendingDeepLinkCaseIdRef.current || '');
      try {
        setErrorMsg('');
        const [repRes, casesRes] = await Promise.allSettled([
          clientCtx.profile.services.query('eval.run.report', { runId }),
          queryCasesSafe({ runId, filter: caseFilter, tag: caseTag }),
        ]);
        if (reqSeq !== loadSeqRef.current) return;
        if (repRes.status !== 'fulfilled') throw repRes.reason;
        const rep = repRes.value;
        setReport(rep);
        setOnlyExtractorSuspects(false);
        setSelectedCase(null);
        setSelectedTrace(null);
        setTagFilter(caseTag);
        let loadedItems = [];
        if (casesRes.status === 'fulfilled') {
          setCasesPage(casesRes.value);
          loadedItems = casesRes.value?.items ?? [];
        } else {
          setCasesPage({ totalMatching: 0, hasMore: false, items: [] });
          const cErr = casesRes.reason;
          setErrorMsg(t('cases.loadFailed', { msg: cErr instanceof Error ? cErr.message : String(cErr) }));
        }
        if (rep?.benchmarkId) {
          const mem = await clientCtx.profile.services
            .query('eval.memory.get', { benchmarkId: rep.benchmarkId })
            .catch(() => null);
          if (reqSeq !== loadSeqRef.current) return;
          setMemoryCard(mem);
        }
        if (pendingDeepLinkCaseIdRef.current) {
          void openDeepLinkedCaseIfNeeded(runId, loadedItems);
        }
      } catch (err) {
        if (reqSeq !== loadSeqRef.current) return;
        setReportError(runId);
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        if (reqSeq === loadSeqRef.current) setLoadingReport(false);
      }
    },
    [clientCtx, syncRunUrl, queryCasesSafe, openDeepLinkedCaseIfNeeded, t],
  );

  const handleFilterCases = React.useCallback(
    async (runId, caseFilter = 'all', caseTag = '') => {
      if (!runId) return;
      const reqSeq = ++loadSeqRef.current;
      setLoadingMoreCases(false);
      setLoadingCases(true);
      setSelectedCase(null);
      setSelectedTrace(null);
      syncRunUrl(runId, '');
      try {
        setErrorMsg('');
        const next = await queryCasesSafe({ runId, filter: caseFilter, tag: caseTag });
        if (reqSeq !== loadSeqRef.current) return;
        setCasesPage(next);
      } catch (err) {
        if (reqSeq !== loadSeqRef.current) return;
        setCasesPage({ totalMatching: 0, hasMore: false, items: [] });
        setErrorMsg(t('cases.loadFailed', { msg: err instanceof Error ? err.message : String(err) }));
      } finally {
        if (reqSeq === loadSeqRef.current) setLoadingCases(false);
      }
    },
    [queryCasesSafe, syncRunUrl, t],
  );

  const handleSelectTag = React.useCallback(
    (nextTag) => {
      setTagFilter(nextTag);
      if (report?.runId) void handleFilterCases(report.runId, filter, nextTag);
    },
    [report, filter, handleFilterCases],
  );

  const loadMoreCases = async () => {
    if (!report?.runId || !casesPage?.hasMore || typeof casesPage.nextOffset !== 'number') return;
    const selection = loadSeqRef.current;
    try {
      setLoadingMoreCases(true);
      const next = await queryCasesSafe({
        runId: report.runId,
        filter,
        tag: tagFilter,
        offset: casesPage.nextOffset,
      });
      if (selection !== loadSeqRef.current) return;
      setCasesPage((prev) =>
        prev
          ? {
              totalMatching: next.totalMatching ?? prev.totalMatching,
              hasMore: Boolean(next.hasMore),
              nextOffset: next.nextOffset,
              items: [...(prev.items ?? []), ...(next.items ?? [])],
            }
          : next,
      );
    } catch (err) {
      if (selection === loadSeqRef.current) setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      if (selection === loadSeqRef.current) setLoadingMoreCases(false);
    }
  };

  const refreshAll = React.useCallback(
    async (autoSelectLatest = false, background = false) => {
      const revision = ++historyRevision.current;
      const selection = loadSeqRef.current;
      try {
        if (!background) {
          setBusy(true);
          setErrorMsg('');
        }
        const urlRunId = readEvalRouteParams().runId;

        const bootParams = { runLimit: 30, caseLimit: 12 };
        if (urlRunId) bootParams.runId = urlRunId;
        const boot = await clientCtx.profile.services.query('eval.workbench.bootstrap', bootParams).catch(() => null);
        if (boot && Array.isArray(boot.runs)) {
          const bmArr = Array.isArray(boot.benchmarks) ? boot.benchmarks : [];
          const tgtArr = Array.isArray(boot.targets) ? boot.targets : [];
          const runnerArr = Array.isArray(boot.runners) ? boot.runners : [];
          if (revision !== historyRevision.current) return;
          const runArr = runSummaries(boot.runs);
          setWorkerStatus(boot.workerStatus ?? { state: 'ready' });
          setBenchmarks(bmArr);
          setTargets(tgtArr);
          setRunners(runnerArr);
          scoresCache.current.clear();
          setRuns(previous => mergeHistory(previous, runArr));
          if (Array.isArray(boot.catalog)) setCatalog(boot.catalog);
          if (bmArr[0]?.versionId && !benchmarkVersionId) setBenchmarkVersionId(bmArr[0].versionId);
          else if (bmArr.length === 0 && benchmarkVersionId) setBenchmarkVersionId('');
          if (tgtArr[0]?.targetId && !candidateTargetId) setCandidateTargetId(tgtArr[0].targetId);
          else if (tgtArr.length === 0 && candidateTargetId) setCandidateTargetId('');
          const live = runArr.some(run => run.runId === boot.selectedRunId && isActiveRun(run));
          const currentSelected = selectedRunIdRef.current;
          const selectedMissing = Boolean(currentSelected) && !runArr.some((r) => r.runId === currentSelected);
          if (selection === loadSeqRef.current) {
            if (runArr.length === 0) {
              setSelectedRunId('');
              syncRunUrl('');
              setReport(null);
              setCasesPage(null);
              setMemoryCard(null);
              setSelectedCase(null);
              setSelectedTrace(null);
              setReportError('');
            } else if ((autoSelectLatest || selectedMissing) && boot.selectedRunId) {
              setSelectedRunId(boot.selectedRunId);
              syncRunUrl(boot.selectedRunId, pendingDeepLinkCaseIdRef.current || '');
              setReport(live ? null : boot.report ?? null);
              setCasesPage(live ? null : boot.casesPage ?? null);
              setMemoryCard(live ? null : boot.memoryCard ?? null);
              setSelectedCase(null);
              setSelectedTrace(null);
              if (!live && !boot.report) void loadRunDetails(boot.selectedRunId);
              else if (!live && pendingDeepLinkCaseIdRef.current) {
                void openDeepLinkedCaseIfNeeded(boot.selectedRunId, boot.casesPage?.items ?? []);
              }
            }
          }
          try {
            window.sessionStorage?.setItem(
              BOOTSTRAP_CACHE_KEY,
              JSON.stringify({
                workerStatus: boot.workerStatus ?? { state: 'ready' },
                benchmarks: bmArr,
                targets: tgtArr,
                runners: runnerArr,
                runs: runArr,
                catalog: Array.isArray(boot.catalog) ? boot.catalog : [],
                selectedRunId: boot.selectedRunId || '',
                report: live ? null : boot.report ?? null,
                casesPage: live ? null : boot.casesPage ?? null,
                memoryCard: live ? null : boot.memoryCard ?? null,
              }),
            );
          } catch {}
          return;
        }

        // Legacy fallback if host does not expose eval.workbench.bootstrap yet
        const [ws, bms, tgts, runList] = await Promise.all([
          clientCtx.profile.services.query('evalworker.status', {}).catch(() => null),
          clientCtx.profile.services.query('eval.benchmark.list', { limit: 50 }).catch(() => []),
          clientCtx.profile.services.query('eval.target.list', {}).catch(() => []),
          clientCtx.profile.services.query('eval.run.list', { limit: 30 }),
        ]);
        if (revision !== historyRevision.current) return;
        const bmArr = Array.isArray(bms) ? bms : [];
        const tgtArr = Array.isArray(tgts) ? tgts : [];
        const runArr = Array.isArray(runList) ? runSummaries(runList) : [];
        setWorkerStatus(ws);
        setBenchmarks(bmArr);
        setTargets(tgtArr);
        scoresCache.current.clear();
        setRuns(previous => mergeHistory(previous, runArr));
        if (bmArr[0]?.versionId && !benchmarkVersionId) setBenchmarkVersionId(bmArr[0].versionId);
        else if (bmArr.length === 0 && benchmarkVersionId) setBenchmarkVersionId('');
        if (tgtArr[0]?.targetId && !candidateTargetId) setCandidateTargetId(tgtArr[0].targetId);
        else if (tgtArr.length === 0 && candidateTargetId) setCandidateTargetId('');

        const currentSelected = selectedRunIdRef.current;
        const selectedMissing = Boolean(currentSelected) && !runArr.some((r) => r.runId === currentSelected);
        if (selection === loadSeqRef.current) {
          if (runArr.length === 0) {
            setSelectedRunId('');
            syncRunUrl('');
            setReport(null);
            setCasesPage(null);
            setMemoryCard(null);
            setSelectedCase(null);
            setSelectedTrace(null);
            setReportError('');
          } else if (autoSelectLatest || selectedMissing) {
            const targetRunId = urlRunId && runArr.some((r) => r.runId === urlRunId) ? urlRunId : runArr[0].runId;
            setSelectedRunId(targetRunId);
            if (isActiveRun(runArr.find(run => run.runId === targetRunId))) {
              setReport(null);
              setCasesPage(null);
              syncRunUrl(targetRunId);
            } else void loadRunDetails(targetRunId, 'all');
          }
        }
        void clientCtx.profile.services
          .query('eval.benchmark.catalog', {})
          .then((catList) => {
            if (Array.isArray(catList)) setCatalog(catList);
          })
          .catch(() => {});
      } catch (err) {
        if (!background && revision === historyRevision.current)
          setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        if (!background) setBusy(false);
        setInitializing(false);
      }
    },
    [clientCtx, benchmarkVersionId, candidateTargetId, loadRunDetails, syncRunUrl],
  );

  React.useEffect(() => {
    void refreshAll(true);
  }, []);

  // Honor host navigation selection payloads (e.g. from the contextual right workbench panel).
  const selectionRef = React.useRef(null);
  React.useEffect(() => {
    const sel = extensionContext?.selection;
    if (!sel || typeof sel !== 'object' || sel === selectionRef.current) return;
    selectionRef.current = sel;
    if (typeof sel.tab === 'string' && ['lifecycle', 'runs', 'launch', 'benchmarks', 'targets'].includes(sel.tab)) {
      setActiveTab(sel.tab);
    }
    if (typeof sel.runId === 'string' && sel.runId.trim()) {
      setActiveTab('runs');
      setSelectedRunId(sel.runId.trim());
      void loadRunDetails(sel.runId.trim(), 'all');
    }
  }, [extensionContext?.selection, loadRunDetails]);

  const invokeEffectWithAr1 = async (service, input, existingOpId) => {
    setErrorMsg('');
    const operationId = existingOpId || `agh-eval-${Date.now()}`;
    // Cancelling one run must preserve an unrelated pending approval.
    const clearApproval = () => setPendingOp(op => op?.operationId === operationId ? null : op);
    const receipt = await clientCtx.profile.services.effect(service, input, { operationId });
    if (receipt?.state === 'approval-required') {
      setPendingOp({ service, operationId, input });
      notify(t('ar1.notify', { service, operationId }), 'warn');
      return null;
    }
    if (
      receipt?.state === 'failed' ||
      receipt?.state === 'denied' ||
      receipt?.state === 'rejected' ||
      receipt?.error ||
      (receipt?.code && !receipt?.output)
    ) {
      clearApproval();
      const detail =
        receipt?.error?.message ||
        receipt?.message ||
        receipt?.code ||
        t('ar1.failed', { service, state: receipt?.state ?? 'unknown' });
      const hint = service === 'eval.benchmark.import' ? t('ar1.importHint') : '';
      setErrorMsg(`${detail}${hint}`);
      setStatusMsg('');
      return null;
    }
    clearApproval();
    return receipt?.output ?? receipt;
  };

  const progress = useRunProgress(clientCtx.profile, activeRuns, (runId, status) => {
    const run = activeRuns.find(item => item.runId === runId);
    if (!run) return;
    const model = targets.find(t => t.targetId === run.candidateTargetId);
    notify([model?.displayName || run.candidateTargetId, lookupLabel(t, 'status', status)].join(' · '),
      status === 'completed' ? 'ok' : 'warn');
    setRuns(list => list.map(item => item.runId === runId ? { ...item, status } : item));
    void refreshAll(false, true);
  });

  // Only the run the user is still watching may open its finished report.
  // A manual refresh can observe a terminal state before the stream does.
  const watchedId = React.useRef('');
  React.useEffect(() => {
    if (!watching && selectedRunId && watchedId.current === selectedRunId &&
        (report?.runId !== selectedRunId || isActiveRun(report))) {
      void loadRunDetails(selectedRunId);
    }
    watchedId.current = watching ? selectedRunId : '';
  }, [selectedRunId, watching, report, loadRunDetails]);

  function selectRun(runId, live = activeRuns.some(item => item.runId === runId)) {
    ++loadSeqRef.current;
    setActiveTab('runs');
    setShowLeaderboard(false);
    setSelectedRunId(runId);
    setFilter('all');
    setSearchQuery('');
    setReportError('');
    setLoadingMoreCases(false);
    setSelectedCase(null);
    setSelectedTrace(null);
    setReport(null);
    setCasesPage(null);
    setMemoryCard(null);
    if (live || !runId) {
      setExpandedRuns(true);
      syncRunUrl(runId);
    } else void loadRunDetails(runId);
  }

  function trackLaunch(out, input, runType, selection) {
    // Insert immediately so bursts of launches don't depend on a list refresh.
    ++historyRevision.current;
    const benchmark = benchmarks.find(item => item.versionId === input.benchmarkVersionId);
    const run = {
      runId: out.runId, status: out.status || 'queued', runType,
      createdAt: out.createdAt || new Date().toISOString(),
      benchmarkId: benchmark?.benchmarkId, benchmarkVersionId: input.benchmarkVersionId,
      candidateTargetId: input.candidateTargetId, baselineTargetId: input.baselineTargetId,
      totalCases: out.totalCases ?? out.caseIds?.length ?? (runType === 'smoke'
        ? Math.min(input.caseLimit ?? 5, benchmark?.caseCount ?? Infinity) : benchmark?.caseCount),
    };
    setRuns(list => [run, ...list.filter(item => item.runId !== run.runId)]);
    if (selection === loadSeqRef.current) selectRun(run.runId, isActiveRun(run));
    if (!isActiveRun(run)) void refreshAll(false, true);
  }

  const launchRun = async (mode, retryOp) => {
    try {
      setBusy(true);
      const service = retryOp ? retryOp.service : mode === 'smoke' ? 'eval.run.smoke' : 'eval.run.start';
      const input = retryOp
        ? retryOp.input
        : {
            benchmarkVersionId,
            candidateTargetId,
            ...(baselineTargetId ? { baselineTargetId } : {}),
            ...(mode === 'smoke'
              ? {
                  caseLimit: Math.min(10, Math.max(1, Math.trunc(Number(smokeLimit) || 6))),
                  concurrency: Math.min(2, Math.max(1, Math.trunc(Number(concurrency) || 2))),
                  ...(smokeSeed.trim() && Number.isFinite(Number(smokeSeed)) ? { seed: Math.trunc(Number(smokeSeed)) } : {}),
                }
              : {
                  concurrency: Math.min(64, Math.max(1, Math.trunc(Number(concurrency) || 4))),
                }),
            ...(Number(trialsPerCase) > 1 ? { trialsPerCase: Math.min(5, Math.max(1, Math.trunc(Number(trialsPerCase)))) } : {}),
            ...(launchRunnerId && launchRunnerId !== 'local' ? { runnerId: launchRunnerId } : {}),
            inferenceParams: (() => {
              const rawSys = launchSystemPrompt.trim();
              const effectiveSys = disableThinking
                ? rawSys
                  ? rawSys.includes('/no_think')
                    ? rawSys
                    : `${rawSys}\n/no_think`
                  : '/no_think'
                : rawSys;
              const rawTemp = Number(temperature);
              const rawMax = Number(maxTokens);
              const rawTimeout = Number(timeoutMs);
              return {
                temperature: Number.isFinite(rawTemp) ? Math.min(2, Math.max(0, rawTemp)) : 0,
                maxTokens: Number.isFinite(rawMax) && rawMax >= 1 ? Math.min(131072, Math.trunc(rawMax)) : 2048,
                timeoutMs: Number.isFinite(rawTimeout) && rawTimeout >= 1000 ? Math.min(600000, Math.trunc(rawTimeout)) : 120000,
                ...(effectiveSys ? { systemPrompt: effectiveSys } : {}),
                ...(launchJudgeTargetId.trim() ? { judgeTargetId: launchJudgeTargetId.trim() } : {}),
              };
            })(),
          };
      notify(mode === 'smoke' ? t('launch.startingSmoke') : t('launch.startingFull'), 'info');
      const selection = loadSeqRef.current;
      const out = await invokeEffectWithAr1(service, input, retryOp?.operationId);
      if (!out?.runId) return;
      trackLaunch(out, input, mode, selection);
      if (retryOp && pendingMatrixQueueRef.current.length > 0) {
        const rest = pendingMatrixQueueRef.current.slice();
        pendingMatrixQueueRef.current = [];
        void drainMatrixQueue(mode, rest, 1);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const buildCurrentInferenceParams = () => {
    const rawSys = launchSystemPrompt.trim();
    const effectiveSys = disableThinking
      ? rawSys
        ? rawSys.includes('/no_think')
          ? rawSys
          : `${rawSys}\n/no_think`
        : '/no_think'
      : rawSys;
    const rawTemp = Number(temperature);
    const rawMax = Number(maxTokens);
    const rawTimeout = Number(timeoutMs);
    return {
      temperature: Number.isFinite(rawTemp) ? Math.min(2, Math.max(0, rawTemp)) : 0,
      maxTokens: Number.isFinite(rawMax) && rawMax >= 1 ? Math.min(131072, Math.trunc(rawMax)) : 2048,
      timeoutMs: Number.isFinite(rawTimeout) && rawTimeout >= 1000 ? Math.min(600000, Math.trunc(rawTimeout)) : 120000,
      ...(effectiveSys ? { systemPrompt: effectiveSys } : {}),
      ...(launchJudgeTargetId.trim() ? { judgeTargetId: launchJudgeTargetId.trim() } : {}),
    };
  };

  const drainMatrixQueue = async (mode, inputs, alreadyLaunched = 0) => {
    const service = mode === 'smoke' ? 'eval.run.smoke' : 'eval.run.start';
    let launched = alreadyLaunched;
    let firstSelected = alreadyLaunched > 0;
    try {
      setBusy(true);
      setErrorMsg('');
      for (let i = 0; i < inputs.length; i += 1) {
        const input = inputs[i];
        const selection = loadSeqRef.current;
        const out = await invokeEffectWithAr1(service, input);
        if (!out?.runId) {
          pendingMatrixQueueRef.current = inputs.slice(i + 1);
          if (inputs.length - i - 1 > 0) {
            notify(t('launch.matrixAr1Paused', { done: launched, remaining: inputs.length - i }), 'warn');
          }
          return;
        }
        launched += 1;
        const benchmark = benchmarks.find((b) => b.versionId === input.benchmarkVersionId);
        const runType = mode === 'smoke' ? 'smoke' : 'full';
        const run = {
          runId: out.runId,
          status: out.status || 'queued',
          runType,
          compareMode: 'single',
          createdAt: new Date().toISOString(),
          benchmarkVersionId: input.benchmarkVersionId,
          benchmarkId: benchmark?.benchmarkId || input.benchmarkVersionId,
          candidateTargetId: input.candidateTargetId,
          trialsPerCase: input.trialsPerCase || 1,
          concurrency: input.concurrency,
          inferenceParams: input.inferenceParams,
          totalCases:
            out.totalCases ??
            out.caseIds?.length ??
            (runType === 'smoke'
              ? Math.min(input.caseLimit ?? 5, benchmark?.caseCount ?? Infinity)
              : benchmark?.caseCount),
        };
        setRuns((list) => [run, ...list.filter((item) => item.runId !== run.runId)]);
        if (!firstSelected) {
          firstSelected = true;
          if (activeTab !== 'runs') keepToastNextTabRef.current = true;
          setActiveTab('runs');
          if (selection === loadSeqRef.current) selectRun(run.runId, isActiveRun(run));
        }
        if (i < inputs.length - 1) {
          await new Promise((r) => setTimeout(r, 60));
        }
      }
      if (launched > 0) {
        if (activeTab !== 'runs') keepToastNextTabRef.current = true;
        setActiveTab('runs');
        notify(
          mode === 'smoke'
            ? t('launch.matrixStartedSmoke', { n: launched })
            : t('launch.matrixStartedFull', { n: launched }),
          'ok',
        );
        void refreshAll(false, true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const launchMatrix = async (mode, bmIds, targetIds) => {
    const cleanBms = (bmIds ?? []).filter((id) => benchmarks.some((b) => b.versionId === id));
    const cleanTargets = (targetIds ?? []).filter((id) => targets.some((x) => x.targetId === id));
    if (cleanBms.length === 0 || cleanTargets.length === 0) return;
    const inf = buildCurrentInferenceParams();
    const kTrials = Math.min(5, Math.max(1, Math.trunc(Number(trialsPerCase) || 1)));
    const smokeCases = Math.min(10, Math.max(1, Math.trunc(Number(smokeLimit) || 6)));
    const smokeConc = Math.min(2, Math.max(1, Math.trunc(Number(concurrency) || 2)));
    const fullConc = Math.min(64, Math.max(1, Math.trunc(Number(concurrency) || 4)));
    const seedVal = smokeSeed.trim() && Number.isFinite(Number(smokeSeed)) ? Math.trunc(Number(smokeSeed)) : undefined;

    const inputs = [];
    for (const bmVerId of cleanBms) {
      for (const tid of cleanTargets) {
        if (inputs.length >= 12) break;
        inputs.push({
          benchmarkVersionId: bmVerId,
          candidateTargetId: tid,
          ...(mode === 'smoke'
            ? {
                caseLimit: smokeCases,
                concurrency: smokeConc,
                ...(seedVal !== undefined ? { seed: seedVal } : {}),
              }
            : { concurrency: fullConc }),
          ...(kTrials > 1 ? { trialsPerCase: kTrials } : {}),
          ...(launchRunnerId && launchRunnerId !== 'local' ? { runnerId: launchRunnerId } : {}),
          inferenceParams: inf,
        });
      }
    }
    pendingMatrixQueueRef.current = [];
    notify(t('launch.matrixStarting', { n: inputs.length }), 'info');
    await drainMatrixQueue(mode, inputs, 0);
  };

  const handleQuickLaunchFromReport = async (targetReport, opts = {}) => {
    if (!targetReport) return;
    const mode = opts.mode === 'smoke' ? 'smoke' : 'full';
    const bmVerId = targetReport.benchmarkVersionId;
    const candId = targetReport.candidate?.targetId ?? targetReport.candidateTargetId;
    const baseId = targetReport.baseline?.targetId ?? targetReport.baselineTargetId ?? '';
    const hasBm = benchmarks.some((b) => b.versionId === bmVerId);
    const hasCand = targets.some((x) => x.targetId === candId);
    if (!bmVerId || !candId || !hasBm || !hasCand) {
      setErrorMsg(t('verdict.actionUnavailable'));
      return;
    }
    const runMeta = runs.find((r) => r.runId === targetReport.runId);
    const inf = targetReport.inferenceParams ?? runMeta?.inferenceParams ?? {};
    const rawTemp = Number(inf.temperature);
    const safeTemp = Number.isFinite(rawTemp) ? Math.min(2, Math.max(0, rawTemp)) : 0;
    const rawMax = Number(opts.maxTokensOverride ?? inf.maxTokens);
    const safeMaxTokens = Number.isFinite(rawMax) && rawMax >= 1 ? Math.min(131072, Math.trunc(rawMax)) : 2048;
    const rawTimeout = Number(inf.timeoutMs);
    const safeTimeoutMs = Number.isFinite(rawTimeout) && rawTimeout >= 1000 ? Math.min(600000, Math.trunc(rawTimeout)) : 120000;
    const prevSys = String(inf.systemPrompt ?? '').trim();
    const effectiveSys = opts.addNoThink
      ? prevSys
        ? prevSys.includes('/no_think')
          ? prevSys
          : `${prevSys}\n/no_think`
        : '/no_think'
      : prevSys;
    const judgeId = String(inf.judgeTargetId ?? '').trim();
    const rawTrials = Number(targetReport.trialsPerCase ?? runMeta?.trialsPerCase);
    const safeTrials = Number.isFinite(rawTrials) && rawTrials > 1 ? Math.min(5, Math.trunc(rawTrials)) : 1;
    const rawConc = Number(targetReport.concurrency ?? runMeta?.concurrency);
    const safeConc =
      mode === 'smoke'
        ? Math.min(2, Math.max(1, Number.isFinite(rawConc) && rawConc >= 1 ? Math.trunc(rawConc) : 2))
        : Math.min(64, Math.max(1, Number.isFinite(rawConc) && rawConc >= 1 ? Math.trunc(rawConc) : 4));
    const smokeCases = Math.min(10, Math.max(1, Math.trunc(Number(opts.caseLimit ?? targetReport.candidate?.totalCases ?? targetReport.totalCases) || 5)));

    // Keep Launch tab controls aligned with the quick-launched run
    appliedBmGenRef.current = bmVerId;
    appliedCandidateRef.current = candId;
    setBenchmarkVersionId(bmVerId);
    setCandidateTargetId(candId);
    setBaselineTargetId(baseId);
    setTemperature(String(safeTemp));
    setMaxTokens(String(safeMaxTokens));
    setTimeoutMs(String(safeTimeoutMs));
    setConcurrency(String(safeConc));
    setTrialsPerCase(String(safeTrials));
    setLaunchJudgeTargetId(judgeId);
    if (opts.addNoThink) {
      setDisableThinking(true);
      setLaunchSystemPrompt(prevSys.replace(/(?:^|\n)\s*\/no_think\b/g, '').trim());
    } else {
      setDisableThinking(prevSys.includes('/no_think'));
      setLaunchSystemPrompt(prevSys.replace(/(?:^|\n)\s*\/no_think\b/g, '').trim());
    }

    const input = {
      benchmarkVersionId: bmVerId,
      candidateTargetId: candId,
      ...(baseId ? { baselineTargetId: baseId } : {}),
      ...(mode === 'smoke' ? { caseLimit: smokeCases, concurrency: safeConc } : { concurrency: safeConc }),
      ...(safeTrials > 1 ? { trialsPerCase: safeTrials } : {}),
      inferenceParams: {
        temperature: safeTemp,
        maxTokens: safeMaxTokens,
        timeoutMs: safeTimeoutMs,
        ...(effectiveSys ? { systemPrompt: effectiveSys } : {}),
        ...(judgeId ? { judgeTargetId: judgeId } : {}),
      },
    };
    const service = mode === 'smoke' ? 'eval.run.smoke' : 'eval.run.start';
    try {
      setBusy(true);
      setErrorMsg('');
      if (opts.switchToReports && activeTab !== 'runs') {
        keepToastNextTabRef.current = true;
        setActiveTab('runs');
      }
      notify(mode === 'smoke' ? t('launch.startingSmoke') : t('launch.startingFull'), 'info');
      const selection = loadSeqRef.current;
      const out = await invokeEffectWithAr1(service, input);
      if (!out?.runId) return;
      trackLaunch(out, input, mode, selection);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleQuickStartSmoke = async () => {
    const readyModel = targets.find((x) => x.targetId === candidateTargetId && x.status === 'ready') ?? targets.find((x) => x.status === 'ready');
    if (!readyModel) {
      setActiveTab('targets');
      return;
    }
    const chosenBm = benchmarks.find((b) => b.versionId === benchmarkVersionId) ?? benchmarks[0];
    if (!chosenBm) {
      setActiveTab('benchmarks');
      return;
    }
    const gen = chosenBm.manifest?.generationConfig ?? {};
    await handleQuickLaunchFromReport(
      {
        benchmarkVersionId: chosenBm.versionId,
        candidateTargetId: readyModel.targetId,
        inferenceParams: {
          temperature: typeof gen.temperature === 'number' ? gen.temperature : 0,
          maxTokens: typeof gen.maxTokens === 'number' ? gen.maxTokens : 2048,
          timeoutMs: typeof gen.timeoutMs === 'number' ? gen.timeoutMs : 120000,
        },
        concurrency: 2,
      },
      { mode: 'smoke', caseLimit: 5, switchToReports: true },
    );
  };

  const handleQuickStartFull = async () => {
    const currentSmoke =
      report && report.runType === 'smoke' && ['completed', 'completed_with_failures'].includes(report.status)
        ? report
        : null;
    const latestSmoke =
      currentSmoke ??
      runs.find((r) => r.runType === 'smoke' && ['completed', 'completed_with_failures'].includes(r.status));
    if (!latestSmoke) {
      setActiveTab('launch');
      return;
    }
    await handleQuickLaunchFromReport(latestSmoke, { mode: 'full', switchToReports: true });
  };

  const handleRerunFailed = async (retryOp) => {
    if (!selectedRunId && !retryOp) return;
    try {
      setBusy(true);
      const input = retryOp ? retryOp.input : { parentRunId: selectedRunId, rerunMode: 'failed_only' };
      const selection = loadSeqRef.current;
      const result = await invokeEffectWithAr1('eval.run.rerun', input, retryOp?.operationId);
      const out = result?.plan ?? result;
      if (!out?.runId) return;
      const parent = runs.find(item => item.runId === input.parentRunId);
      trackLaunch(out, out.candidateTargetId ? out : parent ?? input, out.runType || parent?.runType || 'full', selection);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReconcileRun = async (runId, unknownPolicy, retryOp) => {
    const input = retryOp ? retryOp.input : { runId, unknownPolicy };
    if (!input?.runId) return null;
    try {
      setBusy(true);
      setErrorMsg('');
      const out = await invokeEffectWithAr1('eval.run.reconcile', input, retryOp?.operationId);
      if (!out) return null;
      notify(t('notify.reconcileDone', { count: out.reconciledCount ?? 0 }), 'ok');
      await refreshAll(false, true);
      if (selectedRunId === input.runId) await loadRunDetails(input.runId, filter);
      return out;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleCheckBenchmarkEnv = async (versionId, retryOp) => {
    try {
      const targetVid = retryOp ? retryOp.input.versionId : versionId;
      setEnvBusyId(targetVid);
      setErrorMsg('');
      const input = retryOp ? retryOp.input : { versionId: targetVid, mode: 'check' };
      const res = await invokeEffectWithAr1('eval.benchmark.env.deploy', input, retryOp?.operationId);
      const st = res?.envStatus ?? (res?.benchmarkId ? res : null);
      if (!st) return;
      setEnvStatuses((prev) => ({ ...prev, [targetVid]: st }));
      notify(
        st.ready
          ? t('bm.envCheckReady', { id: st.benchmarkId, runtime: st.runtime ?? st.evalMode })
          : t('bm.envCheckPending', { id: st.benchmarkId }),
        st.ready ? 'ok' : 'warn',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setEnvBusyId('');
    }
  };

  const handleDeployBenchmarkEnv = async (versionId, retryOp) => {
    try {
      const targetVid = retryOp ? retryOp.input.versionId : versionId;
      setEnvBusyId(targetVid);
      setErrorMsg('');
      const input = retryOp ? retryOp.input : { versionId: targetVid };
      const out = await invokeEffectWithAr1('eval.benchmark.env.deploy', input, retryOp?.operationId);
      const envSt = out?.envStatus ?? (out?.benchmarkId ? out : null);
      if (envSt) {
        setEnvStatuses((prev) => ({ ...prev, [targetVid]: envSt }));
        const ok = typeof out?.ok === 'boolean' ? out.ok : Boolean(envSt.ready);
        notify(
          ok
            ? t('bm.envDeployOk', { id: envSt.benchmarkId, log: out?.logs?.[out.logs.length - 1] ?? 'ready' })
            : t('bm.envDeployWarn', { logs: (out?.logs ?? []).join(' | ') || envSt.benchmarkId }),
          ok ? 'ok' : 'warn',
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setEnvBusyId('');
    }
  };

  const handleImport = async (retryOp) => {
    const input = retryOp
      ? retryOp.input
      : {
          sourceKind: importKind,
          sourceRef: importRef.trim(),
          ...(importKind === 'git' && importGitRef.trim() ? { gitRef: importGitRef.trim() } : {}),
          ...(importKind === 'git' && importSubDir.trim() ? { subDir: importSubDir.trim() } : {}),
          ...(importKind === 'url' && importName.trim() ? { benchmarkName: importName.trim() } : {}),
          ...(importKind === 'url' && Number(importMaxCases) > 0
            ? { maxCases: Math.min(5000, Math.max(1, Number(importMaxCases))) }
            : {}),
        };
    if (!input.sourceRef) return;
    try {
      setBusy(true);
      const out = await invokeEffectWithAr1('eval.benchmark.import', input, retryOp?.operationId);
      if (out?.versionId) {
        notify(t('bm.importSuccess', { name: out.name, versionId: out.versionId, count: out.caseCount }), 'ok');
        setBenchmarkVersionId(out.versionId);
        await refreshAll(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewBenchmark = async (versionId) => {
    try {
      setPreviewVersionId(versionId);
      setPreviewSearch('');
      setPreviewTag('');
      let data = null;
      let lastErr = null;
      for (const lim of [12, 6, 3, 1]) {
        try {
          data = await clientCtx.profile.services.query('eval.benchmark.preview', { versionId, limit: lim });
          break;
        } catch (err) {
          lastErr = err;
          if (lim === 1) throw err;
        }
      }
      if (!data && lastErr) throw lastErr;
      setPreviewCases(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUploadFileSelect = (e) => {
    const file = e.target?.files?.[0];
    if (!file) return;
    setUploadFileName(file.name);
    setUploadColumnMap({});
    const stem = file.name.replace(/\.(jsonl|json|csv|txt)$/i, '');
    if (!uploadName.trim()) setUploadName(stem);
    if (/\.csv$/i.test(file.name)) setUploadFormat('csv');
    else if (/\.jsonl$/i.test(file.name)) setUploadFormat('jsonl');
    else if (/\.json$/i.test(file.name)) setUploadFormat('json');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setUploadContent(reader.result);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleUploadBenchmark = async (columnMap) => {
    const name =
      uploadName.trim() || uploadFileName.replace(/\.(jsonl|json|csv|txt)$/i, '') || `custom-bench-${Date.now()}`;
    const content = uploadContent.trim();
    if (!content) {
      setErrorMsg(t('bm.uploadEmptyErr'));
      return;
    }
    try {
      setUploading(true);
      setErrorMsg('');
      const payload = {
        name,
        content,
        format: uploadFormat,
        graderType: uploadGrader,
        extractorType: uploadExtractor,
      };
      if (columnMap && typeof columnMap === 'object' && Object.keys(columnMap).length > 0) {
        payload.columnMap = columnMap;
      }
      const out = await invokeEffectWithAr1('eval.benchmark.upload', payload);
      if (out?.versionId) {
        setBenchmarkVersionId(out.versionId);
        notify(t('bm.uploadSuccess', { name: out.name, count: out.caseCount, versionId: out.versionId }), 'ok');
        setUploadName('');
        setUploadContent('');
        setUploadFileName('');
        setUploadColumnMap({});
        await refreshAll(false);
        await handlePreviewBenchmark(out.versionId);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteBenchmark = async (versionId) => {
    if (!versionId) return;
    try {
      setDeletingBenchmarkId(versionId);
      setErrorMsg('');
      const out = await invokeEffectWithAr1('eval.benchmark.upload', {
        action: 'delete',
        versionId,
      });
      if (previewVersionId === versionId) {
        setPreviewVersionId('');
        setPreviewCases(null);
      }
      if (benchmarkVersionId === versionId) {
        const remaining = benchmarks.filter((b) => b.versionId !== versionId);
        setBenchmarkVersionId(remaining[0]?.versionId ?? '');
      }
      const label = out?.name || versionId;
      if (out?.mode === 'archived') {
        notify(t('bm.archivedOk', { name: label, n: out.referencedRuns ?? 1 }), 'ok');
      } else {
        notify(t('bm.deletedOk', { name: label }), 'ok');
      }
      await refreshAll(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingBenchmarkId('');
    }
  };

  const handleDiscoverModels = async () => {
    const baseUrl = targetUrlInput.trim();
    if (!baseUrl) {
      setErrorMsg(t('targets.urlRequiredDiscover'));
      return;
    }
    try {
      setDiscoveringModels(true);
      setErrorMsg('');
      const res = await clientCtx.profile.services.query('eval.target.discover', {
        baseUrl,
        ...(targetApiKeyInput.trim() ? { apiKey: targetApiKeyInput.trim() } : {}),
        ...(targetCredRefInput.trim() ? { credentialRef: targetCredRefInput.trim() } : {}),
        ...(targetProtocolInput ? { protocol: targetProtocolInput } : {}),
        ...(targetProbeRunnerId ? { runnerId: targetProbeRunnerId } : {}),
      });
      if (res?.ok && Array.isArray(res.models) && res.models.length > 0) {
        setDiscoveredModels(res.models);
        if (!targetModelInput.trim() && res.recommendedModel) setTargetModelInput(res.recommendedModel);
        notify(t('targets.discoveredOk', { n: res.models.length, ms: res.latencyMs }), 'ok');
      } else {
        setDiscoveredModels([]);
        notify(
          res?.ok
            ? t('targets.discoveredEmpty')
            : t('targets.discoveredFail', { err: res?.errorMessage ?? t('targets.unreachable') }),
          'warn',
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setDiscoveringModels(false);
    }
  };

  const handleUpsertTarget = async (retryOp) => {
    const baseUrl = targetUrlInput.trim();
    const input = retryOp
      ? retryOp.input
      : {
          baseUrl,
          ...(targetApiKeyInput.trim() ? { apiKey: targetApiKeyInput.trim() } : {}),
          ...(targetModelInput.trim() ? { modelName: targetModelInput.trim() } : {}),
          ...(targetIdInput.trim() ? { targetId: targetIdInput.trim() } : {}),
          ...(targetDisplayInput.trim() ? { displayName: targetDisplayInput.trim() } : {}),
          ...(targetProtocolInput ? { protocol: targetProtocolInput } : {}),
          ...(targetCredRefInput.trim() ? { credentialRef: targetCredRefInput.trim() } : {}),
          ...(targetProbeRunnerId ? { probeViaRunnerId: targetProbeRunnerId } : {}),
          autoProbe: true,
        };
    if (!input.baseUrl) {
      setErrorMsg(t('targets.urlRequiredConnect'));
      return;
    }
    try {
      setBusy(true);
      const out = await invokeEffectWithAr1('eval.target.upsert', input, retryOp?.operationId);
      if (out?.targetId) {
        setTargetApiKeyInput('');
        if (out.probe) {
          setProbeResults((prev) => ({ ...prev, [out.targetId]: out.probe }));
        }
        if (out.probe && !out.probe.ok) {
          notify(
            t('targets.connectedProbeFail', {
              name: out.displayName,
              id: out.targetId,
              err: out.probe.errorMessage ?? t('targets.unreachable'),
            }),
            'warn',
          );
        } else {
          setCandidateTargetId(out.targetId);
          notify(t('targets.connectedOk', { name: out.displayName, id: out.targetId }), 'ok');
        }
        await refreshAll(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleProbeTarget = async (targetId) => {
    try {
      setProbingTargetId(targetId);
      setErrorMsg('');
      const res = await clientCtx.profile.services.query('eval.target.probe', { targetId });
      setProbeResults((prev) => ({ ...prev, [targetId]: res }));
      notify(
        res.ok
          ? t('targets.probePassNotify', { id: targetId, status: res.httpStatus ?? 200, ms: res.latencyMs, model: res.observedModel ?? 'ok' })
          : t('targets.probeFailNotify', { id: targetId, err: res.errorMessage ?? t('targets.unreachable') }),
        res.ok ? 'ok' : 'warn',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setProbingTargetId('');
    }
  };

  const handleDeleteTarget = async (targetId) => {
    try {
      setBusy(true);
      setErrorMsg('');
      const res = await invokeEffectWithAr1('eval.target.delete', { targetId });
      if (res?.deleted) {
        notify(t('targets.deletedOk', { id: targetId, vault: res.vaultKeyRemoved ? t('targets.deletedVaultSuffix') : '' }), 'ok');
        if (candidateTargetId === targetId) setCandidateTargetId('');
        if (baselineTargetId === targetId) setBaselineTargetId('');
        await refreshAll(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDiscoverSshHosts = async () => {
    try {
      setScanningSshHosts(true);
      setErrorMsg('');
      const res = await clientCtx.profile.services.query('eval.target.discover', { action: 'ssh_hosts' });
      const list = Array.isArray(res?.hosts) ? res.hosts : [];
      setSshHosts(list);
      notify(
        list.length > 0
          ? t('ssh.scanFound', { n: list.length })
          : t('ssh.scanEmpty'),
        list.length > 0 ? 'ok' : 'info',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setScanningSshHosts(false);
    }
  };

  const handleUpsertSshRunner = async (cfg, retryOp) => {
    const isHttp = cfg?.kind === 'http';
    if (isHttp) {
      const rawUrl = String(cfg?.baseUrl ?? '').trim();
      if (!rawUrl || !/^https?:\/\/[^\s]+$/i.test(rawUrl)) {
        setErrorMsg(t('httpRunner.invalidUrl'));
        return false;
      }
    } else {
      const rawHost = String(cfg?.host ?? '').trim();
      if (!rawHost || rawHost.startsWith('-') || /[\s;|&$`'"\\<>()!{}[\]]/.test(rawHost)) {
        setErrorMsg(t('ssh.invalidHost'));
        return false;
      }
    }
    try {
      setBusy(true);
      setErrorMsg('');
      const { action: _dropAction, ...runnerPayload } = cfg ?? {};
      const out = await invokeEffectWithAr1('eval.runner.upsert', {
        ...runnerPayload,
        autoProbe: true,
      }, retryOp?.operationId);
      if (out?.runner?.runnerId) {
        if (out.probe) {
          setRunnerProbeResults((prev) => ({ ...prev, [out.runner.runnerId]: out.probe }));
        }
        if (out.probe && !out.probe.ok) {
          notify(
            t(isHttp ? 'httpRunner.connectedProbeFail' : 'ssh.connectedProbeFail', {
              name: out.runner.displayName,
              err: out.probe.errorMessage ?? t('targets.unreachable'),
            }),
            'warn',
          );
        } else {
          notify(
            t(isHttp ? 'httpRunner.connectedOk' : 'ssh.connectedOk', {
              name: out.runner.displayName,
              ms: out.probe?.latencyMs ?? 1,
            }),
            'ok',
          );
        }
        await refreshAll(false);
        return true;
      }
      return false;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleProbeSshRunner = async (runnerId) => {
    try {
      setProbingRunnerId(runnerId);
      setErrorMsg('');
      const res = await clientCtx.profile.services.query('eval.target.probe', { runnerId });
      setRunnerProbeResults((prev) => ({ ...prev, [runnerId]: res }));
      const isHttp = res?.runner?.kind === 'http' || runners.find((r) => r.runnerId === runnerId)?.kind === 'http';
      notify(
        res?.ok
          ? isHttp
            ? t('httpRunner.probeOkNotify', {
                id: runnerId,
                status: res.httpStatus ?? 200,
                ms: res.latencyMs,
              })
            : t('ssh.probeOkNotify', {
                id: runnerId,
                ms: res.latencyMs,
                py: res.pythonVersion || '3',
              })
          : t(isHttp ? 'httpRunner.probeFailNotify' : 'ssh.probeFailNotify', {
              id: runnerId,
              err: res?.errorMessage ?? t('targets.unreachable'),
            }),
        res?.ok ? 'ok' : 'warn',
      );
      await refreshAll(false, true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setProbingRunnerId('');
    }
  };

  const handleDeleteSshRunner = async (runnerId) => {
    try {
      setBusy(true);
      setErrorMsg('');
      const res = await invokeEffectWithAr1('eval.target.upsert', {
        action: 'runner_delete',
        runnerId,
      });
      if (res?.deleted) {
        if (launchRunnerId === runnerId) setLaunchRunnerId('local');
        if (targetProbeRunnerId === runnerId) setTargetProbeRunnerId('');
        notify(t('ssh.deletedOk', { name: res.displayName || runnerId }), 'ok');
        await refreshAll(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const runGraderSandbox = async () => {
    try {
      setPgBusy(true);
      setErrorMsg('');
      const expectsJsonObject = ['tool_call_match', 'trajectory_match', 'composite', 'json_schema'].includes(pgType);
      let parsedExpected = pgExpected;
      if (expectsJsonObject) {
        try {
          if (pgExpected.trim().startsWith('{') || pgExpected.trim().startsWith('[')) {
            parsedExpected = JSON.parse(pgExpected);
          }
        } catch {}
      }
      const parseMinScore = (fallback) => {
        const raw = String(pgMinScore ?? '').trim();
        if (raw === '') return fallback;
        const n = Number(raw);
        return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
      };
      const grader =
        pgType === 'semantic_f1'
          ? { type: 'semantic_f1', minScore: parseMinScore(0.6) }
          : pgType === 'numeric_tolerance'
            ? { type: 'numeric_tolerance', absTol: 1e-6, relTol: 1e-6 }
            : pgType === 'json_schema'
              ? {
                  type: 'json_schema',
                  ...(parsedExpected && typeof parsedExpected === 'object' && !Array.isArray(parsedExpected) ? { schema: parsedExpected } : {}),
                }
              : pgType === 'tool_call_match'
                ? { type: 'tool_call_match' }
                : pgType === 'llm_rubric'
                  ? { type: 'llm_rubric', rubric: pgRubric, judgeTargetId: pgJudgeTargetId || undefined, minScore: parseMinScore(0.7) }
                  : pgType === 'composite'
                    ? {
                        type: 'composite',
                        mode: 'weighted',
                        minScore: parseMinScore(0.7),
                        assertions: [
                          { id: 'tool_call', weight: 0.6, grader: { type: 'tool_call_match', expectedTool: 'get_weather', requiredArgs: ['city'] } },
                          { id: 'keyword_grounding', weight: 0.4, grader: { type: 'contains' } },
                        ],
                      }
                    : pgType === 'safety_guard'
                      ? { type: 'safety_guard', forbidSecrets: true, forbidPii: true, forbidPromptLeak: true }
                      : pgType === 'context_faithfulness'
                        ? { type: 'context_faithfulness', minScore: parseMinScore(0.75), strictNumbers: true }
                        : pgType === 'trajectory_match'
                          ? { type: 'trajectory_match', matchMode: 'in_order', forbidTools: ['rm_rf', 'drop_table'], maxSteps: 6 }
                          : pgType === 'math_equiv'
                            ? { type: 'math_equiv', absTol: 1e-6, relTol: 1e-4 }
                            : pgType === 'code_exec'
                              ? { type: 'code_exec', language: pgCodeLang || 'python', timeoutMs: 4000 }
                              : { type: pgType };
      const out = await clientCtx.profile.services.query('eval.grader.test', {
        prompt: pgPrompt,
        responseText: pgResponse,
        ...(pgExpected.trim() ? { expected: parsedExpected } : {}),
        grader,
      });
      setPgResult(out);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPgBusy(false);
    }
  };

  const handleSendCaseToSandbox = (item) => {
    if (!item) return;
    setPgPrompt(item.promptPreview || '');
    setPgResponse(item.responsePreview || '');
    const expStr =
      item.expectedReference === null || item.expectedReference === undefined
        ? ''
        : typeof item.expectedReference === 'string'
          ? item.expectedReference
          : JSON.stringify(item.expectedReference);
    setPgExpected(expStr);
    if (item.caseGraderType) setPgType(item.caseGraderType);
    if (item.caseGraderType === 'code_exec') {
      const sampleText = `${item.caseId ?? ''}\n${(item.tags ?? []).join(' ')}\n${item.promptPreview ?? ''}\n${item.responsePreview ?? ''}\n${expStr}`;
      const looksPython = /\bdef\s+\w+\s*\(|\bassert\b|\bimport\s+\w+|```python|humaneval|python/i.test(sampleText);
      setPgCodeLang(looksPython ? 'python' : 'javascript');
    }
    setPgResult(null);
    if (activeTab !== 'lifecycle') keepToastNextTabRef.current = true;
    setActiveTab('lifecycle');
    notify(t('sandbox.loadedNotify', { caseId: item.caseId, grader: item.caseGraderType || 'exact_match' }), 'ok');
  };

  const handleExportTraces = async () => {
    if (!report?.runId) return;
    try {
      setBusy(true);
      setErrorMsg('');
      let data = null;
      let lastErr = null;
      for (const lim of [200, 100, 50, 20]) {
        try {
          data = await clientCtx.profile.services.query('eval.trace.lookup', { runId: report.runId, limit: lim });
          break;
        } catch (err) {
          lastErr = err;
          if (lim === 20) throw err;
        }
      }
      if (!data && lastErr) throw lastErr;
      const rows = Array.isArray(data?.items) ? data.items : [];
      if (rows.length === 0) {
        notify(t('notify.noTraces'), 'warn');
        return;
      }
      const jsonl = `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`;
      downloadFile(`${report.runId}-traces.jsonl`, jsonl, 'application/x-ndjson;charset=utf-8');
      notify(t('notify.exportedTraces', { n: rows.length, file: `${report.runId}-traces.jsonl` }), 'ok');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleContinuePendingOp = async () => {
    if (!pendingOp) return;
    if (pendingOp.service === 'eval.benchmark.import') return handleImport(pendingOp);
    if (pendingOp.service === 'eval.benchmark.env.deploy') {
      return pendingOp.input?.mode === 'check'
        ? handleCheckBenchmarkEnv(pendingOp.input?.versionId, pendingOp)
        : handleDeployBenchmarkEnv(pendingOp.input?.versionId, pendingOp);
    }
    if (pendingOp.service === 'eval.target.upsert') return handleUpsertTarget(pendingOp);
    if (pendingOp.service === 'eval.runner.upsert') return handleUpsertSshRunner(pendingOp.input, pendingOp);
    if (pendingOp.service === 'eval.run.rerun') return handleRerunFailed(pendingOp);
    if (pendingOp.service === 'eval.run.reconcile') {
      return handleReconcileRun(pendingOp.input?.runId, pendingOp.input?.unknownPolicy, pendingOp);
    }
    return launchRun('full', pendingOp);
  };

  const updateGatePolicy = (patch) => {
    const next = { ...gatePolicy, ...patch };
    setGatePolicy(next);
    try {
      localStorage.setItem('agh_eval_gate_policy_v2', JSON.stringify(next));
    } catch {}
  };

  const handleExportMarkdown = () => {
    if (!report) return;
    downloadFile(`${report.runId}-report.md`, buildMarkdownReport(report, casesPage?.items ?? []), 'text/markdown;charset=utf-8');
    notify(t('notify.exportedMd', { file: `${report.runId}-report.md` }), 'ok');
  };

  const handleExportCsv = () => {
    if (!report) return;
    downloadFile(`${report.runId}-cases.csv`, buildCsvReport(report, casesPage?.items ?? []), 'text/csv;charset=utf-8');
    notify(t('notify.exportedCsv', { file: `${report.runId}-cases.csv` }), 'ok');
  };

  const handleExportCiGateJson = () => {
    if (!report) return;
    const c = report.candidate;
    const gateRes = evaluateReleaseGates(report, gatePolicy, locale);
    const ci = wilson95CI(c.passedCases, c.totalCases);
    const payload = {
      schema: 'agh-eval.ci-gate/v1',
      generatedAt: new Date().toISOString(),
      runId: report.runId,
      benchmarkId: report.benchmarkId,
      benchmarkVersionId: report.benchmarkVersionId,
      compareMode: report.compareMode,
      candidateTargetId: c.targetId,
      baselineTargetId: report.baseline?.targetId ?? null,
      gateVerdict: gateRes.verdict,
      policy: gatePolicy,
      gates: gateRes.gates,
      metrics: {
        overallScore: c.overallScore,
        passedCases: c.passedCases,
        totalCases: c.totalCases,
        wilson95CI: ci ? { low: Number(ci.lo.toFixed(4)), high: Number(ci.hi.toFixed(4)) } : null,
        trialsPerCase: c.trialsPerCase ?? 1,
        empiricalPassAtK: c.empiricalPassAtK ?? null,
        empiricalPassPowK: c.empiricalPassPowK ?? null,
        truncationRate: c.truncationRate,
        infraFailureRate: c.infraFailureRate,
        latencyMs: c.latencyMs,
      },
      abComparison: report.abComparison
        ? {
            pairedDelta: report.abComparison.pairedDelta,
            wins: report.abComparison.wins,
            ties: report.abComparison.ties,
            losses: report.abComparison.losses,
            regressionCaseIds: report.abComparison.regressionCaseIds,
          }
        : null,
      flakyCaseIds: report.flakyCaseIds ?? [],
    };
    downloadFile(`${report.runId}-ci-gate.json`, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
    notify(t('notify.exportedCiGate', { file: `${report.runId}-ci-gate.json`, verdict: gateRes.verdict }), 'ok');
  };

  const handleExportSftJsonl = () => {
    const jsonl = buildSftJsonlFromCases(casesPage?.items ?? [], true);
    if (!jsonl) {
      notify(t('notify.noSftCases'), 'info');
      return;
    }
    downloadFile(`${report?.runId ?? 'eval'}-sft-badcases.jsonl`, `${jsonl}\n`, 'application/jsonl;charset=utf-8');
    notify(t('notify.exportedSft', { file: `${report?.runId}-sft-badcases.jsonl` }), 'ok');
  };

  const handleCopyAgentTriagePrompt = async () => {
    if (!report) return;
    const prompt = t('notify.triagePrompt', {
      cand: report.candidate.targetId,
      base: report.baseline ? t('notify.triagePromptBase', { base: report.baseline.targetId }) : '',
      runId: report.runId,
      benchmarkId: report.benchmarkId,
    });
    const ok = await copyText(prompt);
    notify(ok ? t('notify.triageCopied') : prompt, 'ok');
  };

  const handleTriageInChat = async () => {
    if (!report) return;
    const runUrl = buildEvalDeepLink(window.location.origin, report.runId);
    const prompt = `${t('notify.triagePrompt', {
      cand: report.candidate.targetId,
      base: report.baseline ? t('notify.triagePromptBase', { base: report.baseline.targetId }) : '',
      runId: report.runId,
      benchmarkId: report.benchmarkId,
    })}\n${runUrl}`;
    const res = await openChatWithPrompt(prompt);
    if (res.opened && res.prefilled) {
      notify(t('notify.chatTriagePrefilled'), 'ok');
    } else if (res.opened && res.copied) {
      notify(t('notify.chatTriageCopied'), 'ok');
    } else {
      notify(res.copied ? t('notify.triageCopied') : prompt, 'info');
    }
  };

  const handleTriageCaseInChat = async (item) => {
    if (!report || !item) return;
    const caseUrl = buildEvalDeepLink(window.location.origin, report.runId, item.caseId);
    const prompt = t('drawer.askChatPrompt', {
      runId: report.runId,
      caseId: item.caseId,
      benchmarkId: report.benchmarkId,
      verdict: item.verdict || 'fail',
      url: caseUrl,
    });
    const res = await openChatWithPrompt(prompt);
    if (res.opened && res.prefilled) {
      notify(t('notify.chatTriagePrefilled'), 'ok');
    } else if (res.opened && res.copied) {
      notify(t('notify.chatTriageCopied'), 'ok');
    } else {
      notify(res.copied ? t('drawer.copiedCaseLink', { caseId: item.caseId }) : prompt, 'info');
    }
  };

  const handleUseAsBaselineForAb = () => {
    if (!report) return;
    setBenchmarkVersionId(report.benchmarkVersionId);
    setBaselineTargetId(report.candidate.targetId);
    const other = targets.find((tItem) => tItem.targetId !== report.candidate.targetId && tItem.status === 'ready');
    if (other) setCandidateTargetId(other.targetId);
    if (activeTab !== 'launch') keepToastNextTabRef.current = true;
    setActiveTab('launch');
    notify(t('notify.abPrefill', { targetId: report.candidate.targetId }), 'info');
  };

  const handleReview = async () => {
    if (!selectedRunId) return;
    try {
      setBusy(true);
      const out = await invokeEffectWithAr1('eval.review.submit', {
        runId: selectedRunId,
        decision: reviewDecision,
        reviewer: reviewerName.trim() || 'agh-operator',
        comment: reviewComment,
        exportFailedIndex: true,
      });
      if (out?.reviewId) {
        notify(t('notify.reviewSaved', { reviewId: out.reviewId, path: out.failedSampleIndexPath ?? t('notify.noFailedSamples') }), 'ok');
        setReviewComment('');
        await loadRunDetails(selectedRunId, filter);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  // Derived data
  const tagSlices = React.useMemo(() => {
    const items = casesPage?.items ?? [];
    const map = new Map();
    for (const it of items) {
      for (const tg of it.tags ?? []) {
        const acc = map.get(tg) ?? { tag: tg, total: 0, passed: 0, basePassed: 0, hasBase: false };
        acc.total += 1;
        if (it.verdict === 'pass') acc.passed += 1;
        if (it.baselineVerdict !== undefined && it.baselineVerdict !== null) {
          acc.hasBase = true;
          if (it.baselineVerdict === 'pass') acc.basePassed += 1;
        }
        map.set(tg, acc);
      }
    }
    return [...map.values()].sort((a, b) => b.total - a.total || a.tag.localeCompare(b.tag));
  }, [casesPage]);

  const filteredItems = React.useMemo(() => {
    let list = casesPage?.items ?? [];
    if (onlyExtractorSuspects) list = list.filter((it) => Boolean(it.extractorSuspect));
    if (tagFilter) list = list.filter((it) => Array.isArray(it.tags) && it.tags.includes(tagFilter));
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (it) =>
          String(it.caseId ?? '').toLowerCase().includes(q) ||
          String(it.reason ?? '').toLowerCase().includes(q) ||
          String(it.responsePreview ?? '').toLowerCase().includes(q) ||
          String(it.promptPreview ?? '').toLowerCase().includes(q) ||
          (it.tags ?? []).some((tg) => String(tg).toLowerCase().includes(q)),
      );
    }
    if (sortBy === 'score_asc') {
      list = [...list].sort((a, b) => (a.score ?? 0) - (b.score ?? 0) || String(a.caseId).localeCompare(String(b.caseId)));
    } else if (sortBy === 'latency_desc') {
      list = [...list].sort((a, b) => (b.latencyMs ?? 0) - (a.latencyMs ?? 0));
    }
    return list;
  }, [casesPage, onlyExtractorSuspects, tagFilter, searchQuery, sortBy]);

  const selectedCaseIdx = React.useMemo(
    () => (selectedCase ? filteredItems.findIndex((it) => it.caseId === selectedCase.caseId) : -1),
    [filteredItems, selectedCase],
  );

  React.useEffect(()=>{
    setSelectedCase(null)
    const page=root.current?.parentElement
    if(page?.classList.contains('home-page-host'))page.scrollTop=0
  },[activeTab])
  // Global keyboard shortcuts: 1-5 switch tabs, ? toggles guide, ArrowLeft/ArrowRight/Escape triage cases
  React.useEffect(() => {
    const TAB_KEYS = ['runs', 'launch', 'benchmarks', 'targets', 'lifecycle'];
    const onKeyDown = (e) => {
      if(e.defaultPrevented||(!root.current?.contains(e.target)&&e.target!==document.body)||e.target?.isContentEditable)return
      if(e.key==='Escape'){setShowAgentPrompts(false);setShowShortcuts(false)}

      const tag = e.target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '?') {
        setShowShortcuts((v) => !v);
        return;
      }
      const tabNum = Number(e.key);
      if (tabNum >= 1 && tabNum <= 5) {
        setActiveTab(TAB_KEYS[tabNum - 1]);
        return;
      }
      if (!selectedCase) return;
      if (e.key === 'Escape') {
        handleCloseCase();
      } else if (e.key === 'ArrowRight' && selectedCaseIdx >= 0 && selectedCaseIdx < filteredItems.length - 1) {
        e.preventDefault();
        void handleInspectCase(filteredItems[selectedCaseIdx + 1]);
      } else if (e.key === 'ArrowLeft' && selectedCaseIdx > 0) {
        e.preventDefault();
        void handleInspectCase(filteredItems[selectedCaseIdx - 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedCase, selectedCaseIdx, filteredItems, handleInspectCase, handleCloseCase]);

  const visibleRuns = React.useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return runs.filter((r) => {
      if (historyBenchmarkFilter !== 'all' && (r.benchmarkId ?? r.benchmarkVersionId) !== historyBenchmarkFilter) {
        return false;
      }
      if (!q) return true;
      const hay = `${r.runId} ${r.candidateTargetId ?? ''} ${r.baselineTargetId ?? ''} ${r.benchmarkId ?? ''} ${r.status ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [runs, historyBenchmarkFilter, historySearch]);

  const historyBenchmarkIds = React.useMemo(() => {
    const set = new Set(runs.map((r) => r.benchmarkId ?? r.benchmarkVersionId).filter(Boolean));
    return [...set];
  }, [runs]);

  const leaderboardData = React.useMemo(() => {
    const cells = new Map();
    let excludedSmoke = 0;
    const upsertCell = (targetId, bid, score, passedRaw, nRaw, r, delta) => {
      if (!targetId || typeof score !== 'number' || !nRaw) return;
      const key = `${targetId}::${bid}`;
      const prev = cells.get(key);
      if (prev) {
        prev.runCount += 1;
        return;
      }
      const passed = typeof passedRaw === 'number' ? passedRaw : Math.round(score * nRaw);
      cells.set(key, {
        benchmarkId: bid,
        targetId,
        score,
        n: nRaw,
        passed,
        ci: wilson95CI(passed, nRaw),
        runId: r.runId,
        runType: r.runType,
        runCount: 1,
        pairedDelta: delta,
      });
    };
    for (const r of runs) {
      const bid = r.benchmarkId ?? r.benchmarkVersionId;
      if (historyBenchmarkFilter !== 'all' && bid !== historyBenchmarkFilter) continue;
      if (typeof r.overallScore !== 'number') continue;
      if (!['completed', 'completed_with_failures'].includes(r.status)) continue;
      if (r.rerunMode && r.rerunMode !== 'all') continue;
      if (!boardIncludeSmoke && r.runType === 'smoke') {
        excludedSmoke += 1;
        continue;
      }
      const n = r.totalCases ?? r.caseIds?.length ?? 0;
      upsertCell(r.candidateTargetId, bid, r.overallScore, r.passedCases, n, r, r.pairedDelta);
      if (r.baselineTargetId && typeof r.baselineOverallScore === 'number') {
        upsertCell(r.baselineTargetId, bid, r.baselineOverallScore, r.baselinePassedCases, r.baselineTotalCases ?? n, r, null);
      }
    }
    return { rows: [...cells.values()], excludedSmoke };
  }, [runs, historyBenchmarkFilter, boardIncludeSmoke]);

  async function cancelRun(runId) {
    try {
      const result = await invokeEffectWithAr1('eval.run.cancel', { runId });
      if (result == null) return;
      const nextStatus = result.status || 'cancelling';
      setRuns(list => list.map(run => run.runId === runId && isActiveRun(run)
        ? { ...run, status: nextStatus } : run));
      if (!isActiveRun({ status: nextStatus })) void refreshAll(false, true);
    } catch (error) { setErrorMsg(String(error.message || error)); }
  }
  const inReports = activeTab === 'runs' && reportMode === 'run';
  const monitor = activeRuns.length > 0 ? (
    <ActiveRunsPanel runs={activeRuns} targets={targets} benchmarks={benchmarks}
      progress={progress} colors={colors} selectedId={watching ? selectedRunId : null}
      compact={compactRuns} setCompact={setCompactRuns}
      expanded={inReports ? expandedRuns : expandedAside}
      setExpanded={inReports ? setExpandedRuns : setExpandedAside}
      onSelect={selectRun} onCancel={cancelRun}/>
  ) : null;

  const ready=workerStatus?.state==='ready'||workerStatus?.state==='running'
  const readyTargetsCount = React.useMemo(() => targets.filter((m) => m.status === 'ready').length, [targets]);
  const hasCompletedFullRun = React.useMemo(
    () => runs.some((r) => r.runType === 'full' && ['completed', 'completed_with_failures'].includes(r.status)),
    [runs],
  );
  const showQuickStart =
    !initializing &&
    !quickStartDismissed &&
    !hasCompletedFullRun &&
    !(activeTab === 'runs' && !report && !showLeaderboard && reportMode !== 'models' && activeRuns.length === 0);
  const sparklineInfo = React.useMemo(() => {
    if (historyBenchmarkFilter !== 'all') return { runs: visibleRuns, label: historyBenchmarkFilter };
    const activeBm = report?.benchmarkId;
    if (!activeBm) return { runs: [], label: '' };
    return {
      runs: runs.filter((r) => (r.benchmarkId ?? r.benchmarkVersionId) === activeBm),
      label: activeBm,
    };
  }, [historyBenchmarkFilter, visibleRuns, runs, report]);

  return h(
    'div',
    {className:'agh-eval-studio',ref:root,lang:locale,'data-section':activeTab,'data-eval-theme':hostTheme,onClick:preventLabelActivation},
    <header className="ev-header">
      <div className="ev-title-group">
        <div className="ev-workbench-mark"><Icon name="chart-no-axes-combined" size={19}/></div>
        <h1 className="ev-title">{t('header.title')}</h1>
        <span className="ev-worker-state" title={t('header.statusReady',{runs:runs.length,benchmarks:benchmarks.length,targets:targets.length})}>
          <i className={ready?'ready':''}/>{ready?(zh?'就绪':'Ready'):t('header.statusConnecting')}
        </span>
      </div>
      <div className="ev-header-tools">
        <div className="ev-lang-switch" role="group" aria-label={t('header.langSwitchAria')}>
        {['en','zh-CN'].map(code=><Button variant="plain" key={code} className={'ev-lang-btn '+(code===locale?'active':'')} aria-pressed={locale===code} onClick={()=>setLocale(code)}>{code==='en'?'EN':'中文'}</Button>)}
        </div>
        <Button icon="refresh-cw" size="sm" className="ev-refresh" loading={busy} onClick={()=>void refreshAll(false)} title={busy?t('header.syncing'):t('header.refresh')} aria-label={t('header.refresh')} />
        <Button icon="sparkles" variant="subtle" size="sm" className="ev-assist" aria-expanded={showAgentPrompts} onClick={()=>setShowAgentPrompts(v=>!v)}>{t('header.assistantBtn')}</Button>
      </div>
    </header>,
    showAgentPrompts?<ChatTools runId={selectedRunId} notify={notify} close={()=>setShowAgentPrompts(false)}/>:null,

    // Keyboard Shortcuts Guide
    showShortcuts
      ? h(
          'div',
          { className: 'ev-banner info', style: { marginBottom: '10px', padding: '8px 12px', fontSize: '12px' } },
          h(
            'div',
            { style: { display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' } },
            h('strong', null, t('shortcuts.label')),
            h('span', null, h('span', { className: 'ev-kbd' }, '1'), '–', h('span', { className: 'ev-kbd' }, '5'), ` ${t('shortcuts.switchTabs')}`),
            h('span', null, h('span', { className: 'ev-kbd' }, '←'), ' / ', h('span', { className: 'ev-kbd' }, '→'), ` ${t('shortcuts.switchCases')}`),
            h('span', null, h('span', { className: 'ev-kbd' }, 'Esc'), ` ${t('shortcuts.closeDrawer')}`),
          ),
          h(Button, { size: 'sm', icon: 'chevron-up', onClick: () => setShowShortcuts(false) }, t('common.collapse')),
        )
      : null,

    // Single-Row Tab Bar
    h(
      'div',
      { className: 'ev-nav-row' },
      h(
        'div',
        { className: 'ev-tabs', role: 'tablist', 'aria-label': t('nav.ariaLabel') },
        [
          ['runs', t('tabs.runs')],
          ['launch', t('tabs.launch')],
          ['benchmarks', t('tabs.benchmarks')],
          ['targets', t('tabs.targets')],
          ['lifecycle', t('tabs.lifecycle')],
        ].map(([id, label]) =>
          h(
            Button,
            {
              variant: 'plain',
              key: id,
              role: 'tab',
              'aria-selected': activeTab === id,
              'aria-label':label,
              className: `ev-tab ${activeTab === id ? 'active' : ''}`,
              onClick: () => setActiveTab(id),
              onKeyDown:(e)=>{
                if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
                e.preventDefault()
                const tabs=[...e.currentTarget.parentNode.querySelectorAll('[role=tab]')]
                const idx=tabs.indexOf(e.currentTarget)
                const next=tabs[e.key==='Home'?0:e.key==='End'?tabs.length-1:(idx+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length]
                next.focus();next.click()
              },
              tabIndex:activeTab===id?0:-1,
            },
            glyph({runs:'chart-column',launch:'circle-play',benchmarks:'layers',targets:'box',lifecycle:'flask-conical'}[id]),
            <span className="ev-tab-long">{label}</span>,
            <span className="ev-tab-short">{(zh?{runs:'报告',launch:'运行',benchmarks:'题集',targets:'模型',lifecycle:'评分器'}:{runs:'Reports',launch:'Launch',benchmarks:'Suites',targets:'Models',lifecycle:'Graders'})[id]}</span>,
          ),
        ),
      ),
      activeTab==='runs'&&runs.length>0?<div className="ev-report-tools">
        <Button icon="chart-no-axes-column" variant="ghost" size="sm" className="ev-model-trigger" aria-pressed={reportMode==='models'} onClick={()=>{setReportMode(reportMode==='models'?'run':'models')}}>{zh?'模型报告':'Model report'}</Button>
        <Button icon="trophy" variant="ghost" size="sm" className="ev-leader-trigger" aria-pressed={showLeaderboard} onClick={()=>{setShowLeaderboard(!showLeaderboard)}}>{zh?'排行榜':'Leaderboard'}</Button>
        <RunHistoryButton panel={historyPanel} count={visibleRuns.length} filtered={historyBenchmarkFilter !== 'all' || Boolean(historySearch.trim())}/>
      </div>:null,
    ),

    // Global Banners
    errorMsg
      ? h(
          'div',
          { className: 'ev-banner danger' },
          h('span', null, t('common.errorPrefix', { msg: errorMsg })),
          h(
            'div',
            { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
            h(
              Button,
              {
                size: 'sm', icon: 'refresh-cw',
                onClick: () => {
                  setErrorMsg('');
                  void refreshAll();
                },
              },
              t('common.retryRefresh'),
            ),
            h(Button, { size: 'sm', icon: 'x', onClick: () => setErrorMsg('') }, t('common.close')),
          ),
        )
      : null,
    statusMsg
      ? h(
          'div',
          { className: `ev-toast ${statusTone}`, role: 'status' },
          h('span', null, statusMsg),
          h(Button, { variant: 'ghost', size: 'sm', icon: 'x', 'aria-label': t('common.close'), onClick: () => setStatusMsg('') }),
        )
      : null,
    pendingOp
      ? h(
          'div',
          { className: 'ev-banner warn' },
          h(
            'div',
            null,
            h('strong', null, t('ar1.waiting', { service: pendingOp.service })),
            h('div', { style: { fontSize: '12px', marginTop: '3px' } }, t('ar1.hint')),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
            h(Button, { variant: 'primary', size: 'sm', disabled: busy, onClick: () => void handleContinuePendingOp() }, t('ar1.continue', { operationId: pendingOp.operationId })),
            h(Button, { variant: 'ghost', size: 'sm', icon: 'x', onClick: () => { pendingMatrixQueueRef.current = []; setPendingOp(null); } }, t('ar1.dismiss')),
          ),
        )
      : null,
    activeTab !== 'runs' ? monitor : null,
    showQuickStart
      ? h(QuickStartBar, {
          readyTargetsCount,
          benchmarksCount: benchmarks.length,
          runsCount: runs.length,
          hasFullRun: hasCompletedFullRun,
          activeTab,
          busy,
          onSwitchTab: setActiveTab,
          onQuickSmoke: () => void handleQuickStartSmoke(),
          onQuickFull: () => void handleQuickStartFull(),
          onDismiss: dismissQuickStart,
        })
      : null,

    // Active Tab View
    initializing
      ? activeTab === 'runs'
        ? h(ReportSkeleton)
        : <div className="ev-boot" role="status"><Icon name="loader-circle" size={17}/>{zh?'正在加载评测数据…':'Loading evaluations…'}</div>
      :
    activeTab === 'runs'
      ? h(ReportsView, { historyPanel,
          monitor, watching, progress, colors,
          reportFailed: reportError === selectedRunId,
          runs,
          visibleRuns,
          historyBenchmarkIds,
          historyBenchmarkFilter,
          setHistoryBenchmarkFilter,
          historySearch,
          setHistorySearch,
          sparklineInfo,
          modelReport:reportMode==='models'&&runs.length?{demo:isSample,options:chartOptions,setOptions:setChartOptions,cache:scoresCache.current,querySavedReport}:null,
          showLeaderboard,
          setShowLeaderboard,
          leaderboardRows: leaderboardData.rows,
          boardIncludeSmoke,
          setBoardIncludeSmoke,
          excludedSmoke: leaderboardData.excludedSmoke,
          selectedRunId,
          onSelectRun: selectRun,
          report,
          benchmarks,
          targets,
          gatePolicy,
          updateGatePolicy,
          memoryCard,
          tagSlices,
          tagFilter,
          setTagFilter: handleSelectTag,
          querySavedReport,
          busy,
          casesPage,
          filteredItems,
          filter,
          setFilter,
          onlyExtractorSuspects,
          setOnlyExtractorSuspects,
          sortBy,
          setSortBy,
          searchQuery,
          setSearchQuery,
          loadingMoreCases,
          loadingReport,
          loadingCases,
          onLoadMoreCases: loadMoreCases,
          selectedCase,
          setSelectedCase,
          onCloseCase: handleCloseCase,
          selectedCaseIdx,
          selectedTrace,
          diffMode,
          setDiffMode,
          reviewDecision,
          setReviewDecision,
          reviewerName,
          setReviewerName,
          reviewComment,
          setReviewComment,
          onSubmitReview: handleReview,
          onLoadRunDetails: loadRunDetails,
          onFilterCases: handleFilterCases,
          onRefreshAll: refreshAll,
          onInvokeEffect: invokeEffectWithAr1,
          onUseAsBaselineForAb: handleUseAsBaselineForAb,
          onQuickLaunch: handleQuickLaunchFromReport,
          onQuickStartSmoke: handleQuickStartSmoke,
          onCopyTriagePrompt: handleCopyAgentTriagePrompt,
          onTriageInChat: handleTriageInChat,
          onTriageCaseInChat: handleTriageCaseInChat,
          onRerunFailed: handleRerunFailed,
          onReconcile: handleReconcileRun,
          onExportSft: handleExportSftJsonl,
          onExportTraces: handleExportTraces,
          onExportCsv: handleExportCsv,
          onExportMarkdown: handleExportMarkdown,
          onExportCiGateJson: handleExportCiGateJson,
          onInspectCase: handleInspectCase,
          onSendCaseToSandbox: handleSendCaseToSandbox,
          onSwitchTab: setActiveTab,
          notify,
        })
      : activeTab === 'launch'
        ? h(LaunchView, { onSwitchTab:setActiveTab,
            benchmarks,
            targets,
            runners,
            launchRunnerId,
            setLaunchRunnerId,
            onOpenSshRunners: () => {
              setTargetsSubTab('ssh');
              setActiveTab('targets');
            },
            launchMode,
            setLaunchMode,
            matrixBenchmarkIds,
            setMatrixBenchmarkIds,
            matrixTargetIds,
            setMatrixTargetIds,
            benchmarkVersionId,
            setBenchmarkVersionId,
            candidateTargetId,
            setCandidateTargetId,
            baselineTargetId,
            setBaselineTargetId,
            launchJudgeTargetId,
            setLaunchJudgeTargetId,
            temperature,
            setTemperature,
            maxTokens,
            setMaxTokens,
            timeoutMs,
            setTimeoutMs,
            concurrency,
            setConcurrency,
            smokeLimit,
            setSmokeLimit,
            trialsPerCase,
            setTrialsPerCase,
            smokeSeed,
            setSmokeSeed,
            launchSystemPrompt,
            setLaunchSystemPrompt,
            disableThinking,
            setDisableThinking,
            busy,
            onLaunchRun: launchRun,
            onLaunchMatrix: launchMatrix,
          })
        : activeTab === 'benchmarks'
          ? h(BenchmarksView, {
              benchmarks,
              catalog,
              targets,
              candidateTargetId,
              setBenchmarkVersionId,
              uploadName,
              setUploadName,
              uploadFormat,
              setUploadFormat,
              uploadGrader,
              setUploadGrader,
              uploadExtractor,
              setUploadExtractor,
              uploadContent,
              setUploadContent,
              uploadFileName,
              uploadColumnMap,
              setUploadColumnMap,
              uploading,
              deletingBenchmarkId,
              onUploadFileSelect: handleUploadFileSelect,
              onUploadBenchmark: handleUploadBenchmark,
              onDeleteBenchmark: handleDeleteBenchmark,
              importKind,
              setImportKind,
              importRef,
              setImportRef,
              importGitRef,
              setImportGitRef,
              importSubDir,
              setImportSubDir,
              importName,
              setImportName,
              importMaxCases,
              setImportMaxCases,
              onImport: handleImport,
              envStatuses,
              envBusyId,
              onCheckBenchmarkEnv: handleCheckBenchmarkEnv,
              onDeployBenchmarkEnv: handleDeployBenchmarkEnv,
              previewVersionId,
              previewCases,
              setPreviewCases,
              previewSearch,
              setPreviewSearch,
              previewTag,
              setPreviewTag,
              onPreviewBenchmark: handlePreviewBenchmark,
              onInvokeEffect: invokeEffectWithAr1,
              onRefreshAll: refreshAll,
              onSwitchTab: setActiveTab,
              busy,
              notify,
            })
          : activeTab === 'targets'
            ? h(TargetsView, {
                targets,
                runners,
                targetsSubTab,
                setTargetsSubTab: (nextSub) => {
                  setErrorMsg('');
                  setTargetsSubTab(nextSub);
                },
                sshHosts,
                scanningSshHosts,
                runnerProbeResults,
                probingRunnerId,
                onDiscoverSshHosts: handleDiscoverSshHosts,
                onUpsertSshRunner: handleUpsertSshRunner,
                onProbeSshRunner: handleProbeSshRunner,
                onDeleteSshRunner: handleDeleteSshRunner,
                onUseRunnerForLaunch: (runnerId) => {
                  setLaunchRunnerId(runnerId);
                  setActiveTab('launch');
                },
                targetUrlInput,
                setTargetUrlInput,
                targetApiKeyInput,
                setTargetApiKeyInput,
                targetModelInput,
                setTargetModelInput,
                targetIdInput,
                setTargetIdInput,
                targetDisplayInput,
                setTargetDisplayInput,
                targetProtocolInput,
                setTargetProtocolInput,
                targetCredRefInput,
                setTargetCredRefInput,
                targetProbeRunnerId,
                setTargetProbeRunnerId,
                discoveredModels,
                setDiscoveredModels,
                discoveringModels,
                probeResults,
                probingTargetId,
                busy,
                onUpsertTarget: handleUpsertTarget,
                onDiscoverModels: handleDiscoverModels,
                onProbeTarget: handleProbeTarget,
                onDeleteTarget: handleDeleteTarget,
                onSelectCandidateForLaunch: (targetId) => {
                  setCandidateTargetId(targetId);
                  setActiveTab('launch');
                },
              })
            : h(SandboxView, {
                targets,
                pgType,
                setPgType,
                pgPrompt,
                setPgPrompt,
                pgResponse,
                setPgResponse,
                pgExpected,
                setPgExpected,
                pgRubric,
                setPgRubric,
                pgMinScore,
                setPgMinScore,
                pgJudgeTargetId,
                setPgJudgeTargetId,
                pgCodeLang,
                setPgCodeLang,
                pgResult,
                setPgResult,
                pgBusy,
                onRunGraderSandbox: runGraderSandbox,
              }),
  );
}

const NOOP_THEME_SUB = () => () => {};

function useHostTheme(themeApi) {
  return React.useSyncExternalStore(
    themeApi?.subscribe ?? NOOP_THEME_SUB,
    () => (themeApi?.getSnapshot?.() === 'dark' ? 'dark' : 'light'),
    () => 'light',
  );
}

function EvalWorkbenchRoot({ clientCtx, extensionContext }) {
  const i18n = useEvalLocale(clientCtx?.locale);
  const hostTheme = useHostTheme(clientCtx?.theme);
  return React.createElement(
    I18nContext.Provider,
    { value: i18n },
    React.createElement(
      EvalErrorBoundary,
      null,
      React.createElement(EvalWorkbenchPage, { clientCtx, extensionContext, hostTheme }),
    ),
  );
}

function EvalContextPanel({ clientCtx }) {
  const { locale, isZh } = useEvalLocale(clientCtx?.locale);
  const hostTheme = useHostTheme(clientCtx?.theme);
  const [summary, setSummary] = React.useState(null);
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const boot = await clientCtx.profile.services.query('eval.workbench.bootstrap', {
        runLimit: 5,
        caseLimit: 1,
      });
      setSummary(boot ?? null);
    } catch {
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [clientCtx]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const targets = Array.isArray(summary?.targets) ? summary.targets : [];
  const benchmarks = Array.isArray(summary?.benchmarks) ? summary.benchmarks : [];
  const runs = Array.isArray(summary?.runs) ? summary.runs : [];
  const openPage = (selection) => {
    try {
      homeNavigation.openRef('@wufangyong12138/eval-workbench#eval', selection);
    } catch {}
  };

  return h(
    'section',
    { className: 'agh-eval-side-panel', lang: locale, 'data-eval-theme': hostTheme },
    h(
      'div',
      { className: 'agh-eval-side-head' },
      h('h3', { className: 'agh-eval-side-title' }, glyph('sparkles', 15), isZh ? '模型评测概览' : 'Eval Overview'),
      h(
        'button',
        { type: 'button', className: 'agh-eval-side-btn', style: { flex: 'none', padding: '4px 8px' }, onClick: () => void load() },
        loading ? (isZh ? '刷新中…' : 'Loading…') : (isZh ? '刷新' : 'Refresh'),
      ),
    ),
    h(
      'div',
      { className: 'agh-eval-side-kpis' },
      h('div', { className: 'agh-eval-side-kpi' }, h('b', null, targets.length), h('span', null, isZh ? '模型' : 'Models')),
      h('div', { className: 'agh-eval-side-kpi' }, h('b', null, benchmarks.length), h('span', null, isZh ? '题集' : 'Suites')),
      h('div', { className: 'agh-eval-side-kpi' }, h('b', null, runs.length), h('span', null, isZh ? '近期评测' : 'Runs')),
    ),
    runs.length > 0
      ? h(
          'div',
          { className: 'agh-eval-side-list' },
          runs.slice(0, 4).map((run) =>
            h(
              'button',
              {
                key: run.runId,
                type: 'button',
                className: 'agh-eval-side-item',
                onClick: () => openPage({ tab: 'runs', runId: run.runId }),
              },
              h(
                'span',
                { className: 'agh-eval-side-item-meta' },
                h('strong', null, run.benchmarkId || run.benchmarkVersionId || run.runId),
                h('span', null, `${run.candidateTargetId || ''} · ${run.status || ''}`),
              ),
              typeof run.overallScore === 'number'
                ? h('span', { className: 'agh-eval-side-score' }, `${(run.overallScore * 100).toFixed(1)}%`)
                : null,
            ),
          ),
        )
      : h(
          'p',
          { className: 'agh-eval-side-empty' },
          isZh
            ? '暂无评测记录。可在当前对话中直接让助手评测模型，或打开工作台配置模型与题集。'
            : 'No runs yet. Ask the assistant in chat to run an eval, or open the workbench.',
        ),
    h(
      'div',
      { className: 'agh-eval-side-actions' },
      h(
        'button',
        { type: 'button', className: 'agh-eval-side-btn primary', onClick: () => openPage({ tab: 'runs' }) },
        isZh ? '打开评测工作台' : 'Open Eval Workbench',
      ),
      h(
        'button',
        { type: 'button', className: 'agh-eval-side-btn', onClick: () => openPage({ tab: 'launch' }) },
        isZh ? '发起评测' : 'Launch Eval',
      ),
    ),
  );
}

export function apply(ctx) {
  const disposers = [];
  try {
    if (ctx.locale?.register) {
      const disposeLocale = ctx.locale.register('@wufangyong12138/eval-workbench', {
        'zh-CN': {
          'eval.homeTitle': '模型评测',
          'eval.panelTitle': '模型评测',
        },
        en: {
          'eval.homeTitle': 'Eval Workbench',
          'eval.panelTitle': 'Eval Workbench',
        },
      });
      if (typeof disposeLocale === 'function') disposers.push(disposeLocale);
    }

    const disposeHome = ctx.homeEntries.register({
      id: 'eval',
      order: 40,
      placement: 'primary',
      icon: 'sparkles',
      titleKey: 'eval.homeTitle',
      component: ({ context } = {}) => React.createElement(EvalWorkbenchRoot, { clientCtx: ctx, extensionContext: context }),
    });
    if (typeof disposeHome === 'function') disposers.push(disposeHome);

    if (ctx.workbenchPanels?.register) {
      const disposePanel = ctx.workbenchPanels.register({
        id: 'eval-workbench-panel',
        edge: 'right',
        visibility: 'contextual',
        icon: 'sparkles',
        titleKey: 'eval.panelTitle',
        order: 100,
        when: (context) => Boolean(context?.data?.session?.id),
        component: () => React.createElement(EvalContextPanel, { clientCtx: ctx }),
      });
      if (typeof disposePanel === 'function') disposers.push(disposePanel);
    }

    return () => {
      for (const off of disposers.reverse()) {
        try {
          off();
        } catch {}
      }
    };
  } catch (err) {
    for (const off of disposers.reverse()) {
      try {
        off();
      } catch {}
    }
    if (typeof console !== 'undefined' && console.error) {
      console.error('[AGH Eval Plugin] apply() failed:', err);
    }
    throw err;
  }
}
