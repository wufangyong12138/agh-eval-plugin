import { Button } from '../components/shared/Button.jsx';
import { Dropdown } from '../components/shared/Dropdown.jsx';
import { Input } from '../components/shared/Input.jsx';
import React from 'react';
import { statusBadgeClass } from '../lib/stats.js';
import { lookupLabel, useI18n } from '../lib/i18n.js';
import { Icon } from '../components/icons/Icon.js';
import { ProviderMark } from '../components/icons/ProviderMark.jsx';
import { SshRunnersPanel } from '../components/targets/SshRunnersPanel.jsx';

export function TargetsView({
  targets,
  runners = [],
  targetsSubTab = 'models',
  setTargetsSubTab,
  sshHosts = [],
  scanningSshHosts = false,
  runnerProbeResults = {},
  probingRunnerId = '',
  onDiscoverSshHosts,
  onUpsertSshRunner,
  onProbeSshRunner,
  onDeleteSshRunner,
  onUseRunnerForLaunch,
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
  targetProbeRunnerId = '',
  setTargetProbeRunnerId,
  discoveredModels,
  setDiscoveredModels,
  discoveringModels,
  probeResults,
  probingTargetId,
  busy,
  onUpsertTarget,
  onDiscoverModels,
  onProbeTarget,
  onDeleteTarget,
  onSelectCandidateForLaunch,
}) {
  const { t, isEn } = useI18n();
  const [removing, setRemoving] = React.useState('');
  const [query, setQuery] = React.useState('');
  const presets = [
    ['OpenAI', 'openai_chat', 'https://api.openai.com/v1', 'gpt-4o-mini'],
    ['Anthropic', 'anthropic_messages', 'https://api.anthropic.com/v1', 'claude-sonnet-4-20250514'],
    ['Gemini', 'gemini_generate', 'https://generativelanguage.googleapis.com/v1beta', 'gemini-2.5-pro'],
    ['DeepSeek', 'openai_chat', 'https://api.deepseek.com/v1', 'deepseek-chat'],
    ['Qwen', 'openai_chat', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-plus'],
    ['vLLM / Ollama', 'openai_chat', 'http://127.0.0.1:8000/v1', ''],
  ];
  const selectedUrl = targetUrlInput.trim().replace(/\/+$/, '');
  const applyPreset = (protocol, url, model) => {
    if (selectedUrl !== url) {
      setTargetApiKeyInput('');
      setTargetCredRefInput('');
    }
    setTargetProtocolInput(protocol);
    setTargetUrlInput(url);
    setTargetModelInput(model);
    setTargetIdInput('');
    setTargetDisplayInput('');
    setDiscoveredModels([]);
  };
  const matches = targets.filter((row) =>
    [row.displayName, row.targetId, row.endpoint?.modelName, row.endpoint?.baseUrl]
      .join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  const runnerById = React.useMemo(() => new Map(runners.map((r) => [r.runnerId, r])), [runners]);

  return (
    <div className="ev-targets">
      <div className="ev-targets-subnav" role="tablist" aria-label={t('ssh.subnavAria')}>
        <Button
          variant="chip"
          icon="box"
          role="tab"
          aria-selected={targetsSubTab === 'models'}
          aria-pressed={targetsSubTab === 'models'}
          onClick={() => setTargetsSubTab?.('models')}
        >
          {t('ssh.subnavModels', { n: targets.length })}
        </Button>
        <Button
          variant="chip"
          icon="server"
          role="tab"
          aria-selected={targetsSubTab === 'ssh'}
          aria-pressed={targetsSubTab === 'ssh'}
          onClick={() => setTargetsSubTab?.('ssh')}
        >
          {t('ssh.subnavRunners', { n: runners.length })}
        </Button>
      </div>

      {targetsSubTab === 'ssh' ? (
        <SshRunnersPanel
          runners={runners}
          sshHosts={sshHosts}
          scanningSshHosts={scanningSshHosts}
          runnerProbeResults={runnerProbeResults}
          probingRunnerId={probingRunnerId}
          busy={busy}
          onDiscoverSshHosts={onDiscoverSshHosts}
          onUpsertSshRunner={onUpsertSshRunner}
          onProbeSshRunner={onProbeSshRunner}
          onDeleteSshRunner={onDeleteSshRunner}
          onUseRunnerForLaunch={onUseRunnerForLaunch}
        />
      ) : (
        <>
      <section className="ev-card ev-targets-add">
        <div className="ev-card-head">
          <div>
            <h3 className="ev-card-title">{isEn ? 'Connect a model' : '接入模型'}</h3>
            <p>{isEn ? 'Choose a preset or enter your own endpoint below.' : '选择一个预设，或直接输入模型服务地址。'}</p>
          </div>
        </div>
        <div className="ev-targets-presets" role="group" aria-label={isEn ? 'Endpoint presets' : '服务地址预设'}>
          {presets.map(([name, protocol, url, model]) => (
            <Button variant="plain" key={name} aria-pressed={selectedUrl === url}
              onClick={() => applyPreset(protocol, url, model)}>
              <ProviderMark name={name} />{name}
            </Button>
          ))}
        </div>
        <div className="ev-targets-fields">
          <label>
            <span className="ev-label">{isEn ? 'Base URL' : '服务地址'} <span aria-hidden="true">*</span></span>
            <Input value={targetUrlInput} required autoComplete="off" spellCheck={false}
              onChange={(e) => { setTargetUrlInput(e.target.value); setDiscoveredModels([]); }} placeholder="https://api.example.com/v1" />
          </label>
          <Dropdown label={t('targets.protocolLabel')} value={targetProtocolInput}
            onValueChange={value => { setTargetProtocolInput(value); setDiscoveredModels([]); }}
            options={[
              { value: '', label: isEn ? 'Auto-detect' : '自动检测' },
              { value: 'openai_chat', label: 'OpenAI Chat' },
              { value: 'openai_completions', label: 'OpenAI Completions' },
              { value: 'anthropic_messages', label: 'Anthropic Messages' },
              { value: 'gemini_generate', label: 'Gemini Generate' },
            ]}/>
          <label>
            <span className="ev-label">API Key <small>{isEn ? 'Optional for local servers' : '本地免鉴权可留空'}</small></span>
            <Input type="password" autoComplete="off" value={targetApiKeyInput}
              onChange={(e) => setTargetApiKeyInput(e.target.value)} placeholder={isEn ? 'Enter API key' : '输入 API Key'} />
          </label>
          <div>
            <label htmlFor="ev-target-model" className="ev-label">{isEn ? 'Model ID' : '模型 ID'}</label>
            <div className="ev-targets-lookup">
              <Input id="ev-target-model" value={targetModelInput}
                onChange={(e) => setTargetModelInput(e.target.value)} placeholder={isEn ? 'Enter a model ID' : '输入模型 ID'} />
              <Button icon="search" loading={discoveringModels} disabled={!selectedUrl}
                title={t('targets.discoverBtn')} onClick={() => void onDiscoverModels()}>
                {discoveringModels ? t('targets.discovering') : isEn ? 'Discover' : '自动发现'}
              </Button>
            </div>
          </div>
        </div>
        {discoveredModels.length > 0 && (
          <div className="ev-targets-found">
            <span>{t('targets.discoveredLabel')}</span>
            {discoveredModels.map((m) => (
              <Button key={m} variant="chip" aria-pressed={targetModelInput === m}
                onClick={() => setTargetModelInput(m)}>{m}</Button>
            ))}
          </div>
        )}
        <details className="ev-targets-fold">
          <summary><Icon name="sliders-horizontal" size={15} />{isEn ? 'Advanced settings' : '高级设置'}<Icon name="chevron-down" size={14} /></summary>
          <div className="ev-targets-fields">
            <label>
              <span className="ev-label">{isEn ? 'Target ID' : '目标 ID'}</span>
              <Input value={targetIdInput}
                onChange={(e) => setTargetIdInput(e.target.value)} placeholder={isEn ? 'Generated automatically' : '自动生成'} />
            </label>
            <label>
              <span className="ev-label">{isEn ? 'Display name' : '显示名称'}</span>
              <Input value={targetDisplayInput}
                onChange={(e) => setTargetDisplayInput(e.target.value)} placeholder={targetModelInput || (isEn ? 'Same as model ID' : '默认使用模型 ID')} />
            </label>
            <label style={{gridColumn:'1 / -1'}}>
              <span className="ev-label">{isEn ? 'Credential reference' : '凭证引用'} <small>{isEn ? 'Used when API key is blank' : 'API Key 留空时使用'}</small></span>
              <Input value={targetCredRefInput}
                onChange={(e) => setTargetCredRefInput(e.target.value)} placeholder="env:OPENAI_API_KEY" />
            </label>
            {runners.length > 0 && setTargetProbeRunnerId && (
              <Dropdown
                fieldClassName="ev-targets-via-ssh"
                label={t('ssh.probeViaLabel')}
                value={targetProbeRunnerId}
                onValueChange={setTargetProbeRunnerId}
                options={[
                  { value: '', label: t('ssh.computeLocal'), detail: t('ssh.probeViaLocalDetail') },
                  ...runners.map((r) => ({
                    value: r.runnerId,
                    label: `${r.displayName || r.host} (${r.kind === 'http' ? 'HTTP' : 'SSH'})`,
                    detail: t('ssh.probeViaSshDetail', { host: r.baseUrl || r.host }),
                  })),
                ]}
              />
            )}
          </div>
        </details>
        <div className="ev-targets-footer">
          <span><Icon name="shield-check" size={16} />{isEn ? 'Keys stay in the local vault. Reports and logs omit them.' : '密钥只保存在本地保险箱中，报告和日志均不记录。'}</span>
          <Button icon="plug" variant="primary" disabled={busy || !selectedUrl} onClick={() => void onUpsertTarget()}>
            {busy ? t('targets.connecting') : isEn ? 'Connect & probe' : t('targets.connectBtn')}
          </Button>
        </div>
      </section>
      <section className="ev-card ev-targets-list">
        <div className="ev-card-head">
          <h3 className="ev-card-title">{isEn ? 'Saved models' : '已保存模型'} <span className="ev-badge neutral">{targets.length}</span></h3>
          {(targets.length > 1 || query) && <Input type="search" placeholder={isEn ? 'Search models…' : '搜索模型…'} aria-label={isEn ? 'Search models' : '搜索模型'} value={query} onChange={(e)=>setQuery(e.target.value)}/>}
        </div>
        {!matches.length && <p>{query ? isEn ? 'No matching models.' : '没有匹配的模型。' : isEn ? 'Your first connection will appear here.' : '接入的模型将显示在这里。'}</p>}
        {matches.map((model) => {
          const {targetId, displayName, status, endpoint} = model;
          const provider = /agnes/i.test([displayName,endpoint?.modelName,endpoint?.baseUrl].join(' ')) ?
            'Agnes' : presets.find((p) => p[2] === endpoint?.baseUrl?.replace(/\/+$/, ''))?.[0];
          const probe = probeResults[targetId];
          return (
            <div key={targetId} className="ev-targets-entry">
              <div className="ev-targets-record">
                <div className="ev-targets-identity">
                  <span className="ev-targets-mark"><ProviderMark name={provider} size={28}/></span>
                  <div><strong>{displayName || targetId}</strong>
                    <p className="ev-mono">{endpoint?.modelName || targetId}</p></div>
                </div>
                <span className={'ev-badge '+statusBadgeClass(status)}>{lookupLabel(t, 'targetStatus', status)}</span>
                <div className="ev-targets-address">{endpoint?.baseUrl || t('targets.noEndpoint', { id: targetId })}</div>
                <div className="ev-targets-actions">
                  <Button icon="activity" size="sm" loading={probingTargetId === targetId} onClick={() => void onProbeTarget(targetId)} title={t('targets.probeTitle')}>
                    {probingTargetId === targetId ? t('targets.probing') : t('targets.probeBtn')}
                  </Button>
                  <Button icon="play" size="sm" onClick={() => onSelectCandidateForLaunch(targetId)}>
                    {t('bm.btnLaunch')}
                  </Button>
                  <Button icon="trash-2" variant="ghost" size="sm" className="ev-targets-remove" disabled={busy} title={t('targets.deleteTitle')} aria-label={t('common.delete')+' '+displayName}
                    onClick={() => setRemoving(removing === targetId ? '' : targetId)} />
                </div>
              </div>
              <div className="ev-targets-meta">
                <span><Icon name="fingerprint" size={13}/>{targetId}</span>
                {endpoint && <span><Icon name="lock-keyhole" size={13}/>{endpoint.credentialRef || t('targets.noAuth')}</span>}
                {endpoint?.probeViaRunnerId && (
                  <span className="ev-badge info">
                    <Icon name={runnerById.get(endpoint.probeViaRunnerId)?.kind === 'http' ? 'workflow' : 'server'} size={11} />
                    {`${runnerById.get(endpoint.probeViaRunnerId)?.kind === 'http' ? 'HTTP' : 'SSH'} · ${runnerById.get(endpoint.probeViaRunnerId)?.displayName || endpoint.probeViaRunnerId}`}
                  </span>
                )}
                {probe && <span className={'ev-badge '+(probe.ok?'pass':'fail')}>{probe.ok ?
                  'HTTP '+(probe.httpStatus ?? 200)+' · '+probe.latencyMs+' ms' :
                  t('targets.probeFailBadge',{err:probe.errorMessage ?? t('targets.unreachable')})}</span>}
              </div>
              {removing === targetId && <div className="ev-targets-confirm" role="alert">
                <span>{t('targets.deleteTitle')}?</span>
                <Button size="sm" onClick={()=>setRemoving('')}>{isEn?'Cancel':'取消'}</Button>
                <Button variant="danger" size="sm" icon="trash-2" disabled={busy} onClick={()=>{setRemoving('');void onDeleteTarget(targetId)}}>{t('common.delete')}</Button>
              </div>}
            </div>
          );
        })}
      </section>
        </>
      )}
    </div>
  );
}
