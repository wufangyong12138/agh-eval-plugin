import React from 'react';
import { translate } from '../../lib/i18n.js';

const h = React.createElement;

export function renderFormattedInput(input, locale = 'zh-CN') {
  if (!input) return '—';
  if (typeof input.prompt === 'string' && input.prompt.trim()) return input.prompt;
  if (Array.isArray(input.messages) && input.messages.length > 0) {
    const shown = input.messages.slice(-3);
    const hidden = input.messages.length - shown.length;
    return h(
      'div',
      { className: 'ev-msg-list' },
      hidden > 0
        ? h('div', { style: { fontSize: '11px', color: 'var(--ev-faint)' } }, translate(locale, 'input.omittedPrefix', { n: hidden }))
        : null,
      ...shown.map((m, i) =>
        h(
          'div',
          { key: i, className: 'ev-msg-row' },
          h('span', { className: `ev-msg-role ${m.role}` }, m.role === 'system' ? 'SYS' : m.role === 'assistant' ? 'ASST' : 'USER'),
          h('span', null, m.content),
        ),
      ),
    );
  }
  return JSON.stringify(input);
}
