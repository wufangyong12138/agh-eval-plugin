import { Button } from '../components/shared/Button.jsx';
import { Dropdown } from '../components/shared/Dropdown.jsx';
import { NumberInput, TextArea } from '../components/shared/Input.jsx';
import { Icon } from '../components/icons/Icon.js';
import React from 'react';
import { lookupLabel, useI18n } from '../lib/i18n.js';

export const LAUNCH_PRESETS = [
  {
    id: 'deterministic',
    icon: 'target',
    temperature: '0',
    maxTokens: '1024',
    timeoutMs: '60000',
    concurrency: '4',
    trialsPerCase: '1',
    disableThinking: false,
  },
  {
    id: 'reasoning8k',
    icon: 'sparkles',
    temperature: '0',
    maxTokens: '8192',
    timeoutMs: '180000',
    concurrency: '2',
    trialsPerCase: '1',
    disableThinking: false,
  },
  {
    id: 'codeSandbox',
    icon: 'code-xml',
    temperature: '0',
    maxTokens: '2048',
    timeoutMs: '120000',
    concurrency: '2',
    trialsPerCase: '1',
    disableThinking: false,
  },
  {
    id: 'stabilityK3',
    icon: 'repeat',
    temperature: '0.2',
    maxTokens: '2048',
    timeoutMs: '90000',
    concurrency: '4',
    trialsPerCase: '3',
    disableThinking: false,
  },
];

const MAX_MATRIX_CELLS = 12;

export function LaunchView({
  benchmarks,
  targets,
  runners = [],
  launchRunnerId = 'local',
  setLaunchRunnerId,
  onOpenSshRunners,
  launchMode = 'single',
  setLaunchMode,
  matrixBenchmarkIds = [],
  setMatrixBenchmarkIds,
  matrixTargetIds = [],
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
  onLaunchRun,
  onLaunchMatrix,
  onSwitchTab,
}) {
  const { t, isEn } = useI18n();
  const isMatrix = launchMode === 'matrix';

  const selectedBm = benchmarks.find((b) => b.versionId === benchmarkVersionId);
  const kTrials = Math.min(5, Math.max(1, Number(trialsPerCase) || 1));
  const clampedSmokeLimit = Math.min(10, Math.max(1, Number(smokeLimit) || 6));
  const estCases = Math.min(selectedBm?.caseCount ?? 0, clampedSmokeLimit);
  const estFullReqs = (selectedBm?.caseCount ?? 0) * (baselineTargetId ? 2 : 1) * kTrials;
  const estSmokeReqs = estCases * (baselineTargetId ? 2 : 1) * kTrials;

  // Matrix selection derived metrics
  const validMatrixBmIds = React.useMemo(
    () => matrixBenchmarkIds.filter((id) => benchmarks.some((b) => b.versionId === id)),
    [matrixBenchmarkIds, benchmarks],
  );
  const validMatrixTargetIds = React.useMemo(
    () => matrixTargetIds.filter((id) => targets.some((x) => x.targetId === id)),
    [matrixTargetIds, targets],
  );
  const matrixSelectedBms = benchmarks.filter((b) => validMatrixBmIds.includes(b.versionId));
  const matrixCellCount = validMatrixBmIds.length * validMatrixTargetIds.length;
  const matrixTooLarge = matrixCellCount > MAX_MATRIX_CELLS;
  const matrixSmokeReqs =
    matrixSelectedBms.reduce((acc, b) => acc + Math.min(b.caseCount ?? 0, clampedSmokeLimit), 0) *
    validMatrixTargetIds.length *
    kTrials;
  const matrixFullReqs =
    matrixSelectedBms.reduce((acc, b) => acc + (b.caseCount ?? 0), 0) *
    validMatrixTargetIds.length *
    kTrials;

  const defaultGrader = selectedBm?.manifest?.defaultGrader;
  const usesJudge =
    !isMatrix &&
    (defaultGrader?.type === 'llm_rubric' ||
      (defaultGrader?.type === 'composite' &&
        Array.isArray(defaultGrader.assertions) &&
        defaultGrader.assertions.some((a) => a?.grader?.type === 'llm_rubric')));
  const judgeCandidates = usesJudge
    ? targets.filter(
        (tItem) => tItem.status === 'ready' && tItem.targetId !== candidateTargetId && tItem.targetId !== baselineTargetId,
      )
    : [];

  const candidateTarget = targets.find((x) => x.targetId === candidateTargetId);
  const isManaged =
    candidateTarget &&
    (candidateTarget.targetId.startsWith('agh-') || (candidateTarget.endpoint?.baseUrl ?? '').includes('/deployments/'));

  const word = (en, zh) => (isEn ? en : zh);
  const unavailable = isMatrix
    ? busy || matrixCellCount === 0 || matrixTooLarge
    : busy || !benchmarkVersionId || !candidateTargetId;
  const reqCount = (n) => word(`${n.toLocaleString()} ${n === 1 ? 'request' : 'requests'}`, `${n.toLocaleString()} 次请求`);

  const versions = new Map();
  for (const b of benchmarks) versions.set(b.benchmarkId, (versions.get(b.benchmarkId) || 0) + 1);
  const snapshots = benchmarks.map((b) => {
    const name = (b.name || b.benchmarkId || '').replace(/\s*·\s*(\d+)\s*(?:题|cases?)\s*$/i, (suffix, count) =>
      Number(count) === b.caseCount ? '' : suffix,
    );
    const cases = Number.isFinite(b.caseCount) ? b.caseCount.toLocaleString() : '—';
    const version = versions.get(b.benchmarkId) > 1 ? ' · ' + b.versionId.slice(-10) : '';
    return {
      value: b.versionId,
      shortName: name + version,
      caseText: cases + word(b.caseCount === 1 ? ' case' : ' cases', ' 题'),
      label: name + ' · ' + cases + word(b.caseCount === 1 ? ' case' : ' cases', ' 题') + version,
      detail: b.benchmarkId !== name ? b.benchmarkId : '',
    };
  });
  const targetOptions = targets.map((item) => ({
    value: item.targetId,
    label: item.displayName || item.targetId,
    ready: item.status === 'ready',
    detail: item.status === 'ready' ? word('Ready', '就绪') : word('Unavailable', '不可用'),
  }));

  const judgeAvailable = judgeCandidates.some((item) => item.targetId === launchJudgeTargetId);
  React.useEffect(() => {
    if (launchJudgeTargetId && !judgeAvailable) setLaunchJudgeTargetId('');
  }, [launchJudgeTargetId, judgeAvailable, setLaunchJudgeTargetId]);
  const optional = <span className="ev-launch-optional">{word('Optional', '可选')}</span>;

  const selectedRunner = React.useMemo(
    () => (launchRunnerId && launchRunnerId !== 'local' ? runners.find((r) => r.runnerId === launchRunnerId) : null),
    [launchRunnerId, runners],
  );
  const runnerOptions = React.useMemo(() => {
    const opts = [
      { value: 'local', label: t('ssh.computeLocal'), detail: t('ssh.computeLocalDetail') },
    ];
    for (const r of runners) {
      const p = r.lastProbe;
      const specBits = [];
      if (r.status === 'ready') specBits.push(word('Ready', '就绪'));
      else specBits.push(word('Unavailable', '不可用'));
      if (p?.ok && p.gpu) specBits.push(p.gpu);
      else if (p?.ok && p.cpus) specBits.push(t('ssh.specCpu', { n: p.cpus }));
      if (p?.ok && p.pythonVersion) specBits.push(`Py ${p.pythonVersion}`);
      else if (p?.ok && p.nodeVersion) specBits.push(`Node ${p.nodeVersion}`);
      const kindTag = r.kind === 'http' ? 'HTTP' : 'SSH';
      opts.push({
        value: r.runnerId,
        label: `${r.displayName || r.host} (${kindTag})`,
        detail: specBits.join(' · '),
      });
    }
    return opts;
  }, [runners, t, isEn]);

  const activePresetId = React.useMemo(() => {
    const tNum = Number(temperature);
    const mtNum = Number(maxTokens);
    const toNum = Number(timeoutMs);
    const cNum = Number(concurrency);
    const kNum = Number(trialsPerCase);
    const match = LAUNCH_PRESETS.find(
      (p) =>
        tNum === Number(p.temperature) &&
        mtNum === Number(p.maxTokens) &&
        toNum === Number(p.timeoutMs) &&
        cNum === Number(p.concurrency) &&
        kNum === Number(p.trialsPerCase) &&
        Boolean(disableThinking) === Boolean(p.disableThinking),
    );
    return match?.id ?? '';
  }, [temperature, maxTokens, timeoutMs, concurrency, trialsPerCase, disableThinking]);

  const applyPreset = (preset) => {
    setTemperature(preset.temperature);
    setMaxTokens(preset.maxTokens);
    setTimeoutMs(preset.timeoutMs);
    setConcurrency(preset.concurrency);
    setTrialsPerCase(preset.trialsPerCase);
    setDisableThinking(Boolean(preset.disableThinking));
  };

  const toggleMatrixBm = (versionId) => {
    setMatrixBenchmarkIds?.((prev) =>
      prev.includes(versionId) ? prev.filter((id) => id !== versionId) : [...prev, versionId],
    );
  };

  const toggleMatrixTarget = (targetId) => {
    setMatrixTargetIds?.((prev) =>
      prev.includes(targetId) ? prev.filter((id) => id !== targetId) : [...prev, targetId],
    );
  };

  const switchMode = (nextMode) => {
    setLaunchMode?.(nextMode);
    if (nextMode === 'matrix') {
      if (validMatrixBmIds.length === 0 && benchmarks.length > 0) {
        setMatrixBenchmarkIds?.(
          benchmarkVersionId ? [benchmarkVersionId] : benchmarks.slice(0, 2).map((b) => b.versionId),
        );
      }
      if (validMatrixTargetIds.length === 0 && targets.length > 0) {
        const ready = targets.filter((x) => x.status === 'ready').map((x) => x.targetId);
        const seedTargets = ready.length > 0 ? ready.slice(0, 3) : targets.slice(0, 2).map((x) => x.targetId);
        setMatrixTargetIds?.(seedTargets);
      }
    }
  };

  return (
    <div className="ev-launch">
      <div className="ev-launch-fields">
        <section className="ev-card">
          <div className="ev-launch-card-head">
            <h3 className="ev-card-title">
              <Icon name={isMatrix ? 'layout-grid' : 'layers'} size={17} />
              {word('Evaluation setup', '评测配置')}
            </h3>
            <div className="ev-launch-mode-switch" role="group" aria-label={t('launch.modeSwitchAria')}>
              <Button
                variant="chip"
                size="sm"
                icon="play"
                aria-pressed={!isMatrix}
                onClick={() => switchMode('single')}
              >
                {t('launch.modeSingle')}
              </Button>
              <Button
                variant="chip"
                size="sm"
                icon="layout-grid"
                aria-pressed={isMatrix}
                onClick={() => switchMode('matrix')}
              >
                {t('launch.modeMatrix')}
              </Button>
            </div>
          </div>

          {!isMatrix ? (
            <>
              <Dropdown
                label={word('Benchmark snapshot', '题集快照')}
                options={snapshots}
                value={benchmarkVersionId}
                onValueChange={setBenchmarkVersionId}
                placeholder={word('Select a benchmark', '选择题集')}
              />
              {selectedBm && (
                <div className="ev-launch-meta">
                  <span>{lookupLabel(t, 'evalMode', selectedBm.evalMode)}</span>
                  <span>
                    {word('Grader', '评分器')} <code>{defaultGrader?.type || 'exact_match'}</code>
                  </span>
                </div>
              )}
              <div className="ev-launch-pair">
                <Dropdown
                  label={word('Candidate model', '待测模型')}
                  value={candidateTargetId}
                  options={targetOptions}
                  onValueChange={setCandidateTargetId}
                  placeholder={word('Select a model', '选择模型')}
                />
                <Dropdown
                  label={word('Baseline model', '基线模型')}
                  labelSuffix={optional}
                  value={baselineTargetId}
                  onValueChange={setBaselineTargetId}
                  disabled={!targets.length}
                  options={[{ value: '', label: word('No baseline', '不设基线') }, ...targetOptions]}
                />
              </div>
              {baselineTargetId && candidateTargetId === baselineTargetId ? (
                <div className="ev-banner warn" role="alert">
                  <span>{t('launch.sameTargetWarn')}</span>
                  <Button size="sm" onClick={() => setBaselineTargetId('')}>
                    {t('launch.clearBaseline')}
                  </Button>
                </div>
              ) : (
                <p className="ev-launch-note">
                  {word('Select a baseline to run a blind, paired A/B evaluation.', '选择基线模型以进行交错盲测 A/B 对比。')}
                </p>
              )}
              {usesJudge && (
                <Dropdown
                  label={word('Independent judge model', '独立裁判模型')}
                  value={judgeAvailable ? launchJudgeTargetId : ''}
                  onValueChange={setLaunchJudgeTargetId}
                  options={[
                    {
                      value: '',
                      label: judgeCandidates.length
                        ? word('Auto-select judge', '自动选择裁判')
                        : word('No judge available', '暂无可用裁判'),
                      detail: judgeCandidates.length
                        ? t('launch.autoJudge', { n: judgeCandidates.length })
                        : t('launch.noJudge'),
                    },
                    ...judgeCandidates.map((item) => ({
                      value: item.targetId,
                      label: item.displayName || item.targetId,
                      detail: item.targetId,
                    })),
                  ]}
                />
              )}
            </>
          ) : (
            <div className="ev-matrix-config">
              <p className="ev-launch-note" style={{ marginTop: 0 }}>
                {t('launch.matrixDesc')}
              </p>

              <div className="ev-matrix-section">
                <div className="ev-matrix-section-head">
                  <span className="ev-label" style={{ margin: 0 }}>
                    {t('launch.matrixBenchmarksLabel', { n: validMatrixBmIds.length })}
                  </span>
                  <div className="ev-matrix-quick">
                    <Button
                      variant="plain"
                      size="sm"
                      disabled={!benchmarks.length}
                      onClick={() => setMatrixBenchmarkIds?.(benchmarks.map((b) => b.versionId))}
                    >
                      {t('launch.selectAll')}
                    </Button>
                    <Button
                      variant="plain"
                      size="sm"
                      disabled={!validMatrixBmIds.length}
                      onClick={() => setMatrixBenchmarkIds?.([])}
                    >
                      {t('launch.clearSelection')}
                    </Button>
                  </div>
                </div>
                {benchmarks.length === 0 ? (
                  <p className="ev-launch-note">{t('launch.noBenchmarks')}</p>
                ) : (
                  <div className="ev-matrix-chips">
                    {snapshots.map((bm) => {
                      const active = validMatrixBmIds.includes(bm.value);
                      return (
                        <Button
                          key={bm.value}
                          variant="chip"
                          icon={active ? 'check' : 'layers'}
                          aria-pressed={active}
                          onClick={() => toggleMatrixBm(bm.value)}
                        >
                          <span>{bm.shortName}</span>
                          <span className="ev-matrix-chip-meta">{bm.caseText}</span>
                        </Button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="ev-matrix-section">
                <div className="ev-matrix-section-head">
                  <span className="ev-label" style={{ margin: 0 }}>
                    {t('launch.matrixModelsLabel', { n: validMatrixTargetIds.length })}
                  </span>
                  <div className="ev-matrix-quick">
                    <Button
                      variant="plain"
                      size="sm"
                      disabled={!targets.length}
                      onClick={() => {
                        const ready = targets.filter((x) => x.status === 'ready').map((x) => x.targetId);
                        setMatrixTargetIds?.(ready.length ? ready : targets.map((x) => x.targetId));
                      }}
                    >
                      {t('launch.selectReady')}
                    </Button>
                    <Button
                      variant="plain"
                      size="sm"
                      disabled={!validMatrixTargetIds.length}
                      onClick={() => setMatrixTargetIds?.([])}
                    >
                      {t('launch.clearSelection')}
                    </Button>
                  </div>
                </div>
                {targets.length === 0 ? (
                  <p className="ev-launch-note">{t('launch.noTargets')}</p>
                ) : (
                  <div className="ev-matrix-chips">
                    {targetOptions.map((tgt) => {
                      const active = validMatrixTargetIds.includes(tgt.value);
                      return (
                        <Button
                          key={tgt.value}
                          variant="chip"
                          icon={active ? 'check' : 'box'}
                          aria-pressed={active}
                          onClick={() => toggleMatrixTarget(tgt.value)}
                        >
                          <span>{tgt.label}</span>
                          {!tgt.ready ? <span className="ev-matrix-chip-meta">{tgt.detail}</span> : null}
                        </Button>
                      );
                    })}
                  </div>
                )}
              </div>

              {matrixTooLarge ? (
                <div className="ev-banner warn" role="alert">
                  <span>{t('launch.matrixCapWarn', { n: matrixCellCount, max: MAX_MATRIX_CELLS })}</span>
                </div>
              ) : matrixCellCount > 0 ? (
                <div className="ev-matrix-summary-strip">
                  <Icon name="layout-grid" size={14} />
                  <span>
                    {t('launch.matrixGridSummary', {
                      models: validMatrixTargetIds.length,
                      benchmarks: validMatrixBmIds.length,
                      cells: matrixCellCount,
                    })}
                  </span>
                </div>
              ) : null}
            </div>
          )}

          {setLaunchRunnerId && (
            <div className="ev-launch-compute">
              <Dropdown
                fieldClassName="ev-launch-compute-select"
                label={t('ssh.computeLabel')}
                value={selectedRunner ? selectedRunner.runnerId : 'local'}
                onValueChange={setLaunchRunnerId}
                options={runnerOptions}
              />
              {onOpenSshRunners && (
                <Button
                  size="sm"
                  icon="server"
                  className="ev-launch-compute-manage"
                  onClick={onOpenSshRunners}
                >
                  {runners.length > 0 ? t('ssh.manageBtn') : t('ssh.addShortcutBtn')}
                </Button>
              )}
            </div>
          )}
          {selectedRunner && (
            <p className="ev-launch-note">
              {selectedRunner.kind === 'http'
                ? t('httpRunner.launchNote', {
                    name: selectedRunner.displayName || selectedRunner.host,
                    url: selectedRunner.baseUrl || selectedRunner.host,
                  })
                : t('ssh.launchNote', {
                    name: selectedRunner.displayName || selectedRunner.host,
                    host: selectedRunner.host,
                  })}
            </p>
          )}
        </section>

        <section className="ev-card">
          <div className="ev-launch-card-head">
            <h3 className="ev-card-title">
              <Icon name="sliders-horizontal" size={17} />
              {word('Inference settings', '推理参数')}
            </h3>
            {activePresetId ? (
              <span className="ev-badge info">{t(`launch.preset.${activePresetId}`)}</span>
            ) : null}
          </div>

          <div className="ev-launch-presets" role="group" aria-label={t('launch.presetsAria')}>
            <span className="ev-launch-presets-label">{t('launch.presetsLabel')}</span>
            {LAUNCH_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                variant="chip"
                size="sm"
                icon={preset.icon}
                aria-pressed={activePresetId === preset.id}
                title={t(`launch.presetHint.${preset.id}`)}
                onClick={() => applyPreset(preset)}
              >
                {t(`launch.preset.${preset.id}`)}
              </Button>
            ))}
          </div>

          <div className="ev-launch-parameters">
            <NumberInput
              label={word('Temperature', '温度')}
              value={temperature}
              onValueChange={setTemperature}
              min={0}
              max={2}
              step={0.1}
            />
            <NumberInput
              label={word('Max tokens', '最大生成长度')}
              value={maxTokens}
              onValueChange={setMaxTokens}
              min={1}
              max={131072}
            />
            <NumberInput
              label={word('Timeout (ms)', '超时 (ms)')}
              value={timeoutMs}
              onValueChange={setTimeoutMs}
              min={1000}
              max={600000}
            />
            <NumberInput
              label={word('Concurrency', '并发数')}
              value={concurrency}
              onValueChange={setConcurrency}
              min={1}
              max={16}
            />
            <Dropdown
              fieldClassName="ev-launch-trials"
              label={word('Trials per case', '每题重复次数')}
              value={trialsPerCase}
              onValueChange={setTrialsPerCase}
              options={['1', '2', '3', '5'].map((value) => ({
                value,
                label: t('launch.trials' + value),
              }))}
            />
          </div>
          <details className="ev-launch-prompt">
            <summary>
              <span>{word('System prompt & reasoning', '系统提示与思考模式')}</span>
              {(launchSystemPrompt.trim() || disableThinking) && (
                <span className="ev-badge info">{word('Custom', '自定义')}</span>
              )}
              <Icon name="chevron-down" size={16} />
            </summary>
            <TextArea
              label={word('System prompt', '系统提示')}
              labelSuffix={optional}
              rows={3}
              placeholder={word('Leave blank to use the benchmark default', '留空使用题集默认提示词')}
              value={launchSystemPrompt}
              onChange={(e) => setLaunchSystemPrompt(e.target.value)}
            />
            <label className="ev-launch-toggle">
              <input type="checkbox" checked={disableThinking} onChange={(e) => setDisableThinking(e.target.checked)} />
              {word('Add /no_think to limit reasoning on supported models.', '为支持的模型添加 /no_think，以限制思考过程。')}
            </label>
            {isManaged && <p className="ev-launch-note">{t('launch.managedHint')}</p>}
          </details>
        </section>
      </div>

      <section className="ev-card ev-launch-plan">
        <h3 className="ev-card-title">
          <Icon name="clipboard-list" size={17} />
          {word('Run summary', '运行摘要')}
        </h3>
        <dl>
          <div>
            <dt>{word('Mode', '评测方式')}</dt>
            <dd>
              {isMatrix
                ? t('launch.modeMatrix')
                : baselineTargetId
                  ? word('Paired A/B', '配对 A/B')
                  : word('Single model', '单模型')}
            </dd>
          </div>
          {isMatrix ? (
            <div>
              <dt>{t('launch.matrixRunsDt')}</dt>
              <dd>
                {matrixCellCount > 0
                  ? `${validMatrixTargetIds.length} × ${validMatrixBmIds.length} = ${matrixCellCount}`
                  : '—'}
              </dd>
            </div>
          ) : (
            <div>
              <dt>{word('Benchmark cases', '题集题数')}</dt>
              <dd>{selectedBm?.caseCount?.toLocaleString() ?? '—'}</dd>
            </div>
          )}
          <div>
            <dt>{word('Trials per case', '每题重复次数')}</dt>
            <dd>{kTrials}</dd>
          </div>
          <div>
            <dt>{t('ssh.computeSummaryDt')}</dt>
            <dd>
              {selectedRunner
                ? `${selectedRunner.kind === 'http' ? 'HTTP' : 'SSH'} · ${selectedRunner.displayName || selectedRunner.host}`
                : t('ssh.computeLocal')}
            </dd>
          </div>
        </dl>
        {(!benchmarks.length || !targets.length) && (
          <div className="ev-launch-setup-alert">
            <p>{!targets.length ? t('launch.noTargets') : t('launch.noBenchmarks')}</p>
            {onSwitchTab && (
              <Button
                endIcon="arrow-right"
                size="sm"
                onClick={() => onSwitchTab(targets.length ? 'benchmarks' : 'targets')}
              >
                {targets.length ? word('Browse benchmarks', '浏览题集') : word('Connect model', '接入模型')}
              </Button>
            )}
          </div>
        )}
        <section>
          <div className="ev-launch-request">
            <strong>{isMatrix ? t('launch.matrixSmokeHeading') : word('Smoke check', 'Smoke 快验')}</strong>
            <span>{reqCount(isMatrix ? matrixSmokeReqs : estSmokeReqs)}</span>
          </div>
          <p className="ev-launch-note">
            {isMatrix
              ? t('launch.matrixSmokeNote')
              : word('Sample up to 10 cases without approval.', '无需审批，最多抽取 10 题。')}
          </p>
          <div className="ev-launch-sample">
            <NumberInput
              label={word('Cases', '题数')}
              value={smokeLimit}
              onValueChange={setSmokeLimit}
              min={1}
              max={10}
            />
            <NumberInput
              label={word('Sampling seed', '抽样种子')}
              value={smokeSeed}
              onValueChange={setSmokeSeed}
              placeholder={word('Default', '默认')}
              title={t('launch.seedPh')}
            />
          </div>
          <Button
            icon="flask-conical"
            disabled={unavailable}
            onClick={() =>
              isMatrix
                ? void onLaunchMatrix?.('smoke', validMatrixBmIds, validMatrixTargetIds)
                : void onLaunchRun('smoke')
            }
          >
            {isMatrix
              ? t('launch.matrixSmokeBtn', { n: matrixCellCount })
              : word('Run smoke check', '运行 Smoke 快验')}
          </Button>
        </section>
        <section>
          <div className="ev-launch-request">
            <strong>{isMatrix ? t('launch.matrixFullHeading') : word('Full evaluation', '全量评测')}</strong>
            <span>{reqCount(isMatrix ? matrixFullReqs : estFullReqs)}</span>
          </div>
          <p className="ev-launch-note">
            {isMatrix
              ? t('launch.matrixFullNote')
              : word('Requires AR1 approval. Eligible for the leaderboard.', '需 AR1 审批，可参与排行榜。')}
          </p>
          <Button
            icon="play"
            variant="primary"
            disabled={unavailable}
            onClick={() =>
              isMatrix
                ? void onLaunchMatrix?.('full', validMatrixBmIds, validMatrixTargetIds)
                : void onLaunchRun('full')
            }
          >
            {isMatrix
              ? t('launch.matrixFullBtn', { n: matrixCellCount })
              : word('Launch full evaluation', '发起全量评测')}
          </Button>
        </section>
      </section>
    </div>
  );
}
