import React from 'react';
import { useI18n } from '../../lib/i18n.js';

const h = React.createElement;

export function DatasetQualityStrip({ cases }) {
  const { t } = useI18n();
  const rows = cases ?? [];
  const prompts = rows.map((cs) =>
    cs.input?.prompt ?? (cs.input?.messages ? cs.input.messages.map((m) => m.content).join('\n') : ''),
  );
  const uniquePrompts = new Set(prompts.map((p) => p.trim().toLowerCase()).filter(Boolean));
  const dupCount = Math.max(0, prompts.filter((p) => p.trim()).length - uniquePrompts.size);
  const missingRefCount = rows.filter((cs) => cs.reference?.expected === undefined && !cs.reference?.schema).length;
  const taggedCount = rows.filter((cs) => (cs.tags ?? []).length > 0).length;
  const tagCoverage = rows.length > 0 ? Math.round((taggedCount / rows.length) * 100) : 0;
  const lengths = prompts.map((p) => p.length);
  const avgLen = lengths.length ? Math.round(lengths.reduce((a, b) => a + b, 0) / lengths.length) : 0;
  const maxLen = lengths.length ? Math.max(...lengths) : 0;
  const estTokens = Math.max(1, Math.round(avgLen / 3));

  return h(
    'div',
    {
      className: 'ev-banner',
      style: { marginBottom: '10px', padding: '7px 12px', fontSize: '12px', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' },
    },
    h('strong', null, t('quality.title')),
    h('span', { className: `ev-badge ${dupCount === 0 ? 'pass' : 'warn'}` }, dupCount === 0 ? t('quality.zeroDup') : t('quality.dupCount', { n: dupCount })),
    h('span', { className: `ev-badge ${missingRefCount === 0 ? 'pass' : 'warn'}` }, missingRefCount === 0 ? t('quality.refComplete') : t('quality.missingRef', { n: missingRefCount })),
    h('span', { className: 'ev-badge neutral' }, t('quality.tagCoverage', { pct: tagCoverage })),
    h('span', { style: { color: 'var(--ev-muted)' } }, t('quality.avgLen', { avg: avgLen, tok: estTokens, max: maxLen })),
  );
}
