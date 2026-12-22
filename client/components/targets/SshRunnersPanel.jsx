import React from 'react';
import { Button } from '../shared/Button.jsx';
import { Input, NumberInput } from '../shared/Input.jsx';
import { Icon } from '../icons/Icon.js';
import { copyText } from '../../lib/exports.js';
import { statusBadgeClass } from '../../lib/stats.js';
import { lookupLabel, useI18n } from '../../lib/i18n.js';

function formatRunnerSpecs(probe, t) {
  if (!probe || !probe.ok) return [];
  const tags = [];
  if (probe.gpu) tags.push({ key: 'gpu', text: probe.gpu, accent: true });
  if (probe.cpus) tags.push({ key: 'cpu', text: t('ssh.specCpu', { n: probe.cpus }) });
  if (probe.ram) tags.push({ key: 'ram', text: probe.ram });
  if (probe.pythonVersion) tags.push({ key: 'py', text: `Python ${probe.pythonVersion}` });
  if (probe.nodeVersion) tags.push({ key: 'node', text: `Node ${probe.nodeVersion}` });
  if (probe.dockerVersion) tags.push({ key: 'docker', text: 'Docker' });
  return tags;
}

function parsePastedSshCommand(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!/^ssh\s+/i.test(trimmed)) return null;
  if (/[;|&$`'"\\<>()!{}[\]\r\n\0]/.test(trimmed)) return { error: true };
  const tokens = trimmed.split(/\s+/).slice(1);
  let host = '';
  let user = '';
  let port = '';
  let identityFile = '';
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok === '-i') {
      const next = tokens[++i];
      if (!next || next.startsWith('-')) return { error: true };
      identityFile = next;
    } else if (tok === '-p') {
      const next = tokens[++i];
      const n = Number(next);
      if (!Number.isInteger(n) || n < 1 || n > 65535) return { error: true };
      port = String(n);
    } else if (tok === '-l') {
      const next = tokens[++i];
      if (!next || next.startsWith('-')) return { error: true };
      user = next;
    } else if (tok.startsWith('-')) {
      return { error: true };
    } else if (!host) {
      host = tok;
    } else {
      return { error: true };
    }
  }
  if (!host) return { error: true };
  return { host, user, port, identityFile };
}

const DOCKER_DEPLOY_SNIPPET = `# Option 1: Docker (works on AWS, GCP, Alibaba, Azure, RunPod, K8s)
docker build -t agh-eval-runner ./dist/cloud-runner
docker run -d -p 8787:8787 -e EVAL_RUNNER_TOKEN=change-me agh-eval-runner

# Option 2: Direct Node.js 20+ (zero dependencies)
EVAL_RUNNER_TOKEN=change-me node ./dist/cloud-runner/server.mjs --port 8787`;

export function SshRunnersPanel({
  runners = [],
  sshHosts = [],
  scanningSshHosts = false,
  runnerProbeResults = {},
  probingRunnerId = '',
  busy = false,
  onDiscoverSshHosts,
  onUpsertSshRunner,
  onProbeSshRunner,
  onDeleteSshRunner,
  onUseRunnerForLaunch,
}) {
  const { t, isEn } = useI18n();
  const [runnerKind, setRunnerKind] = React.useState('ssh');

  // SSH fields
  const [host, setHost] = React.useState('');
  const [displayName, setDisplayName] = React.useState('');
  const [user, setUser] = React.useState('');
  const [port, setPort] = React.useState('');
  const [identityFile, setIdentityFile] = React.useState('');
  const [workDir, setWorkDir] = React.useState('~/.agh-eval-remote');
  const [maxConcurrency, setMaxConcurrency] = React.useState('8');

  // HTTP / Docker fields
  const [httpUrl, setHttpUrl] = React.useState('');
  const [httpToken, setHttpToken] = React.useState('');
  const [httpDisplayName, setHttpDisplayName] = React.useState('');
  const [httpCredRef, setHttpCredRef] = React.useState('');
  const [httpMaxConc, setHttpMaxConc] = React.useState('16');
  const [copiedDeploy, setCopiedDeploy] = React.useState(false);

  const [removingId, setRemovingId] = React.useState('');
  const copyTimerRef = React.useRef(null);
  React.useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const applySshAlias = (entry) => {
    setHost(entry.alias || '');
    setDisplayName(entry.alias || '');
    setUser(entry.user || '');
    setPort(entry.port ? String(entry.port) : '');
    setIdentityFile(entry.identityFile || '');
  };

  const handleHostChange = (val) => {
    const parsed = parsePastedSshCommand(val);
    if (parsed && !parsed.error) {
      setHost(parsed.host);
      if (parsed.user) setUser(parsed.user);
      if (parsed.port) setPort(parsed.port);
      if (parsed.identityFile) setIdentityFile(parsed.identityFile);
      return;
    }
    setHost(val);
  };

  const handleConnectSsh = async () => {
    const parsed = parsePastedSshCommand(host);
    const effectiveHost = parsed && !parsed.error ? parsed.host : host.trim();
    const effectiveUser = user.trim() || (parsed && !parsed.error ? parsed.user : '');
    const effectivePort = port.trim() || (parsed && !parsed.error ? parsed.port : '');
    const effectiveKey = identityFile.trim() || (parsed && !parsed.error ? parsed.identityFile : '');
    const ok = await onUpsertSshRunner({
      kind: 'ssh',
      host: effectiveHost,
      ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
      ...(effectiveUser ? { user: effectiveUser } : {}),
      ...(effectivePort && Number.isInteger(Number(effectivePort)) ? { port: Number(effectivePort) } : {}),
      ...(effectiveKey ? { identityFile: effectiveKey } : {}),
      ...(workDir.trim() ? { workDir: workDir.trim() } : {}),
      ...(Number.isFinite(Number(maxConcurrency)) ? { maxConcurrency: Number(maxConcurrency) } : {}),
    });
    if (ok) {
      setHost('');
      setDisplayName('');
      setUser('');
      setPort('');
      setIdentityFile('');
    }
  };

  const handleConnectHttp = async () => {
    const ok = await onUpsertSshRunner({
      kind: 'http',
      baseUrl: httpUrl.trim(),
      ...(httpToken.trim() ? { apiKey: httpToken.trim() } : {}),
      ...(httpCredRef.trim() ? { credentialRef: httpCredRef.trim() } : {}),
      ...(httpDisplayName.trim() ? { displayName: httpDisplayName.trim() } : {}),
      ...(Number.isFinite(Number(httpMaxConc)) ? { maxConcurrency: Number(httpMaxConc) } : {}),
    });
    if (ok) {
      setHttpUrl('');
      setHttpToken('');
      setHttpDisplayName('');
      setHttpCredRef('');
    }
  };

  const handleCopyDeploy = async () => {
    const ok = await copyText(DOCKER_DEPLOY_SNIPPET);
    if (!ok) return;
    setCopiedDeploy(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedDeploy(false), 1600);
  };

  return (
    <div className="ev-ssh-runners">
      <section className="ev-card ev-targets-add">
        <div className="ev-card-head">
          <div>
            <h3 className="ev-card-title">
              <Icon name={runnerKind === 'http' ? 'workflow' : 'server'} size={17} />
              {runnerKind === 'http' ? t('httpRunner.addTitle') : t('ssh.addTitle')}
            </h3>
            <p>{runnerKind === 'http' ? t('httpRunner.addDesc') : t('ssh.addDesc')}</p>
          </div>
          <div className="ev-runner-kind-switch" role="group" aria-label={t('httpRunner.kindSwitchAria')}>
            <Button
              variant="chip"
              size="sm"
              icon="server"
              aria-pressed={runnerKind === 'ssh'}
              onClick={() => setRunnerKind('ssh')}
            >
              {t('httpRunner.kindSsh')}
            </Button>
            <Button
              variant="chip"
              size="sm"
              icon="workflow"
              aria-pressed={runnerKind === 'http'}
              onClick={() => setRunnerKind('http')}
            >
              {t('httpRunner.kindHttp')}
            </Button>
          </div>
        </div>

        {runnerKind === 'ssh' ? (
          <>
            <div className="ev-ssh-scan-row">
              <Button
                icon="search"
                size="sm"
                loading={scanningSshHosts}
                disabled={busy}
                onClick={() => void onDiscoverSshHosts()}
              >
                {scanningSshHosts ? t('ssh.scanningBtn') : t('ssh.scanConfigBtn')}
              </Button>
            </div>

            {sshHosts.length > 0 && (
              <div className="ev-targets-found">
                <span>{t('ssh.discoveredLabel')}</span>
                {sshHosts.map((h) => {
                  const hint = [h.user && `${h.user}@`, h.hostName].filter(Boolean).join('');
                  return (
                    <Button
                      key={h.alias}
                      variant="chip"
                      aria-pressed={host.trim() === h.alias}
                      title={hint || h.alias}
                      onClick={() => applySshAlias(h)}
                    >
                      <span>{h.alias}</span>
                      {hint && hint !== h.alias ? <span className="ev-matrix-chip-meta">{hint}</span> : null}
                    </Button>
                  );
                })}
              </div>
            )}

            <div className="ev-targets-fields">
              <label>
                <span className="ev-label">
                  {t('ssh.hostLabel')} <span aria-hidden="true">*</span>
                </span>
                <Input
                  value={host}
                  required
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => handleHostChange(e.target.value)}
                  placeholder={t('ssh.hostPh')}
                />
              </label>
              <label>
                <span className="ev-label">{t('ssh.keyLabel')}</span>
                <Input
                  value={identityFile}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => setIdentityFile(e.target.value)}
                  placeholder="~/.ssh/id_ed25519"
                />
              </label>
            </div>

            <details className="ev-targets-fold">
              <summary>
                <Icon name="sliders-horizontal" size={15} />
                {t('ssh.advancedSummary')}
                <Icon name="chevron-down" size={14} />
              </summary>
              <div className="ev-targets-fields">
                <label>
                  <span className="ev-label">{t('ssh.displayLabel')}</span>
                  <Input
                    value={displayName}
                    autoComplete="off"
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={host.trim() || t('ssh.displayPh')}
                  />
                </label>
                <label>
                  <span className="ev-label">{t('ssh.userLabel')}</span>
                  <Input
                    value={user}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setUser(e.target.value)}
                    placeholder={t('ssh.userPh')}
                  />
                </label>
                <NumberInput
                  label={t('ssh.portLabel')}
                  value={port}
                  onValueChange={setPort}
                  min={1}
                  max={65535}
                  placeholder="22"
                />
                <label>
                  <span className="ev-label">{t('ssh.workDirLabel')}</span>
                  <Input
                    value={workDir}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setWorkDir(e.target.value)}
                    placeholder="~/.agh-eval-remote"
                  />
                </label>
                <NumberInput
                  label={t('ssh.maxConcLabel')}
                  value={maxConcurrency}
                  onValueChange={setMaxConcurrency}
                  min={1}
                  max={64}
                />
              </div>
            </details>

            <div className="ev-targets-footer">
              <span>
                <Icon name="shield-check" size={16} />
                {t('ssh.securityNote')}
              </span>
              <Button
                icon="plug"
                variant="primary"
                disabled={busy || !host.trim()}
                loading={busy}
                onClick={() => void handleConnectSsh()}
              >
                {busy ? t('targets.connecting') : t('ssh.connectBtn')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="ev-targets-fields">
              <label>
                <span className="ev-label">
                  {t('httpRunner.urlLabel')} <span aria-hidden="true">*</span>
                </span>
                <Input
                  value={httpUrl}
                  required
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => setHttpUrl(e.target.value)}
                  placeholder={t('httpRunner.urlPh')}
                />
              </label>
              <label>
                <span className="ev-label">{t('httpRunner.tokenLabel')}</span>
                <Input
                  type="password"
                  value={httpToken}
                  autoComplete="off"
                  onChange={(e) => setHttpToken(e.target.value)}
                  placeholder={t('httpRunner.tokenPh')}
                />
              </label>
            </div>

            <details className="ev-targets-fold">
              <summary>
                <Icon name="sliders-horizontal" size={15} />
                {t('httpRunner.advancedSummary')}
                <Icon name="chevron-down" size={14} />
              </summary>
              <div className="ev-targets-fields">
                <label>
                  <span className="ev-label">{t('ssh.displayLabel')}</span>
                  <Input
                    value={httpDisplayName}
                    autoComplete="off"
                    onChange={(e) => setHttpDisplayName(e.target.value)}
                    placeholder={httpUrl.trim() || t('httpRunner.displayPh')}
                  />
                </label>
                <NumberInput
                  label={t('ssh.maxConcLabel')}
                  value={httpMaxConc}
                  onValueChange={setHttpMaxConc}
                  min={1}
                  max={64}
                />
                <label style={{ gridColumn: '1 / -1' }}>
                  <span className="ev-label">{t('httpRunner.credRefLabel')}</span>
                  <Input
                    value={httpCredRef}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setHttpCredRef(e.target.value)}
                    placeholder="env:EVAL_RUNNER_TOKEN"
                  />
                </label>
              </div>
            </details>

            <details className="ev-targets-fold">
              <summary>
                <Icon name="code-xml" size={15} />
                {t('httpRunner.deployGuideSummary')}
                <Icon name="chevron-down" size={14} />
              </summary>
              <div className="ev-runner-deploy-box">
                <pre className="ev-pre ev-runner-deploy-pre">{DOCKER_DEPLOY_SNIPPET}</pre>
                <Button
                  size="sm"
                  icon={copiedDeploy ? 'check' : 'copy'}
                  onClick={() => void handleCopyDeploy()}
                >
                  {copiedDeploy ? t('common.copied') : t('httpRunner.copyDeployBtn')}
                </Button>
              </div>
            </details>

            <div className="ev-targets-footer">
              <span>
                <Icon name="shield-check" size={16} />
                {t('httpRunner.securityNote')}
              </span>
              <Button
                icon="plug"
                variant="primary"
                disabled={busy || !httpUrl.trim()}
                loading={busy}
                onClick={() => void handleConnectHttp()}
              >
                {busy ? t('targets.connecting') : t('httpRunner.connectBtn')}
              </Button>
            </div>
          </>
        )}
      </section>

      <section className="ev-card ev-targets-list">
        <div className="ev-card-head">
          <h3 className="ev-card-title">
            {t('httpRunner.savedTitle')} <span className="ev-badge neutral">{runners.length}</span>
          </h3>
        </div>
        {runners.length === 0 ? (
          <p>{t('httpRunner.savedEmpty')}</p>
        ) : (
          runners.map((runner) => {
            const isHttp = runner.kind === 'http';
            const probe = runnerProbeResults[runner.runnerId] || runner.lastProbe;
            const specs = formatRunnerSpecs(probe, t);
            const addr = isHttp
              ? runner.baseUrl || runner.host
              : `${runner.user ? `${runner.user}@` : ''}${runner.host}${runner.port ? `:${runner.port}` : ''}`;
            return (
              <div key={runner.runnerId} className="ev-targets-entry">
                <div className="ev-targets-record">
                  <div className="ev-targets-identity">
                    <span className="ev-targets-mark ev-ssh-mark">
                      <Icon name={isHttp ? 'workflow' : 'server'} size={20} />
                    </span>
                    <div>
                      <div className="ev-runner-name-row">
                        <strong>{runner.displayName || runner.host}</strong>
                        <span className="ev-badge info">{isHttp ? 'HTTP / Docker' : 'SSH'}</span>
                      </div>
                      <p className="ev-mono">{addr}</p>
                    </div>
                  </div>
                  <span className={`ev-badge ${statusBadgeClass(runner.status)}`}>
                    {lookupLabel(t, 'targetStatus', runner.status)}
                  </span>
                  <div className="ev-targets-address ev-mono">
                    {isHttp
                      ? (runner.credentialRef || t('targets.noAuth'))
                      : (runner.workDir || '~/.agh-eval-remote')}
                  </div>
                  <div className="ev-targets-actions">
                    <Button
                      icon="activity"
                      size="sm"
                      loading={probingRunnerId === runner.runnerId}
                      onClick={() => void onProbeSshRunner(runner.runnerId)}
                      title={isHttp ? t('httpRunner.probeTitle') : t('ssh.probeTitle')}
                    >
                      {probingRunnerId === runner.runnerId ? t('targets.probing') : t('targets.probeBtn')}
                    </Button>
                    <Button
                      icon="play"
                      size="sm"
                      onClick={() => onUseRunnerForLaunch(runner.runnerId)}
                    >
                      {t('ssh.useInLaunch')}
                    </Button>
                    <Button
                      icon="trash-2"
                      variant="ghost"
                      size="sm"
                      className="ev-targets-remove"
                      disabled={busy}
                      title={t('httpRunner.deleteTitle')}
                      aria-label={`${t('common.delete')} ${runner.displayName || runner.host}`}
                      onClick={() => setRemovingId(removingId === runner.runnerId ? '' : runner.runnerId)}
                    />
                  </div>
                </div>

                <div className="ev-targets-meta ev-ssh-meta">
                  <span>
                    <Icon name="fingerprint" size={13} />
                    {runner.runnerId}
                  </span>
                  {!isHttp && runner.identityFile ? (
                    <span>
                      <Icon name="lock-keyhole" size={13} />
                      {runner.identityFile}
                    </span>
                  ) : null}
                  {probe ? (
                    probe.ok ? (
                      <>
                        <span className="ev-badge pass">
                          {isHttp ? `HTTP ${probe.httpStatus ?? 200} · ${probe.latencyMs} ms` : `SSH · ${probe.latencyMs} ms`}
                        </span>
                        {specs.map((s) => (
                          <span key={s.key} className={`ev-badge ${s.accent ? 'info' : 'neutral'}`}>
                            {s.text}
                          </span>
                        ))}
                      </>
                    ) : (
                      <span className="ev-badge fail">
                        {t('targets.probeFailBadge', { err: probe.errorMessage ?? t('targets.unreachable') })}
                      </span>
                    )
                  ) : null}
                </div>

                {removingId === runner.runnerId && (
                  <div className="ev-targets-confirm" role="alert">
                    <span>{t('httpRunner.deleteConfirm', { name: runner.displayName || runner.host })}</span>
                    <Button size="sm" onClick={() => setRemovingId('')}>
                      {isEn ? 'Cancel' : '取消'}
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      icon="trash-2"
                      disabled={busy}
                      onClick={() => {
                        setRemovingId('');
                        void onDeleteSshRunner(runner.runnerId);
                      }}
                    >
                      {t('common.delete')}
                    </Button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
