#!/usr/bin/env node
/**
 * Standalone, zero-dependency HTTP / Docker Cloud Runner for Eval Agent Workbench.
 * Deployable on any cloud (AWS, GCP, Alibaba Cloud, Azure, RunPod, Kubernetes, or Docker).
 *
 * Usage:
 *   EVAL_RUNNER_TOKEN=my-secret node server.mjs --port 8787 --host 0.0.0.0
 */
import http from "node:http";
import os from "node:os";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function parseCliArgs(argv) {
  const out = {
    port: Number(process.env.PORT || process.env.EVAL_RUNNER_PORT || 8787),
    host: process.env.HOST || process.env.EVAL_RUNNER_HOST || "0.0.0.0",
    token: (process.env.EVAL_RUNNER_TOKEN || "").trim(),
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--port" && argv[i + 1]) out.port = Number(argv[++i]);
    else if (argv[i] === "--host" && argv[i + 1]) out.host = String(argv[++i]);
    else if (argv[i] === "--token" && argv[i + 1]) out.token = String(argv[++i]).trim();
  }
  return out;
}

const CFG = parseCliArgs(process.argv.slice(2));
const TAG_ALT = "think|thinking|thought|reasoning|analysis|scratchpad|seed:think";
const jobs = new Map();
const byIdempotencyKey = new Map();

function checkAuth(req) {
  if (!CFG.token) return true;
  const auth = String(req.headers.authorization || "");
  const prefix = "Bearer ";
  if (!auth.startsWith(prefix)) return false;
  const provided = Buffer.from(auth.slice(prefix.length).trim(), "utf8");
  const expected = Buffer.from(CFG.token, "utf8");
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 25 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error("Request body exceeds size limit");
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? JSON.parse(raw) : {};
}

async function detectCmd(bin, args) {
  try {
    const { stdout } = await execFileAsync(bin, args, { timeout: 3000 });
    return stdout.trim();
  } catch {
    return "";
  }
}

let cachedCaps = null;
async function getCapabilities() {
  if (cachedCaps) return cachedCaps;
  const [pyOut, gpuOut, dockerOut] = await Promise.all([
    detectCmd("python3", ["--version"]),
    detectCmd("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader"]),
    detectCmd("docker", ["--version"]),
  ]);
  const gpuLines = gpuOut ? gpuOut.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
  cachedCaps = {
    hostname: os.hostname(),
    os: `${os.type()} ${os.release()}`,
    arch: os.arch(),
    cpus: os.cpus()?.length || 1,
    ram: `${Math.round(os.totalmem() / 1024 ** 3)} GB`,
    gpu: gpuLines.length > 1 ? `${gpuLines.length}x ${gpuLines[0]}` : gpuLines[0] || "",
    pythonVersion: pyOut.replace(/^Python\s+/i, ""),
    nodeVersion: process.version,
    dockerVersion: dockerOut ? dockerOut.split(",")[0] : "",
    runtime: "http-node",
  };
  return cachedCaps;
}

function stripThinking(raw) {
  if (!raw) return "";
  if (/<\|channel\|>(?:analysis|final)<\|message\|>/i.test(raw)) {
    const m = /<\|channel\|>final<\|message\|>([\s\S]*?)(?:<\|return\|>|<\|end\|>|$)/i.exec(raw);
    return m ? m[1].trim() : "";
  }
  let cleaned = raw
    .replace(new RegExp(`<(${TAG_ALT})(?:\\s[^>]*)?>[\\s\\S]*?<\\/\\1\\s*>`, "gi"), "")
    .replace(/<\|begin_of_thought\|>[\s\S]*?<\|end_of_thought\|>/gi, "")
    .replace(/<\|thought\|>[\s\S]*?<\|\/thought\|>/gi, "")
    .replace(/\[(thought|think)\][\s\S]*?\[\/\1\]/gi, "");
  const unclosed = new RegExp(`<(${TAG_ALT})(?:\\s[^>]*)?>|<\\|begin_of_thought\\|>|<\\|thought\\|>|\\[(?:thought|think)\\]`, "i").exec(cleaned);
  if (unclosed) cleaned = cleaned.slice(0, unclosed.index);
  else {
    const orphan = new RegExp(`<\\/(?:${TAG_ALT})\\s*>|<\\|end_of_thought\\|>|<\\|\\/thought\\|>|\\[\\/(?:thought|think)\\]`, "i").exec(cleaned);
    if (orphan) cleaned = cleaned.slice(orphan.index + orphan[0].length);
  }
  return cleaned.trim();
}

function buildMessages(caseInput, sysPrompt) {
  const msgs = [];
  if (caseInput && Array.isArray(caseInput.messages) && caseInput.messages.length > 0) {
    for (const m of caseInput.messages) {
      if (m && typeof m === "object") msgs.push({ role: String(m.role || "user"), content: String(m.content || "") });
    }
  } else {
    const prompt = caseInput && typeof caseInput === "object" ? String(caseInput.prompt ?? "") : String(caseInput ?? "");
    msgs.push({ role: "user", content: prompt });
  }
  if (sysPrompt) {
    if (msgs[0]?.role === "system") msgs[0].content = `${sysPrompt}\n\n${msgs[0].content}`;
    else msgs.unshift({ role: "system", content: sysPrompt });
  }
  return msgs;
}

async function invokeModel(target, apiKey, messages, params, signal) {
  const ep = target?.endpoint || {};
  const baseUrl = String(ep.baseUrl || "").replace(/\/+$/, "");
  const proto = String(ep.protocol || "openai_chat");
  const model = String(ep.modelName || target?.targetId || "");
  const temperature = Number.isFinite(Number(params?.temperature)) ? Number(params.temperature) : 0;
  const maxTokens = Math.max(1, Number(params?.maxTokens) || 2048);
  const timeoutMs = Math.max(5000, Math.min(600000, Number(params?.timeoutMs) || 120000));

  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    ...(ep.extraHeaders && typeof ep.extraHeaders === "object" ? ep.extraHeaders : {}),
  };
  const extraBody = ep.extraBody && typeof ep.extraBody === "object" ? ep.extraBody : {};

  let url;
  let body;
  if (proto === "anthropic_messages") {
    if (apiKey) headers["x-api-key"] = apiKey;
    headers["anthropic-version"] ||= "2023-06-01";
    const sys = messages.filter((m) => m.role === "system" && m.content).map((m) => m.content).join("\n\n");
    const nonSys = messages.filter((m) => m.role !== "system");
    url = `${baseUrl}/messages`;
    body = { ...extraBody, model, max_tokens: maxTokens, temperature, messages: nonSys.length ? nonSys : [{ role: "user", content: "" }], ...(sys ? { system: sys } : {}) };
  } else if (proto === "gemini_generate") {
    if (apiKey) headers["x-goog-api-key"] = apiKey;
    const sysParts = messages.filter((m) => m.role === "system" && m.content).map((m) => ({ text: m.content }));
    const contents = messages.filter((m) => m.role !== "system").map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));
    url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
    body = {
      ...extraBody,
      contents: contents.length ? contents : [{ role: "user", parts: [{ text: "" }] }],
      generationConfig: { temperature, maxOutputTokens: maxTokens },
      ...(sysParts.length ? { systemInstruction: { parts: sysParts } } : {}),
    };
  } else if (proto === "openai_completions") {
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    url = `${baseUrl}/completions`;
    body = { ...extraBody, model, prompt: messages.map((m) => m.content).filter(Boolean).join("\n\n"), temperature, max_tokens: maxTokens };
  } else {
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    url = `${baseUrl}/chat/completions`;
    body = { ...extraBody, model, messages, temperature, max_tokens: maxTokens };
  }

  let lastErr = "Request failed";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (signal?.aborted) return { ok: false, text: "", finishReason: "cancelled", usage: { latencyMs: 0 }, errorMessage: "Cancelled" };
    const t0 = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const onAbort = () => ctrl.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: ctrl.signal });
      const latencyMs = Math.max(1, Date.now() - t0);
      const rawText = await res.text();
      if (!res.ok) {
        lastErr = `HTTP ${res.status}: ${rawText.slice(0, 240)}`;
        if ([429, 502, 503, 504].includes(res.status) && attempt < 2 && !signal?.aborted) {
          await new Promise((r) => setTimeout(r, Math.min(4000, 800 * 2 ** attempt)));
          continue;
        }
        return { ok: false, text: "", finishReason: "error", httpStatus: res.status, usage: { latencyMs }, errorMessage: lastErr };
      }
      const data = JSON.parse(rawText);
      let text = "";
      let finishReason;
      let observedModel = model;
      const usage = { latencyMs };
      if (proto === "anthropic_messages") {
        const blocks = Array.isArray(data.content) ? data.content : [];
        const thinking = blocks.filter((b) => b?.type === "thinking" && typeof b.thinking === "string").map((b) => b.thinking.trim()).filter(Boolean).join("\n");
        const out = blocks.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("");
        text = thinking ? (out ? `<think>\n${thinking}\n</think>\n${out}` : `<think>\n${thinking}\n</think>`) : out;
        finishReason = data.stop_reason === "max_tokens" ? "length" : data.stop_reason;
        if (typeof data.usage?.input_tokens === "number") usage.promptTokens = data.usage.input_tokens;
        if (typeof data.usage?.output_tokens === "number") usage.completionTokens = data.usage.output_tokens;
        if (typeof data.model === "string") observedModel = data.model;
      } else if (proto === "gemini_generate") {
        const c0 = data.candidates?.[0] || {};
        const parts = Array.isArray(c0.content?.parts) ? c0.content.parts : [];
        const thinking = parts.filter((p) => p?.thought === true && typeof p.text === "string").map((p) => p.text.trim()).filter(Boolean).join("\n");
        const out = parts.filter((p) => p?.thought !== true && typeof p.text === "string").map((p) => p.text).join("");
        text = thinking ? (out ? `<think>\n${thinking}\n</think>\n${out}` : `<think>\n${thinking}\n</think>`) : out;
        finishReason = c0.finishReason === "MAX_TOKENS" ? "length" : c0.finishReason?.toLowerCase();
        if (typeof data.usageMetadata?.promptTokenCount === "number") usage.promptTokens = data.usageMetadata.promptTokenCount;
        if (typeof data.usageMetadata?.candidatesTokenCount === "number") usage.completionTokens = data.usageMetadata.candidatesTokenCount;
        if (typeof data.modelVersion === "string") observedModel = data.modelVersion;
      } else {
        const c0 = data.choices?.[0] || {};
        const msg = c0.message || {};
        const rawContent = typeof msg.content === "string" ? msg.content : typeof c0.text === "string" ? c0.text : "";
        const rd = Array.isArray(msg.reasoning_details)
          ? msg.reasoning_details.map((d) => (typeof d?.text === "string" ? d.text : typeof d?.summary === "string" ? d.summary : "")).filter(Boolean).join("\n")
          : "";
        const reasoning = String(msg.reasoning_content || msg.reasoning || rd || "").trim();
        const tagged = new RegExp(`^<(?:${TAG_ALT})(?:\\s[^>]*)?>`, "i").test(rawContent.trimStart());
        text = reasoning && !tagged
          ? (rawContent ? `<think>\n${reasoning}\n</think>\n${rawContent}` : `<think>\n${reasoning}\n</think>`)
          : rawContent;
        finishReason = c0.finish_reason;
        if (typeof data.usage?.prompt_tokens === "number") usage.promptTokens = data.usage.prompt_tokens;
        if (typeof data.usage?.completion_tokens === "number") usage.completionTokens = data.usage.completion_tokens;
        if (typeof data.model === "string") observedModel = data.model;
      }
      return { ok: true, text, finishReason, observedModel, usage, serverRequestId: typeof data.id === "string" ? data.id : void 0 };
    } catch (err) {
      lastErr = err?.name === "AbortError" ? `Timeout after ${timeoutMs}ms` : (err instanceof Error ? err.message : String(err));
      if (attempt < 2 && !signal?.aborted) {
        await new Promise((r) => setTimeout(r, Math.min(3000, 600 * 2 ** attempt)));
        continue;
      }
      return { ok: false, text: "", finishReason: "error", usage: { latencyMs: Math.max(1, Date.now() - t0) }, errorMessage: lastErr.slice(0, 260) };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
  return { ok: false, text: "", finishReason: "error", usage: { latencyMs: 0 }, errorMessage: lastErr };
}

function extractCodeBlock(responseText, lang) {
  const cleaned = stripThinking(responseText);
  const pat = lang === "python" ? "(?:python|py)" : "(?:javascript|js|mjs|node)";
  const exact = new RegExp("```" + pat + "\\s*\\r?\\n([\\s\\S]*?)```", "i").exec(cleaned);
  if (exact?.[1]) return exact[1].trim();
  const any = /```[a-zA-Z0-9_-]*\s*\r?\n([\s\S]*?)```/.exec(cleaned);
  if (any?.[1]) return any[1].trim();
  return cleaned;
}

async function runCodeExec(responseText, testCode, language, timeoutSec = 15) {
  const lang = language === "python" ? "python" : "javascript";
  const candidateCode = extractCodeBlock(responseText, lang);
  if (!candidateCode.trim()) {
    return {
      verdict: "fail",
      score: 0,
      reason: "code_exec: empty candidate code extracted",
      extractedValue: { language: lang, exitCode: 1, timedOut: false, candidateCode: "", testCode: testCode || "", stdout: "", stderr: "Empty candidate code" },
    };
  }
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "agh-http-code-"));
  try {
    const ext = lang === "python" ? "py" : "mjs";
    const file = path.join(tmpDir, `solution.${ext}`);
    await fs.writeFile(file, `${candidateCode}\n\n${testCode || ""}\n`, "utf8");
    const bin = lang === "python" ? "python3" : process.execPath;
    const timeoutMs = Math.max(2000, Math.min(60000, timeoutSec * 1000));
    return await new Promise((resolve) => {
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      const child = spawn(bin, [file], { cwd: tmpDir, shell: false, stdio: ["ignore", "pipe", "pipe"] });
      const timer = setTimeout(() => {
        timedOut = true;
        try { child.kill("SIGKILL"); } catch {}
      }, timeoutMs);
      child.stdout.on("data", (c) => { if (stdout.length < 4096) stdout += c.toString("utf8"); });
      child.stderr.on("data", (c) => { if (stderr.length < 4096) stderr += c.toString("utf8"); });
      child.on("close", (code) => {
        clearTimeout(timer);
        const exitCode = timedOut ? 124 : (typeof code === "number" ? code : 1);
        const passed = !timedOut && exitCode === 0;
        resolve({
          verdict: passed ? "pass" : "fail",
          score: passed ? 1 : 0,
          reason: timedOut
            ? `remote code_exec (${lang}) timed out after ${timeoutSec}s`
            : passed
              ? `remote code_exec (${lang}) passed (exit 0)`
              : `remote code_exec (${lang}) failed (exit ${exitCode})`,
          extractedValue: {
            language: lang,
            exitCode,
            timedOut,
            candidateCode: candidateCode.slice(0, 8192),
            testCode: (testCode || "").slice(0, 8192),
            stdout: stdout.slice(0, 4096),
            stderr: stderr.slice(0, 4096),
          },
        });
      });
    });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function runJobAsync(rec, spec, secrets) {
  try {
    const cases = Array.isArray(spec.cases) ? spec.cases : [];
    const trials = Math.max(1, Number(spec.trialsPerCase) || 1);
    const concurrency = Math.max(1, Math.min(32, Number(spec.concurrency) || 4));
    const params = spec.inferenceParams || {};
    const sysPrompt = String(params.systemPrompt || "").trim();

    const tasks = [];
    for (const c of cases) {
      for (let t = 1; t <= trials; t += 1) {
        tasks.push({ role: "candidate", target: spec.candidateTarget, apiKey: secrets.candidateApiKey || "", caseObj: c, attemptNo: t });
        if (spec.baselineTarget) {
          tasks.push({ role: "baseline", target: spec.baselineTarget, apiKey: secrets.baselineApiKey || "", caseObj: c, attemptNo: t });
        }
      }
    }
    rec.totalCases = tasks.length;
    rec.state = "running";

    let cursor = 0;
    const worker = async () => {
      while (!rec.ctrl.signal.aborted) {
        const idx = cursor++;
        if (idx >= tasks.length) break;
        const item = tasks[idx];
        const msgs = buildMessages(item.caseObj.input, sysPrompt);
        const resp = await invokeModel(item.target, item.apiKey, msgs, params, rec.ctrl.signal);
        if (rec.ctrl.signal.aborted) break;
        const sample = {
          targetRole: item.role,
          caseId: item.caseObj.caseId,
          attemptNo: item.attemptNo,
          responseText: resp.text || "",
          observedModel: resp.observedModel,
          finishReason: resp.finishReason,
          usage: resp.usage,
          ...(resp.serverRequestId ? { serverRequestId: resp.serverRequestId } : {}),
        };
        if (!resp.ok) {
          sample.verdict = "error";
          sample.score = 0;
          sample.reason = resp.errorMessage || "Remote request failed";
          sample.nativeGraded = true;
        } else if (item.caseObj.remoteCodeExec) {
          const cg = await runCodeExec(sample.responseText, item.caseObj.testCode, item.caseObj.codeLanguage, item.caseObj.codeTimeoutSec);
          sample.verdict = cg.verdict;
          sample.score = cg.score;
          sample.reason = cg.reason;
          sample.extractedValue = cg.extractedValue;
          sample.nativeGraded = true;
        }
        rec.samples.push(sample);
        rec.completedCases = rec.samples.length;
        rec.progressRatio = rec.totalCases > 0 ? Number((rec.completedCases / rec.totalCases).toFixed(4)) : 1;
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, tasks.length)) }, () => worker()));
    rec.state = rec.ctrl.signal.aborted ? "cancelled" : "completed";
  } catch (err) {
    rec.state = "failed";
    rec.message = err instanceof Error ? err.message : String(err);
  } finally {
    // Wipe in-memory secrets immediately once the job finishes
    secrets.candidateApiKey = "";
    secrets.baselineApiKey = "";
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (!checkAuth(req)) {
      return sendJson(res, 401, { error: "Unauthorized: invalid or missing Bearer token" });
    }
    const urlObj = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = urlObj.pathname;

    if (req.method === "GET" && pathname === "/v1/health") {
      const caps = await getCapabilities();
      return sendJson(res, 200, { ok: true, ...caps });
    }

    if (req.method === "POST" && pathname === "/v1/discover-models") {
      const body = await readJsonBody(req);
      const baseUrl = String(body.baseUrl || "").replace(/\/+$/, "");
      const proto = String(body.protocol || "openai_chat");
      const headers = { Accept: "application/json" };
      if (proto === "anthropic_messages") {
        if (body.apiKey) headers["x-api-key"] = body.apiKey;
        headers["anthropic-version"] = "2023-06-01";
      } else if (proto === "gemini_generate") {
        if (body.apiKey) headers["x-goog-api-key"] = body.apiKey;
      } else if (body.apiKey) {
        headers.Authorization = `Bearer ${body.apiKey}`;
      }
      const t0 = Date.now();
      try {
        const r = await fetch(`${baseUrl}/models`, { headers, signal: AbortSignal.timeout(10000) });
        const latencyMs = Math.max(1, Date.now() - t0);
        const raw = await r.text();
        if (!r.ok) return sendJson(res, 200, { ok: false, httpStatus: r.status, latencyMs, models: [], errorMessage: `HTTP ${r.status}: ${raw.slice(0, 180)}` });
        const data = JSON.parse(raw);
        const arr = data.data || data.models || [];
        const models = arr.map((x) => String(x?.id || x?.name || "").replace(/^models\//, "")).filter(Boolean).slice(0, 60);
        return sendJson(res, 200, { ok: true, httpStatus: r.status, latencyMs, models, recommendedModel: models[0] || null });
      } catch (err) {
        return sendJson(res, 200, { ok: false, latencyMs: Math.max(1, Date.now() - t0), models: [], errorMessage: err instanceof Error ? err.message : String(err) });
      }
    }

    if (req.method === "POST" && pathname === "/v1/probe-model") {
      const body = await readJsonBody(req);
      const resp = await invokeModel(
        { targetId: body.modelName || "probe", endpoint: { baseUrl: body.baseUrl, modelName: body.modelName, protocol: body.protocol || "openai_chat" } },
        body.apiKey || "",
        [{ role: "user", content: "Reply with OK." }],
        { temperature: 0, maxTokens: 8, timeoutMs: 12000 },
      );
      return sendJson(res, 200, {
        ok: resp.ok,
        ...(resp.httpStatus !== undefined ? { httpStatus: resp.httpStatus } : {}),
        latencyMs: resp.usage?.latencyMs || 1,
        ...(resp.observedModel ? { observedModel: resp.observedModel } : {}),
        ...(resp.errorMessage ? { errorMessage: resp.errorMessage } : {}),
      });
    }

    if (req.method === "POST" && pathname === "/v1/jobs") {
      const spec = await readJsonBody(req);
      const idem = String(spec.cloudIdempotencyKey || "");
      if (idem && byIdempotencyKey.has(idem)) {
        return sendJson(res, 200, { cloudJobId: byIdempotencyKey.get(idem) });
      }
      const cloudJobId = String(spec.cloudJobId || `httpjob_${crypto.randomBytes(6).toString("hex")}`);
      const rec = {
        cloudJobId,
        state: "queued",
        completedCases: 0,
        totalCases: Array.isArray(spec.cases) ? spec.cases.length : 0,
        progressRatio: 0,
        samples: [],
        ctrl: new AbortController(),
      };
      jobs.set(cloudJobId, rec);
      if (idem) byIdempotencyKey.set(idem, cloudJobId);
      const secrets = {
        candidateApiKey: String(spec.candidateApiKey || ""),
        baselineApiKey: String(spec.baselineApiKey || ""),
      };
      delete spec.candidateApiKey;
      delete spec.baselineApiKey;
      void runJobAsync(rec, spec, secrets);
      return sendJson(res, 202, { cloudJobId });
    }

    const jobMatch = /^\/v1\/jobs\/([^/]+)(\/cases|\/cancel)?$/.exec(pathname);
    if (jobMatch) {
      const jobId = decodeURIComponent(jobMatch[1]);
      const suffix = jobMatch[2] || "";
      const rec = jobs.get(jobId);
      if (!rec) return sendJson(res, 404, { error: `Job not found: ${jobId}` });

      if (req.method === "GET" && !suffix) {
        return sendJson(res, 200, {
          cloudJobId: rec.cloudJobId,
          state: rec.state,
          completedCases: rec.completedCases,
          totalCases: rec.totalCases,
          progressRatio: rec.progressRatio,
          ...(rec.message ? { message: rec.message } : {}),
        });
      }
      if (req.method === "GET" && suffix === "/cases") {
        const offset = Math.max(0, Number(urlObj.searchParams.get("offset")) || 0);
        const limit = Math.max(1, Math.min(500, Number(urlObj.searchParams.get("limit")) || 200));
        const items = rec.samples.slice(offset, offset + limit);
        const nextOffset = offset + items.length < rec.samples.length ? offset + items.length : null;
        return sendJson(res, 200, { items, total: rec.samples.length, nextOffset });
      }
      if (req.method === "POST" && suffix === "/cancel") {
        rec.ctrl.abort();
        rec.state = "cancelled";
        return sendJson(res, 200, { cancelled: true });
      }
    }

    return sendJson(res, 404, { error: "Not found" });
  } catch (err) {
    return sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
});

server.listen(CFG.port, CFG.host, () => {
  console.log(`AGH_EVAL_HTTP_RUNNER_READY http://${CFG.host}:${CFG.port} auth=${CFG.token ? "bearer" : "open"}`);
});
