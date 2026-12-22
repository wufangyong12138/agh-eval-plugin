import React from 'react';
import { useI18n } from '../../lib/i18n.js';

/**
 * Shimmer skeleton placeholders for report & case-table loading states.
 * Respects prefers-reduced-motion via CSS in client/styles.css.
 */
export function ReportSkeleton() {
  const { t } = useI18n();
  return (
    <div className="ev-skeleton-report" role="status" aria-busy="true" aria-label={t('common.loadingReport')}>
      <div className="ev-skeleton-head">
        <div className="ev-skeleton-stack">
          <div className="ev-skel ev-skel-title" />
          <div className="ev-skel ev-skel-meta" />
        </div>
        <div className="ev-skeleton-actions">
          <div className="ev-skel ev-skel-btn" />
          <div className="ev-skel ev-skel-btn" />
          <div className="ev-skel ev-skel-btn-sm" />
        </div>
      </div>

      <div className="ev-skel ev-skel-banner" />

      <div className="ev-kpi-grid">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="ev-kpi ev-skeleton-kpi">
            <div className="ev-skel ev-skel-label" />
            <div className="ev-skel ev-skel-val" />
            <div className="ev-skel ev-skel-sub" />
          </div>
        ))}
      </div>

      <div className="ev-report-charts">
        <div className="ev-card ev-skeleton-chart">
          <div className="ev-skel ev-skel-label" />
          <div className="ev-skel ev-skel-bar" />
          <div className="ev-skel ev-skel-bar short" />
          <div className="ev-skel ev-skel-bar mid" />
        </div>
        <div className="ev-card ev-skeleton-chart">
          <div className="ev-skel ev-skel-label" />
          <div className="ev-skeleton-cols">
            <div className="ev-skel" style={{ height: '65%' }} />
            <div className="ev-skel" style={{ height: '90%' }} />
            <div className="ev-skel" style={{ height: '42%' }} />
            <div className="ev-skel" style={{ height: '28%' }} />
            <div className="ev-skel" style={{ height: '55%' }} />
          </div>
        </div>
      </div>

      <div className="ev-card">
        <CaseTableSkeleton rows={4} />
      </div>
    </div>
  );
}

export function CaseTableSkeleton({ rows = 5 }) {
  const { t } = useI18n();
  return (
    <div className="ev-skeleton-table" role="status" aria-busy="true" aria-label={t('common.loadingCases')}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="ev-skeleton-row">
          <div className="ev-skel ev-skel-cell-id" />
          <div className="ev-skel ev-skel-cell-badge" />
          <div className="ev-skel ev-skel-cell-body" />
          <div className="ev-skel ev-skel-cell-lat" />
        </div>
      ))}
    </div>
  );
}
