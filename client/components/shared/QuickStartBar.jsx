import React from 'react';
import { Button } from './Button.jsx';
import { Icon } from '../icons/Icon.js';
import { useI18n } from '../../lib/i18n.js';

/**
 * Compact, dismissible 4-step Quick-Start progression strip shown until the user
 * completes their first Full evaluation (or explicitly dismisses it).
 */
export function QuickStartBar({
  readyTargetsCount,
  benchmarksCount,
  runsCount,
  hasFullRun,
  activeTab,
  busy,
  onSwitchTab,
  onQuickSmoke,
  onQuickFull,
  onDismiss,
}) {
  const { t } = useI18n();
  if (hasFullRun) return null;

  const step1Done = readyTargetsCount > 0;
  const step2Done = benchmarksCount > 0;
  const step3Done = runsCount > 0;
  const currentIndex = !step1Done ? 0 : !step2Done ? 1 : !step3Done ? 2 : 3;

  const steps = [
    { id: 'targets', label: t('quickstart.step1'), done: step1Done, onClick: () => onSwitchTab('targets') },
    { id: 'benchmarks', label: t('quickstart.step2'), done: step2Done, onClick: () => onSwitchTab('benchmarks') },
    { id: 'smoke', label: t('quickstart.step3'), done: step3Done, onClick: () => onSwitchTab('launch') },
    { id: 'full', label: t('quickstart.step4'), done: hasFullRun, onClick: () => (step3Done ? onQuickFull() : onSwitchTab('launch')) },
  ];

  const primaryAction = !step1Done
    ? { label: t('quickstart.ctaConnect'), icon: 'plug', onClick: () => onSwitchTab('targets'), disabled: activeTab === 'targets' }
    : !step2Done
      ? { label: t('quickstart.ctaBenchmark'), icon: 'layers', onClick: () => onSwitchTab('benchmarks'), disabled: activeTab === 'benchmarks' }
      : !step3Done
        ? { label: t('quickstart.ctaSmoke'), icon: 'play', onClick: onQuickSmoke, disabled: busy }
        : { label: t('quickstart.ctaFull'), icon: 'play', onClick: onQuickFull, disabled: busy };

  return (
    <section className="ev-quickstart" aria-label={t('quickstart.aria')}>
      <div className="ev-quickstart-label">
        <Icon name="sparkles" size={15} />
        <strong>{t('quickstart.title')}</strong>
      </div>
      <ol className="ev-quickstart-steps">
        {steps.map((step, idx) => {
          const isCurrent = idx === currentIndex;
          return (
            <li key={step.id} className={step.done ? 'done' : isCurrent ? 'current' : ''}>
              <Button
                variant="plain"
                className="ev-quickstart-step"
                aria-current={isCurrent ? 'step' : undefined}
                onClick={step.onClick}
              >
                <span className="ev-quickstart-dot" aria-hidden="true">
                  {step.done ? <Icon name="check" size={12} /> : idx + 1}
                </span>
                <span>{step.label}</span>
              </Button>
            </li>
          );
        })}
      </ol>
      <div className="ev-quickstart-actions">
        {!primaryAction.disabled || busy ? (
          <Button
            variant="primary"
            size="sm"
            icon={primaryAction.icon}
            loading={busy && step1Done && step2Done}
            disabled={primaryAction.disabled}
            onClick={primaryAction.onClick}
          >
            {primaryAction.label}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          icon="x"
          aria-label={t('quickstart.dismiss')}
          title={t('quickstart.dismiss')}
          onClick={onDismiss}
        />
      </div>
    </section>
  );
}
