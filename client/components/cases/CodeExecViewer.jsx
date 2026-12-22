import React from 'react';
import { Button } from '../shared/Button.jsx';
import { Icon } from '../icons/Icon.js';
import { copyText } from '../../lib/exports.js';
import { useI18n } from '../../lib/i18n.js';
import { extractFinalAnswerText } from '../../lib/thinkingParser.js';

function extractCodeFallback(responseText, language) {
  const raw = String(responseText ?? '');
  if (!raw.trim()) return '';
  const cleaned = extractFinalAnswerText(raw);
  const langPat = language === 'python' ? '(?:python|py)' : '(?:javascript|js|mjs|node)';
  const exact = cleaned.match(new RegExp('```' + langPat + '\\s*\\r?\\n([\\s\\S]*?)```', 'i'));
  if (exact?.[1]) return exact[1].trim();
  const anyFence = cleaned.match(/```[a-zA-Z0-9_-]*\s*\r?\n([\s\S]*?)```/);
  if (anyFence?.[1]) return anyFence[1].trim();
  return cleaned;
}

function classifyTracebackLine(line) {
  if (/^\s*Traceback \(most recent call last\):/i.test(line)) return 'header';
  if (/^\s*File\s+"[^"]+",\s+line\s+\d+/i.test(line) || /^\s+at\s+/.test(line)) return 'frame';
  if (/^\s*(?:[A-Za-z_]*Error|Exception|AssertionError|SyntaxError|NameError|TypeError|ValueError|IndexError|KeyError|ZeroDivisionError|RecursionError)\b/.test(line)) {
    return 'error';
  }
  return 'plain';
}

function NumberedCode({ code }) {
  const lines = String(code ?? '').split(/\r?\n/);
  return (
    <pre className="ev-pre ev-code-lines">
      {lines.map((line, i) => (
        <div key={i} className="ev-code-line">
          <span className="ev-code-ln" aria-hidden="true">{i + 1}</span>
          <code>{line || ' '}</code>
        </div>
      ))}
    </pre>
  );
}

/**
 * Dedicated monospace code + unit-test + stderr traceback viewer for code_exec
 * cases (e.g. HumanEval Python & JS unit-test benchmarks).
 */
export function CodeExecViewer({ row }) {
  const { t } = useI18n();
  const [tab, setTab] = React.useState('all');
  const [copiedKey, setCopiedKey] = React.useState('');
  const timerRef = React.useRef(null);

  React.useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  if (!row) return null;
  const ev = row.extractedValue && typeof row.extractedValue === 'object' ? row.extractedValue : null;
  const isCodeCase = row.caseGraderType === 'code_exec' || Boolean(ev?.language);
  if (!isCodeCase) return null;

  const sampleText = `${row.caseId ?? ''}\n${row.promptPreview ?? ''}\n${row.responsePreview ?? ''}\n${typeof row.expectedReference === 'string' ? row.expectedReference : ''}`;
  const language = ev?.language || (/\bdef\s+\w+\s*\(|\bassert\b|```python|humaneval/i.test(sampleText) ? 'python' : 'javascript');
  const langLabel = language === 'python' ? 'Python' : 'JavaScript';
  const passed = row.verdict === 'pass';
  const timedOut = Boolean(ev?.timedOut);
  const exitCode = typeof ev?.exitCode === 'number' ? ev.exitCode : passed ? 0 : 1;

  const candidateCode = (typeof ev?.candidateCode === 'string' && ev.candidateCode.trim())
    ? ev.candidateCode
    : extractCodeFallback(row.responsePreview, language);
  const testCode = (typeof ev?.testCode === 'string' && ev.testCode.trim())
    ? ev.testCode
    : typeof row.expectedReference === 'string'
      ? row.expectedReference.trim()
      : '';
  const stderr = typeof ev?.stderr === 'string' && ev.stderr.trim()
    ? ev.stderr.trim()
    : !passed && typeof ev?.output === 'string' && ev.output.trim()
      ? ev.output.trim()
      : '';
  const stdout = typeof ev?.stdout === 'string' && ev.stdout.trim()
    ? ev.stdout.trim()
    : passed && typeof ev?.output === 'string' && ev.output.trim()
      ? ev.output.trim()
      : '';

  const copySnippet = async (key, text) => {
    if (!text) return;
    const ok = await copyText(text);
    if (!ok) return;
    setCopiedKey(key);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopiedKey(''), 1600);
  };

  const exitBadgeText = timedOut
    ? t('codeViewer.timedOut')
    : exitCode === 0
      ? t('codeViewer.exitPass')
      : t('codeViewer.exitFail', { code: exitCode });

  const showCode = tab === 'all' || tab === 'code';
  const showTests = (tab === 'all' || tab === 'tests') && Boolean(testCode);
  const showOutput = tab === 'all' || tab === 'output';

  return (
    <section className="ev-code-exec" aria-label={t('codeViewer.title')}>
      <div className="ev-code-exec-head">
        <div className="ev-code-exec-title">
          <Icon name="code-xml" size={16} />
          <strong>{t('codeViewer.title')}</strong>
          <span className="ev-badge info">{langLabel}</span>
          <span className={`ev-badge ${timedOut || !passed ? 'fail' : 'pass'}`}>{exitBadgeText}</span>
        </div>
        <div className="ev-code-exec-tabs" role="group" aria-label={t('codeViewer.title')}>
          {[
            ['all', t('codeViewer.tabAll')],
            ['code', t('codeViewer.tabCode')],
            ...(testCode ? [['tests', t('codeViewer.tabTests')]] : []),
            ['output', t('codeViewer.tabOutput')],
          ].map(([id, label]) => (
            <Button
              key={id}
              variant="chip"
              size="sm"
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      {showOutput ? (
        <div className="ev-code-block">
          {stderr ? (
            <div className="ev-traceback-box">
              <div className="ev-code-block-head">
                <span className="ev-traceback-label">
                  <Icon name="triangle-alert" size={14} />
                  {t('codeViewer.stderrHeading')}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={copiedKey === 'stderr' ? 'check' : 'copy'}
                  onClick={() => void copySnippet('stderr', stderr)}
                >
                  {copiedKey === 'stderr' ? t('common.copied') : t('codeViewer.copyStderr')}
                </Button>
              </div>
              <pre className="ev-pre ev-traceback-pre">
                {stderr.split(/\r?\n/).map((line, i) => (
                  <div key={i} className={`ev-tb-line ${classifyTracebackLine(line)}`}>
                    {line || ' '}
                  </div>
                ))}
              </pre>
            </div>
          ) : passed && !stdout ? (
            <div className="ev-code-pass-note">
              <Icon name="circle-check" size={14} />
              <span>{t('codeViewer.noOutputPass')}</span>
            </div>
          ) : null}

          {stdout ? (
            <div className="ev-stdout-box">
              <div className="ev-code-block-head">
                <span>{t('codeViewer.stdoutHeading')}</span>
              </div>
              <pre className="ev-pre">{stdout}</pre>
            </div>
          ) : null}
        </div>
      ) : null}

      {showCode && candidateCode ? (
        <div className="ev-code-block">
          <div className="ev-code-block-head">
            <span>{t('codeViewer.candidateHeading')}</span>
            <Button
              variant="ghost"
              size="sm"
              icon={copiedKey === 'code' ? 'check' : 'copy'}
              onClick={() => void copySnippet('code', candidateCode)}
            >
              {copiedKey === 'code' ? t('common.copied') : t('codeViewer.copyCode')}
            </Button>
          </div>
          <NumberedCode code={candidateCode} />
        </div>
      ) : null}

      {showTests ? (
        <div className="ev-code-block">
          <div className="ev-code-block-head">
            <span>{t('codeViewer.testsHeading')}</span>
            <Button
              variant="ghost"
              size="sm"
              icon={copiedKey === 'tests' ? 'check' : 'copy'}
              onClick={() => void copySnippet('tests', testCode)}
            >
              {copiedKey === 'tests' ? t('common.copied') : t('common.copy')}
            </Button>
          </div>
          <NumberedCode code={testCode} />
        </div>
      ) : null}
    </section>
  );
}
