import { Button } from '../components/shared/Button.jsx';
import { Dropdown } from '../components/shared/Dropdown.jsx';
import { Input, NumberInput, TextArea } from '../components/shared/Input.jsx';
import React from 'react';
import { Icon } from '../components/icons/Icon.js';
import { copyText, getStarterBenchmarkTemplate } from '../lib/exports.js';
import { lookupLabel, useI18n } from '../lib/i18n.js';
import { OpenCatalogCards } from '../components/benchmarks/OpenCatalogCards.js';
import { DatasetQualityStrip } from '../components/benchmarks/DatasetQualityStrip.js';
import { UploadPreviewMapper } from '../components/benchmarks/UploadPreviewMapper.jsx';
import { TextPreview } from '../components/shared/TextPreview.js';
import { renderFormattedInput } from '../components/benchmarks/FormattedInput.js';
import { buildColumnMapPayload, parseUploadDataset } from '../lib/uploadParser.js';

export function BenchmarksView({
  benchmarks,
  catalog,
  targets,
  candidateTargetId,
  setBenchmarkVersionId,
  uploadName,
  setUploadName,
  uploadFormat,
  setUploadFormat,
  uploadGrader,
  setUploadGrader,
  uploadExtractor,
  setUploadExtractor,
  uploadContent,
  setUploadContent,
  uploadFileName,
  uploadColumnMap,
  setUploadColumnMap,
  uploading,
  deletingBenchmarkId,
  onUploadFileSelect,
  onUploadBenchmark,
  onDeleteBenchmark,
  importKind,
  setImportKind,
  importRef,
  setImportRef,
  importGitRef,
  setImportGitRef,
  importSubDir,
  setImportSubDir,
  importName,
  setImportName,
  importMaxCases,
  setImportMaxCases,
  onImport,
  envStatuses,
  envBusyId,
  onCheckBenchmarkEnv,
  onDeployBenchmarkEnv,
  previewVersionId,
  previewCases,
  setPreviewCases,
  previewSearch,
  setPreviewSearch,
  previewTag,
  setPreviewTag,
  onPreviewBenchmark,
  onInvokeEffect,
  onRefreshAll,
  onSwitchTab,
  busy,
  notify,
}) {
  const { locale, t, isEn } = useI18n();
  const [pullingCatalog, setPullingCatalog] = React.useState(false);
  const [removingVersionId, setRemovingVersionId] = React.useState('');
  const parsedUpload = React.useMemo(
    () => parseUploadDataset(uploadContent, uploadFormat, uploadColumnMap, 5),
    [uploadContent, uploadFormat, uploadColumnMap],
  );
  const canCreateSnapshot =
    Boolean(uploadContent.trim()) && !parsedUpload.error && parsedUpload.validCount > 0;
  const allSampleRows = Array.isArray(previewCases)
    ? previewCases
    : previewCases?.sampleCases ?? previewCases?.cases ?? [];
  const previewAllTags = [...new Set(allSampleRows.flatMap((cs) => cs.tags ?? []))].sort();
  const sampleRows = allSampleRows.filter((cs) => {
    if (previewTag && !(cs.tags ?? []).includes(previewTag)) return false;
    if (previewSearch.trim()) {
      const q = previewSearch.trim().toLowerCase();
      const hay = `${cs.caseId} ${cs.input?.prompt ?? ''} ${JSON.stringify(cs.reference?.expected ?? '')} ${(cs.tags ?? []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });


  const preview = previewCases ? (
        <div className="ev-card ev-library-preview">
          <div className="ev-card-head" style={{ flexWrap: 'wrap' }}>
            <h3 className="ev-card-title">
              {benchmarks.find((b)=>b.versionId===previewVersionId)?.name || previewVersionId}
              <span className="ev-badge neutral">{sampleRows.length} / {allSampleRows.length}</span>
            </h3>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <Input
                style={{ width: '248px', maxWidth: '100%' }} aria-label={t('bm.previewSearchPh')}
                value={previewSearch}
                onChange={(e) => setPreviewSearch(e.target.value)}
                placeholder={t('bm.previewSearchPh')}
              />
              <Button icon="x" onClick={() => setPreviewCases(null)}>
                {t('bm.previewClose')}
              </Button>
            </div>
          </div>

          <DatasetQualityStrip cases={allSampleRows} />

          {previewAllTags.length > 0 ? (
            <div className="ev-chips">
              <Button variant="chip" aria-pressed={!previewTag} onClick={() => setPreviewTag('')}>
                {t('bm.previewAllTags', { n: allSampleRows.length })}
              </Button>
              {previewAllTags.map((tg) => (
                <Button
                  key={tg}
                  variant="chip" aria-pressed={previewTag === tg}
                  onClick={() => setPreviewTag(previewTag === tg ? '' : tg)}
                >
                  {`#${tg}`}
                </Button>
              ))}
            </div>
      ) : null}

          <div className="ev-table-scroll">
            <table className="ev-table">
              <thead>
                <tr>
                  <th>Case ID</th>
                  <th>{t('bm.previewColPrompt')}</th>
                  <th>{t('bm.previewColRef')}</th>
                  <th>{isEn?'Extractor / Grader':'提取器 / 评分器'}</th>
                  <th>{isEn?'Tags':'标签'}</th>
                </tr>
              </thead>
              <tbody>
                {sampleRows.length===0 && <tr><td colSpan={5} className="ev-library-empty">{isEn?'No cases match these filters.':'没有匹配筛选条件的用例。'}</td></tr>}
                {sampleRows.map((cs) => (
                  <tr key={cs.caseId}>
                    <td className="ev-mono" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {cs.caseId}
                    </td>
                    <td style={{ maxWidth: '460px' }}>
                      {typeof cs.input?.prompt === 'string' && cs.input.prompt.trim() ? (
                        <TextPreview text={cs.input.prompt} clampLines={3} maxChars={140} />
                      ) : (
                        renderFormattedInput(cs.input, locale)
                      )}
                    </td>
                    <td style={{ maxWidth: '240px' }}>
                      <TextPreview text={cs.reference?.expected ?? cs.reference ?? ''} clampLines={2} maxChars={90} mono />
                    </td>
                    <td className="ev-mono" style={{ fontSize: '11px', color: 'var(--ev-muted)', whiteSpace: 'nowrap' }}>
                      {`${cs.extractor?.type ?? 'default'} / ${cs.grader?.type ?? 'default'}`}
                    </td>
                    <td>
                      {(cs.tags ?? []).map((tg) => (
                        <span key={tg} className="ev-badge neutral" style={{ marginRight: '4px', marginBottom: '3px' }}>
                          {tg}
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null;

  const [panel, setPanel] = React.useState('');
  const toggle = (key) => setPanel(panel === key ? '' : key);
  return (
    <div className="ev-library">
      <div className="ev-library-head">
        <h3 className="ev-card-title">{isEn?'Saved snapshots':'已保存快照'} <span className="ev-badge neutral">{benchmarks.length}</span></h3>
        <div className="ev-library-actions">
          <Button icon="link" aria-expanded={panel==='import'} onClick={()=>toggle('import')}>
            {isEn?'Import':'导入'}
          </Button>
          <Button icon="upload" variant="primary" aria-expanded={panel==='upload'} onClick={()=>toggle('upload')}>
            {isEn?'Upload benchmark':'上传题集'}
          </Button>
        </div>
      </div>
      {panel === 'upload' && <section className="ev-card ev-library-upload">
        <div className="ev-card-head">
          <div>
            <h3 className="ev-card-title">{isEn?'Upload benchmark':'上传题集'}</h3>
            <p>{isEn?'Select a file or paste cases with a prompt and expected answer.':'选择文件或粘贴包含问题和参考答案的测试用例。'}</p>
          </div>
          <div className="ev-library-actions">
            <Button
              variant="chip"
              onClick={() => {
                setUploadName(t('bm.sampleJsonlName'));
                setUploadFormat('jsonl');
                setUploadGrader('contains');
                setUploadExtractor('trim_full_text');
                setUploadColumnMap?.({});
                setUploadContent(
                  (isEn
                    ? [
                        JSON.stringify({ caseId: 'my_01', prompt: 'Compute 15 * 16 exactly. Output only the number.', expected: '240', tags: ['math'] }),
                        JSON.stringify({ caseId: 'my_02', prompt: 'What is the capital of France?', expected: 'Paris', tags: ['knowledge'] }),
                        JSON.stringify({ caseId: 'my_03', prompt: 'Explain HTTP status code 429 in one sentence.', expected: 'Too Many Requests', tags: ['tech'] }),
                      ]
                    : [
                        JSON.stringify({ caseId: 'my_01', prompt: '计算 15 * 16 的精确结果，只输出数字。', expected: '240', tags: ['math'] }),
                        JSON.stringify({ caseId: 'my_02', prompt: '中国的首都是哪座城市？', expected: '北京', tags: ['knowledge'] }),
                        JSON.stringify({ caseId: 'my_03', prompt: '用一句话解释 HTTP 429 状态码的含义。', expected: '请求过多', tags: ['tech'] }),
                      ]
                  ).join('\n'),
                );
              }}
            >
              {isEn?'JSONL sample':t('bm.fillJsonl')}
            </Button>
            <Button
              variant="chip"
              onClick={() => {
                setUploadName(t('bm.sampleCsvName'));
                setUploadFormat('csv');
                setUploadGrader('contains');
                setUploadExtractor('trim_full_text');
                setUploadColumnMap?.({});
                setUploadContent(
                  (isEn
                    ? [
                        'id,prompt,expected,tags',
                        'csv_01,"Is 2026 a leap year? Answer Yes or No.",No,general',
                        'csv_02,"Which built-in Python function returns the length of a list?",len,coding',
                      ]
                    : [
                        'id,prompt,expected,tags',
                        'csv_01,"2026年是闰年吗？请回答是或否。",否,常识',
                        'csv_02,"Python 中用于查看列表长度的内置函数是什么？",len,编程',
                      ]
                  ).join('\n'),
                );
              }}
            >
              {isEn?'CSV sample':t('bm.fillCsv')}
            </Button>
          </div>
        </div>

        <label className="ev-library-drop" onDragOver={(e)=>e.preventDefault()}
          onDrop={(e)=>{e.preventDefault();if(e.dataTransfer?.files?.[0])onUploadFileSelect({target:{files:e.dataTransfer.files}});}}>
          <input type="file" accept=".jsonl,.json,.csv,.txt" aria-label={t('bm.fileLabel')} onChange={onUploadFileSelect} />
          <Icon name="cloud-upload" size={22}/>
          <strong>{uploadFileName || (isEn?'Drop a file or click to browse':'拖放文件或点击选择文件')}</strong>
          <span>JSONL · JSON · CSV · TXT</span>
        </label>
        <div className="ev-grid-2" style={{ marginBottom: '12px' }}>
          <div>
            <label className="ev-label" htmlFor="ev-bm-name">{isEn?'Benchmark name':'题集名称'}</label>
            <Input id="ev-bm-name"
              value={uploadName}
              onChange={(e) => setUploadName(e.target.value)}
              placeholder={t('bm.namePh')}
            />
          </div>
          <Dropdown id="ev-bm-formatLabel" label={t('bm.formatLabel')} value={uploadFormat}
            onValueChange={setUploadFormat} options={[
              { value: 'auto', label: t('bm.formatAuto') },
              { value: 'jsonl', label: t('bm.formatJsonl') },
              { value: 'json', label: t('bm.formatJson') },
              { value: 'csv', label: t('bm.formatCsv') },
            ]}/>
        </div>

        <div className="ev-grid-2" style={{ marginBottom: '10px' }}>
          <Dropdown id="ev-bm-graderLabel" label={t('bm.graderLabel')} value={uploadGrader}
            onValueChange={setUploadGrader} options={[
              { value: 'contains', label: t('bm.graderContains') },
              { value: 'exact_match', label: t('bm.graderExact') },
              { value: 'numeric_tolerance', label: t('bm.graderNum') },
              { value: 'math_equiv', label: t('bm.graderMath') },
              { value: 'semantic_f1', label: t('bm.graderF1') },
              { value: 'json_schema', label: t('bm.graderSchema') },
              { value: 'safety_guard', label: t('bm.graderSafety') },
            ].map(item => ({ ...item, detail: item.value }))}/>
          <Dropdown id="ev-bm-extractorLabel" label={t('bm.extractorLabel')} value={uploadExtractor}
            onValueChange={setUploadExtractor} options={[
              { value: 'trim_full_text', label: t('bm.extTrim') },
              { value: 'last_line', label: t('bm.extLastLine') },
              { value: 'choice_letter', label: t('bm.extChoice') },
              { value: 'boxed_latex', label: t('bm.extBoxed') },
              { value: 'json_code_block', label: t('bm.extJsonBlock') },
            ].map(item => ({ ...item, detail: item.value }))}/>
        </div>

        <div style={{ marginBottom: '10px' }}>
          <TextArea id="ev-bm-contentLabel" code spellCheck={false}
            label={t('bm.contentLabel', {
              file: uploadFileName ? t('bm.contentFileSuffix', { file: uploadFileName }) : '',
            })}
            rows={4}
            value={uploadContent}
            onChange={(e) => setUploadContent(e.target.value)}
            placeholder={t('bm.contentPh')}
          />
        </div>

        <UploadPreviewMapper
          parsed={parsedUpload}
          columnMap={uploadColumnMap}
          onChangeColumnMap={(next) => setUploadColumnMap?.(next)}
          onResetColumnMap={() => setUploadColumnMap?.({})}
        />

        <div className="ev-library-actions"><Button icon="x" onClick={()=>setPanel('')}>{isEn?'Close':'关闭'}</Button>
        <Button
          variant="primary"
          icon="upload" loading={uploading} disabled={!canCreateSnapshot}
          onClick={() => void onUploadBenchmark(buildColumnMapPayload(parsedUpload))}
        >
          {uploading ? t('bm.uploading') : isEn?'Create snapshot':t('bm.uploadBtn')}
        </Button></div>
      </section>}

      {/* Source import */}
      {panel === 'import' && <section className="ev-card ev-library-import">
        <div className="ev-card-head">
          <div>
            <h3 className="ev-card-title">{isEn?'Import a benchmark':'导入题集'}</h3>
            <p>{isEn?'Use a URL, a Git repository or a local folder.':'从在线链接、Git 仓库或本地文件夹导入。'}</p>
          </div>
          <Button icon="x" variant="ghost" size="sm" onClick={()=>setPanel('')} aria-label={isEn?'Close':'关闭'} />
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '10px', marginBottom: '10px' }}>
          <Button
            variant="chip"
            onClick={() => {
              setImportKind('url');
              setImportRef('https://github.com/openai/evals/blob/main/evals/registry/data/test_fuzzy_match/samples.jsonl');
              setImportName('OpenAI Evals Fuzzy Match (GitHub)');
              setImportMaxCases('50');
            }}
          >
            {t('bm.presetOpenai')}
          </Button>
          <Button
            variant="chip"
            onClick={() => {
              setImportKind('local');
              setImportRef('/tmp/hf-sft/benchmark');
            }}
          >
            {t('bm.presetLocalSft')}
          </Button>
          <Button
            variant="chip"
            onClick={() => {
              setImportKind('local');
              setImportRef('/tmp/agent-session-demo');
            }}
          >
            {t('bm.presetAgent')}
          </Button>
          <Button
            variant="chip"
            onClick={() => {
              setImportKind('local');
              setImportRef('/tmp/external-python-bench');
            }}
          >
            {t('bm.presetPython')}
          </Button>
          <Button
            size="sm" icon="copy"
            onClick={async () => {
              await copyText(getStarterBenchmarkTemplate(locale));
              notify(t('bm.templateCopied'), 'ok');
            }}
          >
            {t('bm.copyTemplate')}
          </Button>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
          <Dropdown className="ev-import-kind" aria-label={isEn ? 'Source type' : '来源类型'}
            value={importKind} onValueChange={setImportKind} options={[
              { value: 'url', label: t('bm.kindUrl') },
              { value: 'git', label: t('bm.kindGit') },
              { value: 'local', label: t('bm.kindLocal') },
            ]}/>
          <Input
            style={{ flex: 1, minWidth: 'min(100%, 250px)' }}
            aria-label={isEn?"Source URL or path":"来源链接或路径"} value={importRef}
            onChange={(e) => setImportRef(e.target.value)}
            placeholder={
              importKind === 'url' ? t('bm.refPhUrl') : importKind === 'git' ? t('bm.refPhGit') : t('bm.refPhLocal')
            }
          />
          <Button icon="import" variant="primary" disabled={busy || !importRef.trim()} onClick={() => void onImport()}>
            {t('bm.importBtn')}
          </Button>
          <Button
            icon="copy"
            disabled={!importRef.trim()}
            title={t('bm.copyImportCmdTitle')}
            onClick={async () => {
              const targetHint = candidateTargetId || targets[0]?.targetId || 'my-model';
              const cmd = t('bm.importCmd', { kind: importKind, ref: importRef.trim(), target: targetHint });
              const ok = await copyText(cmd);
              notify(ok ? t('bm.importCmdCopied') : cmd, 'ok');
            }}
          >
            {t('bm.copyImportCmdBtn')}
          </Button>
        </div>

        {importKind === 'url' ? (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <Input
              style={{ width: '260px', fontSize: '12px' }}
              aria-label={t('bm.importNamePh')} value={importName}
              onChange={(e) => setImportName(e.target.value)}
              placeholder={t('bm.importNamePh')}
            />
            <NumberInput min={1} max={5000} aria-label={t('bm.importMaxPh')}
              value={importMaxCases} onValueChange={setImportMaxCases} placeholder={t('bm.importMaxPh')} />
            <span style={{ fontSize: '11.5px', color: 'var(--ev-muted)' }}>{t('bm.importUrlHint')}</span>
          </div>
        ) : importKind === 'git' ? (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <Input
              style={{ width: '170px', fontSize: '12px' }}
              aria-label={t('bm.importGitRefPh')} value={importGitRef}
              onChange={(e) => setImportGitRef(e.target.value)}
              placeholder={t('bm.importGitRefPh')}
            />
            <Input
              style={{ width: '240px', fontSize: '12px' }}
              aria-label={t('bm.importSubDirPh')} value={importSubDir}
              onChange={(e) => setImportSubDir(e.target.value)}
              placeholder={t('bm.importSubDirPh')}
            />
            <span style={{ fontSize: '11.5px', color: 'var(--ev-muted)' }}>{t('bm.importGitHint')}</span>
          </div>
        ) : null}
      </section>}


      <section className="ev-card ev-library-saved">
        {benchmarks.length===0 && <div className="ev-library-empty">
          <Icon name="layers" size={23}/>
          <p>{isEn?'Upload a benchmark or import one from the catalog below.':'上传自建题集或从下方目录导入题集。'}</p>
        </div>}
        {benchmarks.map((b)=>(
          <div className="ev-library-snapshot" key={b.versionId}>
            <div className="ev-library-main">
              <span className="ev-library-glyph"><Icon name="layers" size={20}/></span>
              <div>
                <div className="ev-library-name"><strong>{b.name}</strong>
                  <span className="ev-badge neutral">{t('bm.caseCountBadge', { n: b.caseCount })}</span>
                </div>
                <p>{lookupLabel(t,'evalMode',b.evalMode)} · {b.manifest?.defaultGrader?.type ?? 'exact_match'} · {lookupLabel(t,'sourceKind',b.sourceKind)}</p>
              </div>
            </div>
            <div className="ev-library-actions">
              <Button icon="eye" size="sm" aria-expanded={!!previewCases && previewVersionId===b.versionId}
                onClick={()=>{const close=previewCases && previewVersionId===b.versionId;setPreviewCases(null);if(!close)void onPreviewBenchmark(b.versionId)}}>{isEn?'Preview':t('bm.btnPreview')}
              </Button>
                  {b.evalMode === 'external_runner' ? (
                    <Button
                      size="sm"
                      loading={envBusyId === b.versionId}
                      onClick={() => void onCheckBenchmarkEnv(b.versionId)}
                    >
                      {envBusyId === b.versionId ? t('bm.btnChecking') : t('bm.btnCheckEnv')}
                    </Button>
                  ) : null}
                  {b.evalMode === 'external_runner' ? (
                    <Button
                      size="sm"
                      loading={envBusyId === b.versionId}
                      onClick={() => void onDeployBenchmarkEnv(b.versionId)}
                    >
                      {envBusyId === b.versionId ? t('bm.btnDeploying') : t('bm.btnDeployEnv')}
                    </Button>
                  ) : null}
                  <Button icon="play"
                    size="sm"
                    onClick={() => {
                      setBenchmarkVersionId(b.versionId);
                      onSwitchTab('launch');
                    }}
                  >{t('bm.btnLaunch')}
                  </Button>
                  <Button
                    icon="trash-2"
                    variant="ghost"
                    size="sm"
                    className="ev-library-remove"
                    disabled={busy || deletingBenchmarkId === b.versionId}
                    title={t('bm.deleteTitle')}
                    aria-label={`${t('common.delete')} ${b.name}`}
                    onClick={() => setRemovingVersionId(removingVersionId === b.versionId ? '' : b.versionId)}
                  />
            </div>
            <div className="ev-library-metadata">
              <Button variant="plain" className="ev-library-copy" title={b.versionId}
                aria-label={(isEn ? 'Copy snapshot ID ' : '复制快照 ID ') + b.versionId} onClick={async()=>{
                const ok=await copyText(b.versionId);
                notify(ok?(isEn?'Snapshot ID copied':'已复制快照 ID'):(isEn?'Unable to copy':'复制失败'),ok?'ok':'warn');
              }}>
                <Icon name="fingerprint" size={14}/><span className="ev-mono">{b.versionId}</span><Icon name="copy" size={13}/>
              </Button>
              <span className="ev-library-source" title={b.sourceRef}>{b.sourceRef}</span>
            </div>
            {removingVersionId === b.versionId ? (
              <div className="ev-library-confirm" role="alert">
                <span>{t('bm.deleteConfirmPrompt', { name: b.name })}</span>
                <Button size="sm" onClick={() => setRemovingVersionId('')}>
                  {isEn ? 'Cancel' : '取消'}
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  icon="trash-2"
                  loading={deletingBenchmarkId === b.versionId}
                  disabled={busy || deletingBenchmarkId === b.versionId}
                  onClick={() => {
                    setRemovingVersionId('');
                    void onDeleteBenchmark?.(b.versionId);
                  }}
                >
                  {t('common.delete')}
                </Button>
              </div>
            ) : null}
                  {envStatuses[b.versionId] ? (
                    <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px', alignItems: 'center' }}>
                      <span className={`ev-badge ${envStatuses[b.versionId].ready ? 'pass' : 'warn'}`}>
                        {envStatuses[b.versionId].ready ? t('bm.envReady') : t('bm.envPending')}
                      </span>
                      {(envStatuses[b.versionId].checks ?? []).map((ck) => (
                        <span key={ck.name} className={`ev-badge ${ck.ok ? 'pass' : 'fail'}`} title={ck.detail}>
                          {`${ck.name}: ${ck.ok ? t('bm.checkOk') : t('bm.checkMissing')}`}
                        </span>
                      ))}
                    </div>
                  ) : null}
            {previewVersionId === b.versionId && preview}
          </div>
        ))}
      </section>
      {!benchmarks.some((b)=>b.versionId===previewVersionId) && preview}
      {/* Curated Open-Source Catalog */}
      <OpenCatalogCards
        catalog={catalog}
        busy={busy || pullingCatalog}
        onPull={async (catalogId, maxCases) => {
          try {
            setPullingCatalog(true);
            const out = await onInvokeEffect('eval.benchmark.import', {
              sourceKind: 'catalog',
              sourceRef: catalogId,
              maxCases,
            });
            if (out?.versionId) {
              setBenchmarkVersionId(out.versionId);
              notify(t('bm.catalogPulled', { name: out.name, count: out.caseCount }), 'ok');
              await onRefreshAll(false);
            }
          } catch (err) {
            notify(t('common.errorPrefix', { msg: err instanceof Error ? err.message : String(err) }), 'warn');
          } finally {
            setPullingCatalog(false);
          }
        }}
        onCopyAgentFlow={async (catalogId, maxCases) => {
          const cand = candidateTargetId || targets[0]?.targetId || 'my-model';
          const cmd = t('bm.catalogPrompt', { catalogId, maxCases, cand });
          await copyText(cmd);
          notify(t('bm.catalogPromptCopied', { catalogId }), 'ok');
        }}
      />

    </div>
  );
}
