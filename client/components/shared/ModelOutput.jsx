import React from 'react';
import { Button } from './Button.jsx';
import { Icon } from '../icons/Icon.js';
import { copyText } from '../../lib/exports.js';
import { parseModelOutput } from '../../lib/thinkingParser.js';
import { useI18n } from '../../lib/i18n.js';

/**
 * Shared, model-agnostic renderer for LLM outputs.
 *
 * Automatically separates exposed chain-of-thought / reasoning blocks (from any
 * model family: <think>, <thinking>, <thought>, <reasoning>, <seed:think>,
 * <|begin_of_thought|>, Harmony channels, template-prefilled </think>, etc.)
 * into a clean collapsible **Thinking** panel and a clear **Final output** panel.
 *
 * Modes:
 *  - default (full): rich drawer / card view with collapsible Thinking, Final output,
 *    Raw toggle, and Copy buttons.
 *  - compact: dense table-row preview showing a subtle Thinking badge + final answer
 *    (or muted thought snippet when no final output was produced).
 */
export function ModelOutput({
  text,
  compact = false,
  clampLines = 2,
  truncated = false,
  defaultExpandThinking,
  showCopy = true,
  showRawToggle = true,
  emptyLabel,
  className = '',
}) {
  const { t } = useI18n();
  const parsed = React.useMemo(() => parseModelOutput(text), [text]);
  const isTruncated = parsed.thinkingTruncated || Boolean(truncated && parsed.hasThinking && !parsed.answer);

  // Auto-expand Thinking when there is no final output after thinking (e.g. truncated or thought-only)
  const initialExpanded =
    typeof defaultExpandThinking === 'boolean'
      ? defaultExpandThinking
      : parsed.hasThinking && !parsed.answer;

  const [thinkingOpen, setThinkingOpen] = React.useState(initialExpanded);
  const [showRaw, setShowRaw] = React.useState(false);
  const [copiedWhich, setCopiedWhich] = React.useState('');
  const copyTimerRef = React.useRef(null);

  // Sync default open state if the rendered output changes to a different case/text
  React.useEffect(() => {
    setShowRaw(false);
    setThinkingOpen(
      typeof defaultExpandThinking === 'boolean'
        ? defaultExpandThinking
        : parsed.hasThinking && !parsed.answer,
    );
  }, [text, defaultExpandThinking, parsed.hasThinking, parsed.answer]);

  React.useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const handleCopy = async (which, value, e) => {
    if (e) e.stopPropagation();
    if (!value) return;
    const ok = await copyText(value);
    if (!ok) return;
    setCopiedWhich(which);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedWhich(''), 1500);
  };

  if (!parsed.raw.trim()) {
    return (
      <span className="ev-model-output-empty">
        {emptyLabel ?? t('common.emptyResponse')}
      </span>
    );
  }

  // Dense table-row preview mode
  if (compact) {
    if (!parsed.hasThinking) {
      return (
        <div className={`ev-model-output-compact ${className}`.trim()}>
          <div className={`ev-clamp-${clampLines} ev-model-output-compact-text`}>
            {parsed.raw}
          </div>
        </div>
      );
    }

    const previewText = parsed.answer || parsed.thinking;
    const isThinkingOnly = !parsed.answer;

    return (
      <div className={`ev-model-output-compact has-thinking ${className}`.trim()}>
        <div className="ev-model-output-compact-badges">
          <span className={`ev-badge ${isTruncated ? 'warn' : 'info'} ev-think-pill`}>
            <Icon name="sparkles" size={11} />
            {isTruncated ? t('modelOutput.thinkingTruncatedShort') : t('modelOutput.thinkingLabel')}
          </span>
          {isThinkingOnly ? (
            <span className="ev-model-output-compact-note">{t('modelOutput.noFinalShort')}</span>
          ) : null}
        </div>
        <div
          className={`ev-clamp-${clampLines} ev-model-output-compact-text${isThinkingOnly ? ' is-thought' : ''}`}
        >
          {previewText || t('modelOutput.emptyThinking')}
        </div>
      </div>
    );
  }

  // Full mode — non-reasoning output (keep clean & lightweight)
  if (!parsed.hasThinking) {
    return (
      <div className={`ev-model-output ${className}`.trim()}>
        <pre className="ev-pre ev-model-output-pre">{parsed.raw}</pre>
      </div>
    );
  }

  // Full mode — reasoning output split cleanly into Thinking + Final output (with Raw toggle)
  return (
    <div className={`ev-model-output has-thinking ${className}`.trim()}>
      <div className="ev-model-output-bar">
        <div className="ev-model-output-bar-left">
          <span className="ev-badge info ev-think-pill">
            <Icon name="sparkles" size={11} />
            {t('modelOutput.reasoningBadge')}
          </span>
          {isTruncated ? (
            <span className="ev-badge warn">{t('modelOutput.truncatedBadge')}</span>
          ) : null}
        </div>
        <div className="ev-model-output-bar-actions">
          {showRawToggle ? (
            <Button
              variant="chip"
              size="sm"
              icon="code-xml"
              aria-pressed={showRaw}
              onClick={() => setShowRaw((v) => !v)}
            >
              {showRaw ? t('modelOutput.viewFormatted') : t('modelOutput.viewRaw')}
            </Button>
          ) : null}
          {showCopy ? (
            <Button
              variant="ghost"
              size="sm"
              icon={copiedWhich === 'all' ? 'check' : 'copy'}
              onClick={(e) => void handleCopy('all', showRaw ? parsed.raw : (parsed.answer || parsed.raw), e)}
            >
              {copiedWhich === 'all' ? t('common.copied') : t('common.copy')}
            </Button>
          ) : null}
        </div>
      </div>

      {showRaw ? (
        <pre className="ev-pre ev-model-output-pre">{parsed.raw}</pre>
      ) : (
        <>
          <div className={`ev-thinking-box${thinkingOpen ? ' open' : ''}`}>
            <div className="ev-thinking-head">
              <Button
                variant="plain"
                className="ev-thinking-toggle"
                aria-expanded={thinkingOpen}
                onClick={() => setThinkingOpen((v) => !v)}
              >
                <Icon name="sparkles" size={14} className="ev-thinking-spark" />
                <span className="ev-thinking-title">{t('modelOutput.thinkingLabel')}</span>
                <span className="ev-thinking-meta">
                  {t('modelOutput.charCount', { n: parsed.thinking.length.toLocaleString() })}
                </span>
                <Icon name="chevron-down" size={14} className="ev-thinking-chevron" />
              </Button>
              {showCopy && thinkingOpen && parsed.thinking ? (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={copiedWhich === 'thinking' ? 'check' : 'copy'}
                  onClick={(e) => void handleCopy('thinking', parsed.thinking, e)}
                >
                  {copiedWhich === 'thinking' ? t('common.copied') : t('modelOutput.copyThinking')}
                </Button>
              ) : null}
            </div>
            {thinkingOpen ? (
              <div className="ev-thinking-body">
                {parsed.thinking || t('modelOutput.emptyThinking')}
              </div>
            ) : null}
          </div>

          <div className="ev-final-output-box">
            <div className="ev-final-output-head">
              <span className="ev-final-output-title">
                <Icon name="message-square-text" size={14} />
                {t('modelOutput.finalOutputLabel')}
              </span>
              {showCopy && parsed.answer ? (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={copiedWhich === 'answer' ? 'check' : 'copy'}
                  onClick={(e) => void handleCopy('answer', parsed.answer, e)}
                >
                  {copiedWhich === 'answer' ? t('common.copied') : t('modelOutput.copyAnswer')}
                </Button>
              ) : null}
            </div>
            {parsed.answer ? (
              <pre className="ev-pre ev-final-output-pre">{parsed.answer}</pre>
            ) : (
              <div className="ev-final-output-missing">
                <Icon name="triangle-alert" size={14} />
                <span>
                  {isTruncated
                    ? t('modelOutput.noFinalTruncated')
                    : t('modelOutput.noFinalEmpty')}
                </span>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
