import { Button } from './Button.jsx';
import React from 'react';
import { copyText } from '../../lib/exports.js';
import { useI18n } from '../../lib/i18n.js';
import { parseModelOutput } from '../../lib/thinkingParser.js';

const h = React.createElement;

function tryPrettyJson(text) {
  if (typeof text !== 'string') return null;
  const t = text.trim();
  if (!(t.startsWith('{') || t.startsWith('['))) return null;
  try {
    return JSON.stringify(JSON.parse(t), null, 2);
  } catch {
    return null;
  }
}

/**
 * Readable, expandable, copyable text & JSON preview component.
 * Replaces brutal single-line ellipsis truncation in tables and raw unformatted blocks in drawers.
 */
export function TextPreview({
  text,
  clampLines = 2,
  maxChars = 140,
  mono = false,
  allowPrettyJson = true,
  emptyLabel,
  compact = false,
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = React.useState(false);
  const [pretty, setPretty] = React.useState(true);
  const [copied, setCopied] = React.useState(false);
  const copyTimerRef = React.useRef(null);
  React.useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const raw =
    text === null || text === undefined
      ? ''
      : typeof text === 'string'
        ? text
        : JSON.stringify(text, null, 2);

  if (!raw.trim()) {
    return h('span', { style: { color: 'var(--ev-faint)', fontSize: '12px' } }, emptyLabel ?? t('common.empty'));
  }

  const parsedThinking = parseModelOutput(raw);
  const hasThinking = parsedThinking.hasThinking;
  const thinkingFallback = compact ? '—' : t('preview.thinkingCollapsed');
  const collapsedText = hasThinking
    ? parsedThinking.answer || thinkingFallback
    : raw;
  const prettyJson = allowPrettyJson ? tryPrettyJson(raw) : null;
  const lineCount = raw.split(/\r?\n/).length;
  const hasDetails = raw.length > maxChars || lineCount > clampLines || Boolean(prettyJson) || hasThinking;
  // The report table opens Inspect from the row. Only standalone previews expand inline.
  const canExpand = !compact && hasDetails;
  const displayText = expanded && prettyJson && pretty ? prettyJson : raw;

  const handleCopy = async (e) => {
    e.stopPropagation();
    const ok = await copyText(displayText);
    if (ok) {
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1400);
    }
  };

  return h(
    'div',
    {
      className: 'ev-text-preview',
      onClick: canExpand ? (e) => e.stopPropagation() : undefined,
    },
    expanded
      ? h(
          'pre',
          { className: 'ev-pre ev-preview-expanded' },
          displayText,
        )
      : h(
          'div',
          {
            className: `${mono ? 'ev-mono ' : ''}ev-clamp-${clampLines}`,
            style: { color: compact ? 'var(--ev-muted)' : 'var(--ev-text)', fontSize: '12px', lineHeight: 1.5 },
          },
          collapsedText,
        ),
    hasDetails || !compact
      ? h(
          'div',
          { className: 'ev-preview-actions' },
          canExpand
            ? h(
                Button,
                {
                  variant: 'plain', className: 'ev-preview-link',
                  onClick: (e) => {
                    e.stopPropagation();
                    setExpanded((v) => !v);
                  },
                },
                expanded
                  ? t('common.collapse')
                  : hasThinking
                    ? t('preview.expandThinking', { n: raw.length })
                    : t('preview.expand', { n: raw.length }),
              )
            : null,
          expanded && prettyJson
            ? h(
                Button,
                {
                  variant: 'plain', className: 'ev-preview-link',
                  onClick: (e) => {
                    e.stopPropagation();
                    setPretty((v) => !v);
                  },
                },
                pretty ? t('preview.rawLine') : t('preview.formatJson'),
              )
            : null,
          h(
            Button,
            {
              variant: 'plain', className: 'ev-preview-link',
              icon: copied ? 'check' : 'copy', size: 'sm',
              onClick: handleCopy,
            },
            copied ? t('common.copied') : t('common.copy'),
          ),
        )
      : null,
  );
}
