import React from 'react';
import { Button } from '../shared/Button.jsx';
import { Dropdown } from '../shared/Dropdown.jsx';
import { Icon } from '../icons/Icon.js';
import { TextPreview } from '../shared/TextPreview.js';
import { MAP_AUTO, MAP_NONE } from '../../lib/uploadParser.js';
import { useI18n } from '../../lib/i18n.js';

/**
 * Live client-side 5-row upload preview & column mapper (prompt, expected, tags, caseId).
 * Uses only shared design-system components (Dropdown, Button, Icon, TextPreview).
 */
export function UploadPreviewMapper({ parsed, columnMap, onChangeColumnMap, onResetColumnMap }) {
  const { t } = useI18n();
  if (!parsed || parsed.empty) return null;

  const { format, columns, totalRows, validCount, skippedCount, isCanonical, autoMap, effectiveMap, previewRows, error } = parsed;

  const isCustomized =
    !isCanonical &&
    columnMap &&
    ((columnMap.prompt && columnMap.prompt !== autoMap.prompt) ||
      (columnMap.expected && columnMap.expected !== autoMap.expected) ||
      (columnMap.tags && columnMap.tags !== autoMap.tags) ||
      (columnMap.caseId && columnMap.caseId !== autoMap.caseId));

  const colOptions = columns.map((col) => ({ value: col, label: col }));
  const promptOptions =
    effectiveMap.prompt
      ? colOptions
      : [{ value: '', label: t('bm.mapSelectPrompt') }, ...colOptions];
  const expectedOptions = [{ value: MAP_NONE, label: t('bm.mapNone') }, ...colOptions];
  const tagsOptions = [{ value: MAP_NONE, label: t('bm.mapNone') }, ...colOptions];
  const caseIdOptions = [{ value: MAP_AUTO, label: t('bm.mapAutoId') }, ...colOptions];

  const updateField = (key) => (val) => {
    onChangeColumnMap((prev) => ({ ...(prev ?? {}), [key]: val }));
  };

  return (
    <div className="ev-upload-preview" aria-label={t('bm.uploadPreviewTitle')}>
      <div className="ev-upload-preview-head">
        <div className="ev-upload-preview-title">
          <Icon name="table" size={14} />
          <strong>{t('bm.uploadPreviewTitle')}</strong>
          <span className="ev-badge neutral">{String(format || 'auto').toUpperCase()}</span>
          {!error ? (
            <span className={`ev-badge ${validCount > 0 ? 'pass' : 'fail'}`}>
              {t('bm.uploadValidBadge', { valid: validCount, total: totalRows })}
            </span>
          ) : null}
          {!error && skippedCount > 0 ? (
            <span className="ev-badge warn">{t('bm.uploadSkippedBadge', { n: skippedCount })}</span>
          ) : null}
        </div>
        {isCustomized ? (
          <Button variant="chip" size="sm" icon="refresh-cw" onClick={onResetColumnMap}>
            {t('bm.mapResetAuto')}
          </Button>
        ) : null}
      </div>

      {error ? (
        <div className="ev-upload-preview-err" role="alert">
          <Icon name="triangle-alert" size={15} />
          <span>{error}</span>
        </div>
      ) : null}

      {!error && isCanonical ? (
        <div className="ev-upload-canonical">
          <Icon name="circle-check" size={14} />
          <span>{t('bm.uploadCanonicalHint')}</span>
        </div>
      ) : null}

      {!error && !isCanonical && columns.length > 0 ? (
        <div className="ev-upload-mapper-grid">
          <Dropdown
            id="ev-map-prompt"
            label={t('bm.mapPromptLabel')}
            value={effectiveMap.prompt || ''}
            onValueChange={updateField('prompt')}
            options={promptOptions}
          />
          <Dropdown
            id="ev-map-expected"
            label={t('bm.mapExpectedLabel')}
            value={effectiveMap.expected || MAP_NONE}
            onValueChange={updateField('expected')}
            options={expectedOptions}
          />
          <Dropdown
            id="ev-map-tags"
            label={t('bm.mapTagsLabel')}
            value={effectiveMap.tags || MAP_NONE}
            onValueChange={updateField('tags')}
            options={tagsOptions}
          />
          <Dropdown
            id="ev-map-caseid"
            label={t('bm.mapCaseIdLabel')}
            value={effectiveMap.caseId || MAP_AUTO}
            onValueChange={updateField('caseId')}
            options={caseIdOptions}
          />
        </div>
      ) : null}

      {!error && !isCanonical && !effectiveMap.prompt ? (
        <div className="ev-upload-preview-err" role="alert">
          <Icon name="triangle-alert" size={15} />
          <span>{t('bm.mapPromptMissing')}</span>
        </div>
      ) : null}

      {!error && previewRows.length > 0 ? (
        <>
          <div className="ev-table-scroll">
            <table className="ev-table ev-upload-preview-table">
              <thead>
                <tr>
                  <th>{t('bm.mapColId')}</th>
                  <th>{t('bm.previewColPrompt')}</th>
                  <th>{t('bm.previewColRef')}</th>
                  <th>{t('bm.mapColTags')}</th>
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row) => (
                  <tr key={`${row.rowNum}-${row.caseId}`} className={row.valid ? undefined : 'ev-upload-row-skip'}>
                    <td className="ev-mono" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {row.caseId}
                    </td>
                    <td style={{ maxWidth: '340px' }}>
                      {row.valid ? (
                        <TextPreview text={row.prompt} clampLines={2} maxChars={120} />
                      ) : (
                        <span className="ev-badge warn">{t('bm.uploadRowSkipped')}</span>
                      )}
                    </td>
                    <td style={{ maxWidth: '220px' }}>
                      {row.expected ? (
                        <TextPreview text={row.expected} clampLines={2} maxChars={80} mono />
                      ) : (
                        <span className="ev-muted-cell">—</span>
                      )}
                    </td>
                    <td>
                      {row.tags.length > 0 ? (
                        <div className="ev-upload-tags">
                          {row.tags.map((tg) => (
                            <span key={tg} className="ev-badge neutral">{tg}</span>
                          ))}
                        </div>
                      ) : (
                        <span className="ev-muted-cell">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalRows > previewRows.length ? (
            <div className="ev-upload-preview-foot">
              {t('bm.uploadPreviewMore', { shown: previewRows.length, total: totalRows })}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
