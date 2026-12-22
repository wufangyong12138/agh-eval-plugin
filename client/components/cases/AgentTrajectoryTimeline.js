import React from 'react';
import { useI18n } from '../../lib/i18n.js';
import { parseModelOutput } from '../../lib/thinkingParser.js';
import { ModelOutput } from '../shared/ModelOutput.jsx';

const h = React.createElement;

function tryParseAgentSession(responsePreview) {
  if (!responsePreview || typeof responsePreview !== 'string') return null;
  const trimmed = responsePreview.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && Array.isArray(parsed.trajectory) && parsed.trajectory.length > 0) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

/** Visual multi-step Agent tool-call timeline for `agent_session` runs (LangSmith / Phoenix style). */
export function AgentTrajectoryTimeline({ responsePreview }) {
  const { t } = useI18n();
  const session = tryParseAgentSession(responsePreview);
  if (!session) return null;

  return h(
    'div',
    {
      style: {
        marginBottom: '12px',
        padding: '10px 12px',
        borderRadius: '8px',
        border: '1px solid var(--ev-border)',
        background: 'var(--ev-surface)',
      },
    },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', fontSize: '12px' } },
      h('strong', null, t('trajectory.title', { n: session.trajectory.length })),
      h('span', { className: 'ev-badge info' }, t('trajectory.badge')),
    ),
    h(
      'div',
      { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '8px' } },
      ...session.trajectory.flatMap((step, idx) => [
        h(
          'div',
          {
            key: `step-${idx}`,
            style: {
              padding: '6px 10px',
              borderRadius: '6px',
              background: 'var(--ev-subtle)',
              border: '1px solid var(--ev-border)',
              fontSize: '11.5px',
            },
          },
          h('div', { style: { fontWeight: 700, color: 'var(--ev-brand)' } }, `Turn #${step.turn ?? idx + 1} · ${step.name}`),
          step.arguments && Object.keys(step.arguments).length > 0
            ? h('div', { className: 'ev-mono', style: { fontSize: '10.5px', color: 'var(--ev-muted)', marginTop: '2px' } }, JSON.stringify(step.arguments))
            : null,
        ),
        idx < session.trajectory.length - 1
          ? h('span', { key: `arrow-${idx}`, style: { color: 'var(--ev-faint)', fontWeight: 700 } }, '→')
          : null,
      ]),
    ),
    session.finalAnswer
      ? parseModelOutput(session.finalAnswer).hasThinking
        ? h(
            'div',
            { style: { marginTop: '4px' } },
            h(ModelOutput, { text: session.finalAnswer, showRawToggle: false }),
          )
        : h(
            'div',
            { style: { padding: '6px 10px', borderRadius: '6px', background: 'rgba(22, 163, 74, 0.08)', fontSize: '12px' } },
            h('strong', null, t('trajectory.finalAnswer')),
            h('span', null, session.finalAnswer),
          )
      : null,
  );
}
