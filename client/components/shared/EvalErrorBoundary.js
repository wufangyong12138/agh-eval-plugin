import { Button } from './Button.jsx';
import React from 'react';
import { copyText } from '../../lib/exports.js';
import { I18nContext, resolveLocale, translate } from '../../lib/i18n.js';

const h = React.createElement;

/**
 * React ErrorBoundary isolating Eval Studio from unexpected UI/data exceptions
 * so a malformed payload or transient error never blanks the AGH host pane.
 */
export class EvalErrorBoundary extends React.Component {
  static contextType = I18nContext;

  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '', errorStack: '', copied: false };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : String(error ?? 'Unknown render error'),
      errorStack: error instanceof Error ? (error.stack ?? '') : '',
    };
  }

  componentDidCatch(error, info) {
    if (typeof console !== 'undefined' && console.error) {
      console.error('[AGH Eval Studio ErrorBoundary]', error, info?.componentStack ?? '');
    }
  }

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '', errorStack: '', copied: false });
  };

  handleCopyStack = async () => {
    const text = `AGH Eval Studio UI Error:\n${this.state.errorMessage}\n\n${this.state.errorStack}`;
    try {
      const ok = await copyText(text);
      if (ok) this.setState({ copied: true });
    } catch {
      // ignore clipboard errors
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const locale = this.context?.locale ?? resolveLocale();
    const t = (key, params) => translate(locale, key, params);

    return h(
      'div',
      { className: 'agh-eval-studio', style: { padding: '24px' } },
      h(
        'div',
        {
          className: 'ev-card',
          style: {
            maxWidth: '680px',
            margin: '32px auto',
            border: '1px solid rgba(220, 38, 38, 0.35)',
            boxShadow: '0 8px 24px rgba(220, 38, 38, 0.08)',
          },
        },
        h(
          'div',
          { className: 'ev-card-head', style: { marginBottom: '12px', flexWrap: 'wrap' } },
          h('h3', { className: 'ev-card-title', style: { color: 'var(--ev-danger)', flex: '1 1 240px' } }, t('errBoundary.title')),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            h(Button, { variant: 'primary', size: 'sm', icon: 'refresh-cw', onClick: this.handleRecover }, t('errBoundary.recover')),
            h(
              Button,
              { size: 'sm', icon: this.state.copied ? 'check' : 'copy', onClick: this.handleCopyStack },
              this.state.copied ? t('errBoundary.copied') : t('errBoundary.copy'),
            ),
          ),
        ),
        h(
          'p',
          { style: { fontSize: '13px', color: 'var(--ev-muted)', margin: '0 0 12px', lineHeight: 1.6 } },
          t('errBoundary.desc'),
        ),
        h(
          'div',
          {
            className: 'ev-mono',
            style: {
              padding: '10px 12px',
              borderRadius: '8px',
              background: 'var(--ev-danger-bg)',
              color: 'var(--ev-danger)',
              fontSize: '12px',
              wordBreak: 'break-word',
            },
          },
          this.state.errorMessage,
        ),
        this.state.errorStack
          ? h(
              'details',
              { style: { marginTop: '10px', fontSize: '11.5px', color: 'var(--ev-muted)' } },
              h('summary', { style: { cursor: 'pointer', fontWeight: 600 } }, t('errBoundary.stack')),
              h(
                'pre',
                {
                  className: 'ev-mono',
                  style: {
                    marginTop: '8px',
                    padding: '10px',
                    borderRadius: '6px',
                    background: 'var(--ev-subtle)',
                    overflowX: 'auto',
                    maxHeight: '220px',
                    fontSize: '11px',
                  },
                },
                this.state.errorStack,
              ),
            )
          : null,
      ),
    );
  }
}
