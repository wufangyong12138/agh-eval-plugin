import { createHash } from "node:crypto";

function makeHttpRunnerError(code, message, hint) {
  const err = new Error(message);
  err.code = code;
  if (hint) err.hint = hint;
  return err;
}

export function sanitizeHttpRunnerInput(raw) {
  const rawUrl = String(raw?.baseUrl ?? "").trim().replace(/\/+$/, "");
  if (!rawUrl || !/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(rawUrl)) {
    throw makeHttpRunnerError(
      "E_EVAL_INVALID_INPUT",
      `Invalid HTTP runner URL "${rawUrl}": must start with http:// or https://`,
      'Example: "https://eval-runner.example.com" or "http://127.0.0.1:8787"',
    );
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw makeHttpRunnerError("E_EVAL_INVALID_INPUT", `Invalid HTTP runner URL: "${rawUrl}"`);
  }
  if (parsed.username || parsed.password) {
    throw makeHttpRunnerError(
      "E_EVAL_INVALID_INPUT",
      "Do not embed credentials in the runner URL; use the Bearer token field instead.",
    );
  }

  const rawConc = raw?.maxConcurrency !== undefined ? Number(raw.maxConcurrency) : 16;
  const maxConcurrency = Number.isFinite(rawConc) ? Math.max(1, Math.min(64, Math.floor(rawConc))) : 16;

  const hostSlug = `${parsed.hostname}${parsed.port ? `-${parsed.port}` : ""}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "cloud";
  const runnerId = String(raw?.runnerId ?? "").trim() || `http-${hostSlug}`;
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(runnerId)) {
    throw makeHttpRunnerError("E_EVAL_INVALID_INPUT", `Invalid runnerId: "${runnerId}"`);
  }

  const displayName =
    String(raw?.displayName ?? "").trim() ||
    `${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}`;

  const credentialRef = String(raw?.credentialRef ?? "").trim() || void 0;

  return {
    runnerId,
    kind: "http",
    displayName,
    baseUrl: rawUrl,
    host: parsed.host,
    ...(credentialRef ? { credentialRef } : {}),
    maxConcurrency,
  };
}

function buildAuthHeaders(token) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (token && String(token).trim()) {
    headers.Authorization = `Bearer ${String(token).trim()}`;
  }
  return headers;
}

async function fetchRunnerJson(url, opts = {}) {
  const timeoutMs = Math.max(2000, Number(opts.timeoutMs) || 15000);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  timer.unref?.();
  const onParentAbort = () => ctrl.abort();
  if (opts.signal) {
    if (opts.signal.aborted) {
      clearTimeout(timer);
      throw makeHttpRunnerError("E_EVAL_ABORTED", "HTTP runner request aborted");
    }
    opts.signal.addEventListener("abort", onParentAbort, { once: true });
  }
  const startMs = Date.now();
  try {
    const res = await fetch(url, {
      method: opts.method || "GET",
      headers: buildAuthHeaders(opts.token),
      redirect: "error",
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      signal: ctrl.signal,
    });
    const latencyMs = Math.max(1, Date.now() - startMs);
    const rawText = await res.text();
    let json = null;
    try {
      json = rawText ? JSON.parse(rawText) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, latencyMs, json, rawText };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startMs);
    if (opts.signal?.aborted) {
      throw makeHttpRunnerError("E_EVAL_ABORTED", "HTTP runner request aborted");
    }
    const msg = err?.name === "AbortError"
      ? `HTTP runner timed out after ${timeoutMs}ms`
      : err instanceof Error
        ? err.message
        : String(err);
    return { ok: false, status: 0, latencyMs, json: null, rawText: msg, networkError: true };
  } finally {
    clearTimeout(timer);
    if (opts.signal) opts.signal.removeEventListener("abort", onParentAbort);
  }
}

export async function probeHttpRunner(runner, token, signal) {
  const clean = sanitizeHttpRunnerInput(runner);
  const url = `${clean.baseUrl}/v1/health`;
  const res = await fetchRunnerJson(url, { method: "GET", token, timeoutMs: 12000, signal });
  if (!res.ok) {
    const detail =
      res.json?.error ||
      res.json?.message ||
      (res.status ? `HTTP ${res.status}: ${(res.rawText || "").slice(0, 180)}` : (res.rawText || "Unreachable"));
    return {
      runnerId: clean.runnerId,
      ok: false,
      ...(res.status ? { httpStatus: res.status } : {}),
      latencyMs: res.latencyMs,
      errorMessage: String(detail).slice(0, 240),
      probedAt: new Date().toISOString(),
    };
  }
  const info = res.json && typeof res.json === "object" ? res.json : {};
  return {
    runnerId: clean.runnerId,
    ok: true,
    httpStatus: res.status,
    latencyMs: res.latencyMs,
    hostname: String(info.hostname ?? clean.host),
    os: String(info.os ?? ""),
    arch: String(info.arch ?? ""),
    cpus: Number(info.cpus) || 1,
    ram: String(info.ram ?? ""),
    gpu: String(info.gpu ?? ""),
    pythonVersion: String(info.pythonVersion ?? ""),
    nodeVersion: String(info.nodeVersion ?? ""),
    dockerVersion: String(info.dockerVersion ?? ""),
    runtime: String(info.runtime ?? "http"),
    probedAt: new Date().toISOString(),
  };
}

export async function discoverModelsOverHttpRunner(runner, token, input, signal) {
  const clean = sanitizeHttpRunnerInput(runner);
  const res = await fetchRunnerJson(`${clean.baseUrl}/v1/discover-models`, {
    method: "POST",
    token,
    body: {
      baseUrl: input.baseUrl,
      protocol: input.protocol || "openai_chat",
      apiKey: input.apiKey || "",
    },
    timeoutMs: 15000,
    signal,
  });
  if (!res.ok || !res.json) {
    return {
      ok: false,
      protocol: input.protocol || "openai_chat",
      models: [],
      latencyMs: res.latencyMs,
      ...(res.status ? { httpStatus: res.status } : {}),
      errorMessage:
        res.json?.errorMessage ||
        res.json?.error ||
        (res.status ? `HTTP ${res.status} from runner /v1/discover-models` : res.rawText),
    };
  }
  return {
    ok: Boolean(res.json.ok),
    protocol: input.protocol || "openai_chat",
    models: Array.isArray(res.json.models) ? res.json.models : [],
    ...(res.json.recommendedModel ? { recommendedModel: res.json.recommendedModel } : {}),
    latencyMs: Number(res.json.latencyMs) || res.latencyMs,
    ...(res.json.httpStatus !== undefined ? { httpStatus: res.json.httpStatus } : {}),
    ...(res.json.errorMessage ? { errorMessage: res.json.errorMessage } : {}),
  };
}

export async function probeModelOverHttpRunner(runner, token, target, apiKey, signal) {
  const clean = sanitizeHttpRunnerInput(runner);
  const res = await fetchRunnerJson(`${clean.baseUrl}/v1/probe-model`, {
    method: "POST",
    token,
    body: {
      baseUrl: target.endpoint?.baseUrl || "",
      modelName: target.endpoint?.modelName || target.targetId,
      protocol: target.endpoint?.protocol || "openai_chat",
      apiKey: apiKey || "",
    },
    timeoutMs: 15000,
    signal,
  });
  if (!res.ok || !res.json) {
    return {
      targetId: target.targetId,
      ok: false,
      ...(res.status ? { httpStatus: res.status } : {}),
      latencyMs: res.latencyMs,
      errorMessage:
        res.json?.errorMessage ||
        res.json?.error ||
        (res.status ? `HTTP ${res.status} from runner /v1/probe-model` : res.rawText),
      probedAt: new Date().toISOString(),
    };
  }
  return {
    targetId: target.targetId,
    ok: Boolean(res.json.ok),
    ...(res.json.httpStatus !== undefined ? { httpStatus: res.json.httpStatus } : {}),
    latencyMs: Number(res.json.latencyMs) || res.latencyMs,
    ...(res.json.observedModel ? { observedModel: res.json.observedModel } : {}),
    ...(res.json.errorMessage ? { errorMessage: res.json.errorMessage } : {}),
    probedAt: new Date().toISOString(),
  };
}

export class HttpExternalRunnerAdapter {
  constructor(repo, credentials) {
    this.repo = repo;
    this.credentials = credentials;
    this.jobRunnerMap = new Map();
    this.remoteIdMap = new Map(); // cloudJobId (httpjob_...) -> remote job ID returned by server
    this.byKey = new Map();
  }

  async resolveRunnerAndToken(runnerOrJobId, isJobId = false) {
    let runner;
    if (!isJobId) {
      runner = this.repo.getRunner(runnerOrJobId);
    } else {
      const cachedId = this.jobRunnerMap.get(runnerOrJobId);
      if (cachedId) runner = this.repo.getRunner(cachedId);
      if (!runner) {
        for (const run of this.repo.listRuns(100)) {
          if (run.runnerExecution?.cloudJobId === runnerOrJobId && run.runnerExecution?.runnerId) {
            runner = this.repo.getRunner(run.runnerExecution.runnerId);
            if (runner) {
              this.jobRunnerMap.set(runnerOrJobId, runner.runnerId);
              break;
            }
          }
        }
      }
    }
    if (!runner) {
      throw makeHttpRunnerError("E_EVAL_CLOUD_JOB_FAILED", `HTTP cloud runner not found for "${runnerOrJobId}"`);
    }
    if (!runner.approved) {
      throw makeHttpRunnerError("E_EVAL_APPROVAL_REQUIRED", `HTTP cloud runner "${runner.runnerId}" has not been approved via eval.runner.upsert.`);
    }
    const token = runner.credentialRef ? (await this.credentials.resolve(runner.credentialRef)) ?? "" : "";
    return { runner, token };
  }

  remoteJobIdFor(cloudJobId) {
    return this.remoteIdMap.get(cloudJobId) || cloudJobId;
  }

  async lookupByIdempotencyKey(cloudIdempotencyKey) {
    const existing = this.byKey.get(cloudIdempotencyKey);
    return existing ? { cloudJobId: existing } : void 0;
  }

  async submitJob(input, signal) {
    const existing = this.byKey.get(input.cloudIdempotencyKey);
    if (existing) return { cloudJobId: existing };

    const { runner, token } = await this.resolveRunnerAndToken(input.runnerId, false);
    const candidateApiKey = input.target?.endpoint?.credentialRef
      ? (await this.credentials.resolve(input.target.endpoint.credentialRef)) ?? ""
      : "";
    const baselineApiKey = input.baselineTarget?.endpoint?.credentialRef
      ? (await this.credentials.resolve(input.baselineTarget.endpoint.credentialRef)) ?? ""
      : "";

    const rawCases = input.dataset?.cases ?? [];
    const defaultGrader = input.benchmarkVersion?.manifest?.defaultGrader;
    const cases = rawCases.map((c) => {
      const grader = c.grader ?? defaultGrader;
      const isCodeExec = grader?.type === "code_exec";
      return {
        caseId: c.caseId,
        input: c.input,
        ...(isCodeExec
          ? {
              remoteCodeExec: true,
              codeLanguage: grader?.language || "python",
              codeTimeoutSec: Math.ceil((grader?.timeoutMs || 15000) / 1000),
              testCode: typeof c.reference?.expected === "string" ? c.reference.expected : "",
            }
          : {}),
      };
    });

    const concurrency = Math.max(
      1,
      Math.min(runner.maxConcurrency || 16, Number(input.concurrency) || 4),
    );
    const digest = createHash("sha256")
      .update(`${input.cloudIdempotencyKey}:${Date.now()}`)
      .digest("hex")
      .slice(0, 12);
    const preferredJobId = `httpjob_${digest}`;

    const res = await fetchRunnerJson(`${runner.baseUrl.replace(/\/+$/, "")}/v1/jobs`, {
      method: "POST",
      token,
      body: {
        cloudJobId: preferredJobId,
        cloudIdempotencyKey: input.cloudIdempotencyKey,
        runId: input.runId,
        evalMode: input.benchmarkVersion?.evalMode || "api_single_turn",
        gradingMode: input.gradingMode || "agh_eval",
        concurrency,
        trialsPerCase: Math.max(1, Number(input.trialsPerCase) || 1),
        ...(input.caseLimit ? { caseLimit: input.caseLimit } : {}),
        inferenceParams: input.inferenceParams || {},
        candidateTarget: input.target,
        ...(input.baselineTarget ? { baselineTarget: input.baselineTarget } : {}),
        ...(candidateApiKey ? { candidateApiKey } : {}),
        ...(baselineApiKey ? { baselineApiKey } : {}),
        ...(input.benchmarkVersion?.runnerSpec ? { runnerSpec: input.benchmarkVersion.runnerSpec } : {}),
        cases,
      },
      timeoutMs: 30000,
      signal,
    });

    if (!res.ok) {
      const detail =
        res.json?.error ||
        res.json?.message ||
        (res.status ? `HTTP ${res.status}: ${(res.rawText || "").slice(0, 220)}` : res.rawText);
      throw makeHttpRunnerError(
        "E_EVAL_CLOUD_JOB_FAILED",
        `HTTP runner "${runner.displayName}" rejected job submission: ${detail}`,
      );
    }

    const remoteId = String(res.json?.cloudJobId || res.json?.jobId || preferredJobId);
    const cloudJobId = remoteId.startsWith("httpjob_") ? remoteId : `httpjob_${remoteId}`;
    this.jobRunnerMap.set(cloudJobId, runner.runnerId);
    this.remoteIdMap.set(cloudJobId, remoteId);
    this.byKey.set(input.cloudIdempotencyKey, cloudJobId);
    return { cloudJobId };
  }

  async getJobStatus(cloudJobId, signal) {
    const { runner, token } = await this.resolveRunnerAndToken(cloudJobId, true);
    const remoteId = encodeURIComponent(this.remoteJobIdFor(cloudJobId));
    const res = await fetchRunnerJson(`${runner.baseUrl.replace(/\/+$/, "")}/v1/jobs/${remoteId}`, {
      method: "GET",
      token,
      timeoutMs: 15000,
      signal,
    });
    if (!res.ok || !res.json) {
      throw makeHttpRunnerError(
        "E_EVAL_CLOUD_JOB_FAILED",
        `HTTP runner status poll failed (HTTP ${res.status || 0}): ${(res.json?.error || res.rawText || "").slice(0, 200)}`,
      );
    }
    const st = res.json;
    return {
      cloudJobId,
      state: st.state || "running",
      completedCases: typeof st.completedCases === "number" ? st.completedCases : 0,
      totalCases: typeof st.totalCases === "number" ? st.totalCases : 0,
      progressRatio: typeof st.progressRatio === "number" ? st.progressRatio : 0,
      ...(st.message ? { message: String(st.message) } : {}),
      ...(st.artifacts ? { artifacts: st.artifacts } : {}),
      ...(st.granularity ? { granularity: st.granularity } : {}),
    };
  }

  async getJobCases(cloudJobId, page, signal) {
    const { runner, token } = await this.resolveRunnerAndToken(cloudJobId, true);
    const remoteId = encodeURIComponent(this.remoteJobIdFor(cloudJobId));
    const offset = Math.max(0, Number(page?.offset) || 0);
    const limit = Math.max(1, Math.min(500, Number(page?.limit) || 200));
    const res = await fetchRunnerJson(
      `${runner.baseUrl.replace(/\/+$/, "")}/v1/jobs/${remoteId}/cases?offset=${offset}&limit=${limit}`,
      { method: "GET", token, timeoutMs: 20000, signal },
    );
    if (!res.ok || !res.json) {
      throw makeHttpRunnerError(
        "E_EVAL_CLOUD_JOB_FAILED",
        `HTTP runner case fetch failed (HTTP ${res.status || 0}): ${(res.json?.error || res.rawText || "").slice(0, 200)}`,
      );
    }
    return {
      items: Array.isArray(res.json.items) ? res.json.items : [],
      nextOffset: typeof res.json.nextOffset === "number" ? res.json.nextOffset : null,
    };
  }

  async cancelJob(cloudJobId, signal) {
    const { runner, token } = await this.resolveRunnerAndToken(cloudJobId, true);
    const remoteId = encodeURIComponent(this.remoteJobIdFor(cloudJobId));
    await fetchRunnerJson(`${runner.baseUrl.replace(/\/+$/, "")}/v1/jobs/${remoteId}/cancel`, {
      method: "POST",
      token,
      body: {},
      timeoutMs: 10000,
      signal,
    });
  }
}
