/**
 * Client-side CSV / JSON / JSONL dataset parser + column auto-mapper for the
 * Upload Benchmark live 5-row preview. Mirrors backend `parseCsvRecords` and
 * `parseFlexibleCases` in `dist/bundle.mjs` so previewed rows match uploaded cases.
 */

export const MAP_NONE = '__none__';
export const MAP_AUTO = '__auto__';

const PROMPT_CANDIDATES = ['prompt', 'question', 'query', 'instruction', 'input', 'messages', 'text', 'problem', 'user_prompt'];
const EXPECTED_CANDIDATES = ['expected', 'ideal', 'answer', 'target', 'gold', 'output', 'ground_truth', 'reference', 'label', 'solution'];
const TAGS_CANDIDATES = ['tags', 'tag', 'category', 'categories', 'domain', 'topic', 'subject', 'group'];
const ID_CANDIDATES = ['caseid', 'case_id', 'id', 'qid', 'uid', 'sample_id', 'row_id'];

export function parseCsvRecordsClient(csvText) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  const nonEmpty = rows.filter((r) => r.some((cell) => cell.trim().length > 0));
  if (nonEmpty.length < 2) return { headers: nonEmpty[0]?.map((h) => h.trim()).filter(Boolean) ?? [], records: [] };
  const headers = nonEmpty[0].map((h) => h.trim());
  const records = [];
  for (let i = 1; i < nonEmpty.length; i += 1) {
    const vals = nonEmpty[i];
    const obj = {};
    for (let c = 0; c < headers.length; c += 1) {
      const key = headers[c];
      if (!key) continue;
      obj[key] = (vals[c] ?? '').trim();
    }
    records.push(obj);
  }
  return { headers: headers.filter(Boolean), records };
}

function parseTagsValue(raw) {
  if (Array.isArray(raw)) {
    return raw.map((t) => String(t).trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw.split(/[,;|]+/).map((t) => t.trim()).filter(Boolean);
  }
  return [];
}

function pickColumn(columns, candidates) {
  const lowerMap = new Map(columns.map((c) => [c.toLowerCase(), c]));
  for (const cand of candidates) {
    const exact = lowerMap.get(cand);
    if (exact) return exact;
  }
  return '';
}

export function autoDetectColumnMap(columns) {
  return {
    prompt: pickColumn(columns, PROMPT_CANDIDATES),
    expected: pickColumn(columns, EXPECTED_CANDIDATES) || MAP_NONE,
    tags: pickColumn(columns, TAGS_CANDIDATES) || MAP_NONE,
    caseId: pickColumn(columns, ID_CANDIDATES) || MAP_AUTO,
  };
}

function formatPromptValue(val) {
  if (Array.isArray(val)) {
    const parts = val
      .filter((m) => m && typeof m === 'object' && typeof m.content === 'string')
      .map((m) => `${m.role || 'user'}: ${m.content}`);
    return parts.join('\n').trim();
  }
  if (val === undefined || val === null) return '';
  return typeof val === 'string' ? val.trim() : String(val).trim();
}

function formatExpectedValue(val) {
  if (val === undefined || val === null) return '';
  if (Array.isArray(val)) return val.map((x) => String(x)).join(' | ');
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return String(val).trim();
  return JSON.stringify(val);
}

function isCanonicalEvalCase(obj) {
  return (
    Boolean(obj) &&
    typeof obj === 'object' &&
    !Array.isArray(obj) &&
    typeof obj.caseId === 'string' &&
    obj.caseId.trim().length > 0 &&
    Boolean(obj.input) &&
    typeof obj.input === 'object' &&
    !Array.isArray(obj.input) &&
    (typeof obj.input.prompt === 'string' || Array.isArray(obj.input.messages))
  );
}

export function parseUploadDataset(rawContent, requestedFormat = 'auto', userColumnMap = null, previewLimit = 5) {
  const normalized = String(rawContent ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/^\uFEFF/, '');
  const trimmed = normalized.trim();
  if (!trimmed) {
    return {
      empty: true,
      format: requestedFormat,
      columns: [],
      totalRows: 0,
      validCount: 0,
      skippedCount: 0,
      isCanonical: false,
      autoMap: { prompt: '', expected: MAP_NONE, tags: MAP_NONE, caseId: MAP_AUTO },
      effectiveMap: { prompt: '', expected: MAP_NONE, tags: MAP_NONE, caseId: MAP_AUTO },
      previewRows: [],
      error: null,
    };
  }

  const detectedFormat =
    requestedFormat && requestedFormat !== 'auto'
      ? requestedFormat
      : trimmed.startsWith('[')
        ? 'json'
        : trimmed.startsWith('{')
          ? 'jsonl'
          : 'csv';

  let records = [];
  let columns = [];
  try {
    if (detectedFormat === 'csv') {
      const csvRes = parseCsvRecordsClient(normalized);
      columns = [...new Set(csvRes.headers)];
      records = csvRes.records;
      if (records.length === 0) {
        return {
          empty: false,
          format: detectedFormat,
          columns,
          totalRows: 0,
          validCount: 0,
          skippedCount: 0,
          isCanonical: false,
          autoMap: autoDetectColumnMap(columns),
          effectiveMap: autoDetectColumnMap(columns),
          previewRows: [],
          error: 'CSV needs a header row plus at least 1 data row.',
        };
      }
    } else if (detectedFormat === 'json') {
      const parsed = JSON.parse(trimmed);
      if (!Array.isArray(parsed)) {
        throw new Error('JSON dataset must be an array of objects ([{...}]).');
      }
      records = parsed.filter((r) => r && typeof r === 'object' && !Array.isArray(r));
    } else {
      const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
      for (let i = 0; i < lines.length && i < 5000; i += 1) {
        let obj;
        try {
          obj = JSON.parse(lines[i]);
        } catch (err) {
          throw new Error(`Invalid JSONL at line ${i + 1}: ${err instanceof Error ? err.message : String(err)}`);
        }
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          records.push(obj);
        }
      }
    }
  } catch (err) {
    return {
      empty: false,
      format: detectedFormat,
      columns: [],
      totalRows: 0,
      validCount: 0,
      skippedCount: 0,
      isCanonical: false,
      autoMap: { prompt: '', expected: MAP_NONE, tags: MAP_NONE, caseId: MAP_AUTO },
      effectiveMap: { prompt: '', expected: MAP_NONE, tags: MAP_NONE, caseId: MAP_AUTO },
      previewRows: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }

  if (columns.length === 0) {
    const colSet = new Set();
    for (let i = 0; i < Math.min(50, records.length); i += 1) {
      for (const k of Object.keys(records[i])) colSet.add(k);
    }
    columns = [...colSet];
  }

  const colSet = new Set(columns);
  const autoMap = autoDetectColumnMap(columns);
  const isCanonical = records.length > 0 && records.slice(0, 20).every((r) => isCanonicalEvalCase(r));

  const resolveField = (userVal, autoVal, sentinel) => {
    if (userVal === sentinel) return sentinel;
    if (typeof userVal === 'string' && userVal && colSet.has(userVal)) return userVal;
    return autoVal;
  };

  const effectiveMap = {
    prompt:
      typeof userColumnMap?.prompt === 'string' && userColumnMap.prompt && colSet.has(userColumnMap.prompt)
        ? userColumnMap.prompt
        : autoMap.prompt,
    expected: resolveField(userColumnMap?.expected, autoMap.expected, MAP_NONE),
    tags: resolveField(userColumnMap?.tags, autoMap.tags, MAP_NONE),
    caseId: resolveField(userColumnMap?.caseId, autoMap.caseId, MAP_AUTO),
  };

  let validCount = 0;
  const previewRows = [];
  const seenIds = new Set();
  const capped = records.slice(0, 5000);

  for (let i = 0; i < capped.length; i += 1) {
    const obj = capped[i];
    if (isCanonical) {
      const promptText =
        typeof obj.input.prompt === 'string' && obj.input.prompt.trim()
          ? obj.input.prompt.trim()
          : formatPromptValue(obj.input.messages);
      const valid = Boolean(promptText);
      if (valid) validCount += 1;
      if (previewRows.length < previewLimit) {
        previewRows.push({
          rowNum: i + 1,
          caseId: obj.caseId,
          prompt: promptText,
          expected: formatExpectedValue(obj.reference?.expected),
          tags: parseTagsValue(obj.tags),
          graderType: obj.grader?.type ?? '',
          valid,
        });
      }
      continue;
    }

    const rawId = effectiveMap.caseId && effectiveMap.caseId !== MAP_AUTO ? obj[effectiveMap.caseId] : '';
    const baseId = String(rawId || `case_${String(i + 1).padStart(3, '0')}`).trim() || `case_${i + 1}`;
    const caseId = seenIds.has(baseId) ? `${baseId}_${i + 1}` : baseId;
    seenIds.add(caseId);

    const promptText = effectiveMap.prompt ? formatPromptValue(obj[effectiveMap.prompt]) : '';
    const valid = Boolean(promptText);
    if (valid) validCount += 1;

    if (previewRows.length < previewLimit) {
      const expectedText =
        effectiveMap.expected && effectiveMap.expected !== MAP_NONE
          ? formatExpectedValue(obj[effectiveMap.expected])
          : '';
      const tags =
        effectiveMap.tags && effectiveMap.tags !== MAP_NONE ? parseTagsValue(obj[effectiveMap.tags]) : [];
      previewRows.push({
        rowNum: i + 1,
        caseId,
        prompt: promptText,
        expected: expectedText,
        tags,
        graderType: '',
        valid,
      });
    }
  }

  return {
    empty: false,
    format: detectedFormat,
    columns,
    totalRows: capped.length,
    validCount,
    skippedCount: capped.length - validCount,
    isCanonical,
    autoMap,
    effectiveMap,
    previewRows,
    error: null,
  };
}

export function buildColumnMapPayload(parsed) {
  if (!parsed || parsed.empty || parsed.error || parsed.isCanonical || !parsed.effectiveMap) {
    return undefined;
  }
  const m = parsed.effectiveMap;
  const out = {};
  if (m.prompt) out.prompt = m.prompt;
  if (m.expected) out.expected = m.expected;
  if (m.tags) out.tags = m.tags;
  if (m.caseId) out.caseId = m.caseId;
  return Object.keys(out).length > 0 ? out : undefined;
}
