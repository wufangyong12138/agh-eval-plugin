import { Button } from '../components/shared/Button.jsx';
import { Dropdown } from '../components/shared/Dropdown.jsx';
import { Input } from '../components/shared/Input.jsx';
import {ModelReport} from '../components/model-report/ModelReport.jsx'
import {CaseEvidence} from '../components/cases/CaseEvidence.jsx'
import {Icon} from '../components/icons/Icon.js'
import {CaseSheet} from '../components/cases/CaseSheet.jsx'
import React from 'react';
import {
  computeLineDiff,
  evaluateReleaseGates,
  fmtMs,
  statusBadgeClass,
} from '../lib/stats.js';
import {
  buildHtmlReport,
  buildSftJsonlFromCases,
  copyText,
  downloadFile,
} from '../lib/exports.js';
import { formatCaseReason, useI18n } from '../lib/i18n.js';
import { RunHistory } from '../components/reports/RunHistory.jsx';
import { LeaderboardMatrix } from '../components/leaderboard/LeaderboardMatrix.js';
import { AgentTrajectoryTimeline } from '../components/cases/AgentTrajectoryTimeline.js';
import { ReportOverview } from '../components/reports/ReportOverview.js';
import { TextPreview } from '../components/shared/TextPreview.js';
import { ModelOutput } from '../components/shared/ModelOutput.jsx';
import { CaseTableSkeleton, ReportSkeleton } from '../components/shared/Skeleton.jsx';

export function ReportsView({monitor,progress,colors,watching,reportFailed,modelReport,historyPanel,
  runs,
  visibleRuns,
  historyBenchmarkIds,
  historyBenchmarkFilter,
  setHistoryBenchmarkFilter,
  historySearch,
  setHistorySearch,
  sparklineInfo,
  showLeaderboard,
  setShowLeaderboard,
  leaderboardRows,
  boardIncludeSmoke,
  setBoardIncludeSmoke,
  excludedSmoke,
  selectedRunId,
  onSelectRun,
  report,
  benchmarks,
  targets,
  gatePolicy,
  updateGatePolicy,
  memoryCard,
  tagSlices,
  tagFilter,
  setTagFilter,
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
  onLoadMoreCases,
  selectedCase,
  setSelectedCase,
  onCloseCase,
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
  onSubmitReview,
  onLoadRunDetails,
  onFilterCases,
  onRefreshAll,
  onInvokeEffect,
  onUseAsBaselineForAb,
  onQuickLaunch,
  onQuickStartSmoke,
  onCopyTriagePrompt,
  onTriageInChat,
  onTriageCaseInChat,
  onRerunFailed,
  onReconcile,
  onExportSft,
  onExportTraces,
  onExportCsv,
  onExportMarkdown,
  onExportCiGateJson,
  onInspectCase,
  onSendCaseToSandbox,
  onSwitchTab,
  notify,
}) {
  const { locale, t } = useI18n();
  const c = report?.candidate;
  const fb = c?.failureBreakdown ?? { model_wrong: 0, request_failed: 0, grader_error: 0, evidence_missing: 0 };
  const totalFail = fb.model_wrong + fb.request_failed + fb.grader_error + fb.evidence_missing;
  const ab = report?.abComparison;
  const tax = report?.analytics?.taxonomy;
  const truncatedCount = tax?.truncated ?? (casesPage?.items ?? []).filter((it) => Boolean(it.truncationFlag)).length;
  const extractorSuspectCount = tax?.extractorSuspect ?? (casesPage?.items ?? []).filter((it) => Boolean(it.extractorSuspect)).length;
  const wrongAnswerCount = tax?.wrongAnswer ?? fb.model_wrong ?? 0;
  const infraErrorCount = tax?.infraError ?? ((fb.request_failed ?? 0) + (fb.grader_error ?? 0));

  const formatVerdictLabel = (v) =>
    v === 'pass' ? t('cases.verdictPass') : v === 'fail' ? t('cases.verdictFail') : v === 'error' ? t('cases.verdictError') : v ?? '—';

  // Interactive failure-taxonomy filter pills (hide zero-count technical buckets)
  const quickFilters = [
    ['all', `${t('filter.all')} (${c?.totalCases ?? casesPage?.totalMatching ?? 0})`],
    ...(totalFail > 0 ? [['failed', `${t('filter.failed')} (${totalFail})`]] : []),
    ...(truncatedCount > 0 ? [['truncated', `${t('filter.truncated')} (${truncatedCount})`]] : []),
    ...(extractorSuspectCount > 0 ? [['extractor_suspect', `${t('filter.extractor_suspect')} (${extractorSuspectCount})`]] : []),
    ...(wrongAnswerCount > 0 ? [['model_wrong', `${t('filter.model_wrong')} (${wrongAnswerCount})`]] : []),
    ...(infraErrorCount > 0 ? [['infra_error', `${t('filter.infra_error')} (${infraErrorCount})`]] : []),
    ...(ab
      ? [
          ['regression', `${t('filter.regression')} (${ab.losses ?? 0})`],
          ['improved', `${t('filter.improved')} (${ab.wins ?? 0})`],
        ]
      : []),
    ...((report?.flakyCaseIds?.length ?? 0) > 0 ? [['flaky', `${t('filter.flaky')} (${report.flakyCaseIds.length})`]] : []),
  ];

  const readyCount=targets.filter(m=>m.status==='ready').length
  const onboardingSteps = [
    {
      step: t('runs.step1Title'),
      done: readyCount > 0,
      detail: readyCount > 0 ? t('runs.step1Done', { n: readyCount }) : t('runs.step1Todo'),
      tab: 'targets',
    },
    {
      step: t('runs.step2Title'),
      done: benchmarks.length > 0,
      detail: benchmarks.length > 0 ? t('runs.step2Done', { n: benchmarks.length }) : t('runs.step2Todo'),
      tab: 'benchmarks',
    },
    {
      step: t('runs.step3Title'),
      done: runs.length > 0,
      detail: runs.length > 0 ? t('runs.step3Done', { n: runs.length }) : t('runs.step3Todo'),
      tab: 'launch',
    },
  ];

  const clearHistory = historySearch.trim() || historyBenchmarkFilter !== 'all'
    ? () => { setHistorySearch(''); setHistoryBenchmarkFilter('all'); }
    : undefined;
  const showHistory = runs.length > 0 && historyPanel.open;

  return (
    <div className="ev-report-body" data-docked={showHistory && historyPanel.docked}>
      {showHistory && <RunHistory
        panel={historyPanel}
        progress={progress} colors={colors}
        busy={busy}
        runs={visibleRuns}
        total={runs.length}
        activeId={showLeaderboard || modelReport ? null : selectedRunId}
        benchmarkIds={historyBenchmarkIds}
        benchmark={historyBenchmarkFilter}
        setBenchmark={setHistoryBenchmarkFilter}
        search={historySearch}
        setSearch={setHistorySearch}
        trend={sparklineInfo}
        onClear={clearHistory}
        onNew={() => onSwitchTab('launch')}
        onSelect={onSelectRun}
      />}
      <div className="ev-report-main">
        {monitor}
        {modelReport ? (
          <ModelReport {...modelReport} runs={runs} targets={targets} report={report} onRun={id=>{
            onSelectRun(id)
            const panel=document.querySelector('.agh-eval-studio')?.parentElement
            if(panel?.classList.contains('home-page-host'))panel.scrollTop=0
          }} onLaunch={()=>onSwitchTab('launch')}/>
        ) : showLeaderboard ? (
          <LeaderboardMatrix
            leaderboardRows={leaderboardRows}
            targets={targets}
            historyBenchmarkFilter={historyBenchmarkFilter}
            includeSmoke={boardIncludeSmoke}
            excludedSmoke={excludedSmoke}
            onToggleSmoke={() => setBoardIncludeSmoke((v) => !v)}
            onLaunch={() => onSwitchTab('launch')}
            onClearFilters={historyBenchmarkFilter !== 'all' ? () => setHistoryBenchmarkFilter('all') : undefined}
            onClose={() => setShowLeaderboard(false)}
            onSelectRun={onSelectRun}
          />
        ) : watching || (monitor && !selectedRunId) ? null : !report && selectedRunId && reportFailed ? (
          <Button icon="refresh-cw" onClick={() => onSelectRun(selectedRunId)}>
            {locale === 'zh-CN' ? '重新加载报告' : 'Retry loading report'}
          </Button>
        ) : loadingReport || (!report && selectedRunId) ? (
          <ReportSkeleton />
        ) : !report ? (
          <div className="ev-card ev-setup">
            <div className="ev-setup-glyph"><Icon name="chart-no-axes-combined" size={24}/></div><div className="ev-setup-title">
              {runs.length === 0 ? t('runs.onboardTitleEmpty') : t('runs.onboardTitleSelect')}
            </div>
            <div style={{ fontSize: '12.5px', color: 'var(--ev-muted)', marginBottom: '18px' }}>
              {t('runs.onboardDesc')}
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: '10px',
                marginBottom: '18px',
              }}
            >
              {onboardingSteps.map((s) => (
                <Button
                  key={s.tab}
                  className="ev-step"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: '4px',
                    padding: '12px',
                    textAlign: 'left',
                    whiteSpace: 'normal',
                  }}
                  onClick={() => onSwitchTab(s.tab)}
                >
                  <Icon name={s.done?'circle-check':{targets:'box',benchmarks:'layers',launch:'circle-play'}[s.tab]} size={18}/>
                  <div style={{ fontSize: '12.5px', fontWeight: 600, color: s.done ? 'var(--ev-ok)' : 'var(--ev-text)' }}>
                    {s.step}
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--ev-muted)', lineHeight: 1.4 }}>{s.detail}</div>
                </Button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <Button
                size="sm" icon="copy"
                onClick={async () => {
                  const prompt = t('runs.zeroPromptText');
                  const ok = await copyText(prompt);
                  notify(ok ? t('runs.zeroPromptCopied') : prompt, 'ok');
                }}
              >
                {t('runs.copyZeroPrompt')}
              </Button>
              {readyCount > 0 && benchmarks.length > 0 && runs.length === 0 && onQuickStartSmoke ? (
                <>
                  <Button
                    icon="play"
                    variant="primary"
                    size="sm"
                    loading={busy}
                    onClick={() => void onQuickStartSmoke()}
                  >
                    {t('quickstart.ctaSmoke')}
                  </Button>
                  <Button endIcon="arrow-right" size="sm" onClick={() => onSwitchTab('launch')}>
                    {t('runs.goToLaunch')}
                  </Button>
                </>
              ) : (
                <Button endIcon="arrow-right" variant="primary" size="sm" onClick={()=>onSwitchTab(!readyCount?'targets':!benchmarks.length?'benchmarks':'launch')}>
                  {!readyCount?(locale==='zh-CN'?'连接模型':'Connect a model'):!benchmarks.length?(locale==='zh-CN'?'添加题集':'Add a benchmark'):t('runs.goToLaunch')}
                </Button>
              )}
            </div>
          </div>
        ) : (
          <>
            <ReportOverview
              report={report}
              runs={runs}
              benchmarks={benchmarks}
              casesItems={casesPage?.items ?? []}
              gatePolicy={gatePolicy}
              onUpdateGatePolicy={updateGatePolicy}
              memoryCard={memoryCard}
              tagSlices={tagSlices}
              tagFilter={tagFilter}
              onSelectTag={setTagFilter}
              targets={targets}
              querySavedReport={querySavedReport}
              busy={busy}
              onQuickLaunch={onQuickLaunch}
              onUseAsBaselineForAb={onUseAsBaselineForAb}
              onExportHtml={() => {
                const gateRes = evaluateReleaseGates(report, gatePolicy, locale);
                const html = buildHtmlReport(report, casesPage?.items ?? [], gateRes, locale);
                downloadFile(`${report.runId}-report.html`, html, 'text/html;charset=utf-8');
                notify(t('notify.exportedHtml', { file: `${report.runId}-report.html` }), 'ok');
              }}
              onCopyLink={async () => {
                const shareUrl = `${window.location.origin}/?page=eval&tab=runs&view=${encodeURIComponent(report.runId)}`;
                await copyText(shareUrl);
                notify(t('notify.copiedLink', { runId: report.runId }), 'ok');
              }}
              onCopyTriagePrompt={() => void onCopyTriagePrompt()}
              onTriageInChat={onTriageInChat ? () => void onTriageInChat() : undefined}
              onRegrade={async () => {
                const out = await onInvokeEffect('eval.run.regrade', { runId: report.runId });
                if (!out) return;
                notify(t('notify.regradeDone'), 'ok');
                await onLoadRunDetails(report.runId, filter, tagFilter);
              }}
              onRerunFailed={() => void onRerunFailed()}
              onExportSft={onExportSft}
              onExportTraces={() => void onExportTraces()}
              onExportCsv={onExportCsv}
              onExportMarkdown={onExportMarkdown}
              onExportCiGateJson={onExportCiGateJson}
              onReconcile={(policy) => void onReconcile(report.runId, policy)}
              reviewDecision={reviewDecision}
              setReviewDecision={setReviewDecision}
              reviewerName={reviewerName}
              setReviewerName={setReviewerName}
              reviewComment={reviewComment}
              setReviewComment={setReviewComment}
              onSubmitReview={() => void onSubmitReview()}
            />

            {/* Card 2: Case Table & Side-by-Side Diff Inspector Drawer */}
            <div className="ev-card ev-explorer">
              <div className="ev-card-head" style={{ flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <h3 className="ev-card-title">{locale==='zh-CN'?'用例':'Test cases'}</h3>
                  {quickFilters.map(([k, label]) => (
                    <Button
                      key={k}
                      variant="chip" aria-pressed={filter === k}
                      onClick={() => {
                        setOnlyExtractorSuspects(false);
                        setFilter(k);
                        if (onFilterCases) void onFilterCases(report.runId, k, tagFilter);
                        else void onLoadRunDetails(report.runId, k, tagFilter);
                      }}
                    >
                      {label}
                    </Button>
                  ))}
                  {tagFilter ? (
                    <Button variant="chip" aria-pressed={true} icon="x" onClick={() => setTagFilter('')}>
                      {t('cases.tagChip', { tag: tagFilter })}
                    </Button>
                  ) : null}
                </div>
                <div className="ev-case-tools">
                  <Dropdown aria-label={locale === 'zh-CN' ? '排序' : 'Sort cases'}
                    value={sortBy} onValueChange={setSortBy} options={[
                      { value: 'default', label: t('cases.sortDefault') },
                      { value: 'score_asc', label: t('cases.sortScoreAsc') },
                      { value: 'latency_desc', label: t('cases.sortLatencyDesc') },
                    ]}/>
                  <label className="ev-find"><Icon name="search" size={15}/><Input type="search" aria-label={t('cases.searchPh')}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t('cases.searchPh')}
                  /></label>
                </div>
              </div>

              {loadingCases ? (
                <CaseTableSkeleton rows={5} />
              ) : filteredItems.length === 0 ? (
                <div style={{ padding: '28px', textAlign: 'center', color: 'var(--ev-muted)', fontSize: '13px' }}>
                  {t('cases.noMatch')}
                </div>
              ) : (
                <div className="ev-case-scroll">
                  <table className="ev-table">
                    <thead>
                      <tr>
                        <th>{t('cases.colCaseId')}</th>
                        <th>{t('cases.colVerdict')}</th>
                        {report.compareMode === 'ab' ? <th>{t('cases.colAbChange')}</th> : null}
                        <th>{t('cases.colOutputReason')}</th>
                        <th style={{ textAlign: 'right' }}>{t('cases.colLatencyDetail')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredItems.map((item) => (
                        <tr
                          key={item.caseId}
                          className="ev-row-clickable"
                          style={selectedCase?.caseId === item.caseId ? { background: 'var(--ev-subtle)' } : undefined}
                          onClick={() => void onInspectCase(item)}
                        >
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <div className="ev-mono" style={{ fontWeight: 600 }}>
                              {item.caseId}
                            </div>
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <span className={`ev-badge ${statusBadgeClass(item.verdict)}`}>
                              <Icon name={item.verdict==='pass'?'circle-check':item.verdict==='fail'?'circle-x':'circle-alert'} size={13}/>{item.verdict === 'pass'
                                ? t('cases.verdictPass')
                                : item.verdict === 'fail'
                                  ? t('cases.verdictFail')
                                  : t('cases.verdictError')}
                            </span>
                            {item.truncationFlag ? (
                              <div style={{ marginTop: '3px' }}>
                                <span className="ev-badge warn">{t('cases.badgeTrunc')}</span>
                              </div>
                            ) : null}
                            {item.extractorSuspect ? (
                              <div style={{ marginTop: '3px' }}>
                                <span className="ev-badge error">{t('cases.badgeExtractor')}</span>
                              </div>
                            ) : null}
                          </td>
                          {report.compareMode === 'ab' ? (
                            <td style={{ whiteSpace: 'nowrap', fontSize: '12px' }}>
                              {item.abStatus === 'improved' ? (
                                <span style={{ color: 'var(--ev-ok)', fontWeight: 600 }}>{t('cases.abImproved')}</span>
                              ) : item.abStatus === 'regressed' ? (
                                <span style={{ color: 'var(--ev-danger)', fontWeight: 600 }}>{t('cases.abRegressed')}</span>
                              ) : (
                                <span style={{ color: 'var(--ev-faint)' }}>{t('cases.abTied')}</span>
                              )}
                            </td>
                          ) : null}
                          <td style={{ maxWidth: '480px' }}>
                            {item.responsePreview ? (
                              <ModelOutput text={item.responsePreview} compact clampLines={2} truncated={Boolean(item.truncationFlag)} emptyLabel="—" />
                            ) : (
                              <span style={{ color: 'var(--ev-faint)' }}>—</span>
                            )}
                            {item.verdict !== 'pass' ? (
                              <div
                                style={{ fontSize: '11.5px', color: 'var(--ev-muted)', marginTop: '2px' }}
                                title={item.reason}
                              >
                                {formatCaseReason(item.reason, locale)}
                              </div>
                            ) : null}
                          </td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {item.latencyMs ? (
                              <span className="ev-mono" style={{ color: 'var(--ev-faint)', marginRight: '8px' }}>
                                {fmtMs(item.latencyMs)}
                              </span>
                            ) : null}
                            <Button endIcon="chevron-right"
                              variant="ghost" size="sm" className="ev-case-link"
                              onClick={(e) => {
                                e.stopPropagation();
                                void onInspectCase(item);
                              }}
                            >
                              {selectedCase?.caseId === item.caseId ? t('cases.btnExpanded') : t('cases.btnDetail')}</Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {casesPage?.hasMore ? (
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: '14px' }}>
                  <Button size="sm" loading={loadingMoreCases} onClick={() => void onLoadMoreCases()}>
                    {loadingMoreCases
                      ? t('cases.loadingMore')
                      : t('cases.loadMore', {
                          shown: casesPage.items?.length ?? 0,
                          total: casesPage.totalMatching ?? 0,
                        })}
                  </Button>
                </div>
              ) : null}

              {/* Side-by-Side Case Inspector Drawer */}
              {selectedCase ? (
                <CaseSheet onClose={() => (onCloseCase ? onCloseCase() : setSelectedCase(null))} caseId={selectedCase.caseId}>
                  <div className="ev-card-head" style={{ flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <h4 className="ev-card-title">
                        {selectedCaseIdx >= 0
                          ? t('drawer.title', {
                              caseId: selectedCase.caseId,
                              idx: selectedCaseIdx + 1,
                              total: filteredItems.length,
                            })
                          : t('drawer.titleSingle', { caseId: selectedCase.caseId })}
                      </h4>
                      {selectedCase.truncationFlag ? (
                        <span className="ev-badge warn">{t('cases.badgeTrunc')}</span>
                      ) : null}
                      {selectedCase.extractorSuspect ? (
                        <span className="ev-badge error">{t('cases.badgeExtractor')}</span>
                      ) : null}
                    </div>
                    <div className="ev-inspector-actions">
                      <Button icon="chevron-right" className="ev-inspector-prev" size="sm"
                        disabled={selectedCaseIdx <= 0}
                        onClick={() => void onInspectCase(filteredItems[selectedCaseIdx - 1])}
                      >
                        {t('drawer.prev')}
                      </Button>
                      <Button
                        className="ev-inspector-next" size="sm" endIcon="chevron-right"
                        disabled={selectedCaseIdx < 0 || selectedCaseIdx >= filteredItems.length - 1}
                        onClick={() => void onInspectCase(filteredItems[selectedCaseIdx + 1])}
                      >
                        {t('drawer.next')}
                      </Button>
                      <Button
                        variant="primary" size="sm" icon="flask-conical" className="ev-inspector-send"
                        onClick={() => onSendCaseToSandbox(selectedCase)}
                      >
                        {t('drawer.sendSandbox')}
                      </Button>
                      <Button
                        size="sm" icon="link" className="ev-inspector-link"
                        onClick={async () => {
                          const caseUrl = `${window.location.origin}/?page=eval&tab=runs&view=${encodeURIComponent(report.runId)}/${encodeURIComponent(selectedCase.caseId)}`;
                          const ok = await copyText(caseUrl);
                          notify(ok ? t('drawer.copiedCaseLink', { caseId: selectedCase.caseId }) : caseUrl, 'ok');
                        }}
                      >
                        {t('drawer.copyLink')}
                      </Button>
                      {onTriageCaseInChat ? (
                        <Button
                          size="sm" icon="sparkles" className="ev-inspector-chat"
                          onClick={() => void onTriageCaseInChat(selectedCase)}
                        >
                          {t('drawer.askChat')}
                        </Button>
                      ) : null}
                      <Button
                        size="sm" icon="copy" className="ev-inspector-copy"
                        onClick={async () => {
                          const sample = buildSftJsonlFromCases([selectedCase], false);
                          if (sample) {
                            await copyText(sample);
                            notify(t('drawer.copiedSft', { caseId: selectedCase.caseId }), 'ok');
                          } else {
                            notify(t('notify.noSftCases'), 'info');
                          }
                        }}
                      >
                        {t('drawer.copyJson')}
                      </Button>
                      <Button icon="x" size="sm" className="ev-inspector-close"
                        aria-label={t('common.close')} onClick={() => (onCloseCase ? onCloseCase() : setSelectedCase(null))} />
                    </div>
                  </div>

                  {selectedCase.promptPreview ? (
                    <div
                      style={{
                        marginBottom: '12px',
                        padding: '12px 14px',
                        borderRadius: '8px',
                        background: 'var(--ev-subtle)',
                        fontSize: '12.5px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, color: 'var(--ev-muted)', marginBottom: '3px' }}>
                          {t('drawer.promptLabel')}
                        </div>
                        <TextPreview key={`prompt:${selectedCase.caseId}`} text={selectedCase.promptPreview} clampLines={3} maxChars={220} />
                      </div>
                      {selectedCase.expectedReference !== null && selectedCase.expectedReference !== undefined ? (
                        <div style={{ paddingTop: '6px', borderTop: '1px solid var(--ev-border)' }}>
                          <div style={{ fontWeight: 600, color: 'var(--ev-muted)', marginBottom: '3px' }}>
                            {t('drawer.expectedLabel')}
                          </div>
                          <TextPreview key={`expected:${selectedCase.caseId}`} text={selectedCase.expectedReference} clampLines={2} maxChars={140} mono />
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <AgentTrajectoryTimeline responsePreview={selectedCase.responsePreview} />

                  {report.compareMode === 'ab' ? (
                    <div style={{ marginBottom: '12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                        <span className="ev-label" style={{ marginBottom: 0 }}>
                          {t('drawer.abCompareLabel')}
                        </span>
                        <div style={{ display: 'flex', gap: '5px' }}>
                          <Button
                            variant="chip" aria-pressed={diffMode === 'side'}
                            onClick={() => setDiffMode('side')}
                          >
                            {t('drawer.diffSide')}
                          </Button>
                          <Button
                            variant="chip" aria-pressed={diffMode === 'unified'}
                            onClick={() => setDiffMode('unified')}
                          >
                            {t('drawer.diffUnified')}
                          </Button>
                        </div>
                      </div>
                      {diffMode === 'unified' ? (
                        <div className="ev-pre" style={{ padding: '8px' }}>
                          {computeLineDiff(selectedCase.baselineResponsePreview, selectedCase.responsePreview).map((ln, idx) => (
                            <div key={idx} className={`ev-diff-line ${ln.type}`}>
                              {`${ln.type === 'del' ? '- ' : ln.type === 'add' ? '+ ' : '  '}${ln.text}`}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="ev-diff-grid" style={{ marginBottom: 0 }}>
                          <div className="ev-diff-box base">
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                marginBottom: '4px',
                                fontSize: '12px',
                              }}
                            >
                              <strong>{t('drawer.baselinePrefix', { name: report.baseline?.displayName ?? 'baseline' })}</strong>
                              <span className={`ev-badge ${statusBadgeClass(selectedCase.baselineVerdict)}`}>
                                {`${formatVerdictLabel(selectedCase.baselineVerdict)} · ${selectedCase.baselineScore ?? '—'}`}
                              </span>
                            </div>
                            <ModelOutput
                              text={selectedCase.baselineResponsePreview}
                              emptyLabel={t('common.emptyResponse')}
                            />
                          </div>
                          <div className="ev-diff-box cand">
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                marginBottom: '4px',
                                fontSize: '12px',
                              }}
                            >
                              <strong>{t('drawer.candidatePrefix', { name: report.candidate.displayName })}</strong>
                              <span className={`ev-badge ${statusBadgeClass(selectedCase.verdict)}`}>
                                {`${formatVerdictLabel(selectedCase.verdict)} · ${selectedCase.score}`}
                              </span>
                            </div>
                            <ModelOutput
                              text={selectedCase.responsePreview}
                              truncated={Boolean(selectedCase.truncationFlag)}
                              emptyLabel={t('common.emptyResponse')}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  ) : null}

                  <CaseEvidence key={selectedCase.caseId} row={selectedCase} trace={selectedTrace} paired={report.compareMode === "ab"}/>
                </CaseSheet>
              ) : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
