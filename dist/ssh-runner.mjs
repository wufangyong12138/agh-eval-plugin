import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const SAFE_HOST_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,252}$/;
const SAFE_USER_RE = /^[A-Za-z0-9._-]{1,64}$/;
const SAFE_WORKDIR_RE = /^(?:~\/)?[A-Za-z0-9._/@-]{1,200}$/;
const SAFE_JOB_ID_RE = /^[A-Za-z0-9_-]{4,96}$/;

function makeSshError(code, message, hint) {
  const err = new Error(message);
  err.code = code;
  if (hint) err.hint = hint;
  return err;
}

export function parseSafeSshCommand(rawInput) {
  const trimmed = String(rawInput ?? "").trim();
  if (!/^ssh\s+/i.test(trimmed)) return null;
  if (/[;|&$`'"\\<>()!{}[\]\r\n\0]/.test(trimmed)) {
    throw makeSshError("E_EVAL_INVALID_INPUT", "Invalid SSH command: shell metacharacters are not allowed");
  }
  const tokens = trimmed.split(/\s+/).slice(1);
  let host = "";
  let user = "";
  let port;
  let identityFile = "";
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok === "-i") {
      const next = tokens[++i];
      if (!next || next.startsWith("-")) {
        throw makeSshError("E_EVAL_INVALID_INPUT", "Missing private key path after -i");
      }
      identityFile = next;
    } else if (tok === "-p") {
      const next = tokens[++i];
      const n = Number(next);
      if (!Number.isInteger(n) || n < 1 || n > 65535) {
        throw makeSshError("E_EVAL_INVALID_INPUT", `Invalid SSH port after -p: "${next ?? ""}"`);
      }
      port = n;
    } else if (tok === "-l") {
      const next = tokens[++i];
      if (!next || next.startsWith("-") || !SAFE_USER_RE.test(next)) {
        throw makeSshError("E_EVAL_INVALID_INPUT", `Invalid SSH username after -l: "${next ?? ""}"`);
      }
      user = next;
    } else if (tok.startsWith("-")) {
      throw makeSshError("E_EVAL_INVALID_INPUT", `Unsupported SSH flag "${tok}": only -i, -p, and -l are supported in pasted ssh commands`);
    } else if (!host) {
      host = tok;
    } else {
      throw makeSshError("E_EVAL_INVALID_INPUT", `Unexpected extra argument "${tok}" in SSH command`);
    }
  }
  if (!host) {
    throw makeSshError("E_EVAL_INVALID_INPUT", "Missing destination host in pasted ssh command");
  }
  return { host, user, port, identityFile };
}

export function sanitizeSshRunnerInput(raw) {
  let rawHost = String(raw?.host ?? "").trim();
  if (!rawHost) {
    throw makeSshError("E_EVAL_INVALID_INPUT", "SSH host or ~/.ssh/config alias is required");
  }
  let user = String(raw?.user ?? "").trim();
  let port = raw?.port;
  let identityFileRaw = String(raw?.identityFile ?? "").trim();

  if (/^ssh\s+/i.test(rawHost)) {
    const parsedCmd = parseSafeSshCommand(rawHost);
    rawHost = parsedCmd.host;
    if (!user && parsedCmd.user) user = parsedCmd.user;
    if ((port === undefined || port === null || String(port).trim() === "") && parsedCmd.port) {
      port = parsedCmd.port;
    }
    if (!identityFileRaw && parsedCmd.identityFile) identityFileRaw = parsedCmd.identityFile;
  }

  if (/[\s;|&$`'"\\<>()!{}[\]]/.test(rawHost) || rawHost.startsWith("-")) {
    throw makeSshError(
      "E_EVAL_INVALID_INPUT",
      `Invalid SSH host "${rawHost}": must be a hostname, IP, user@host, or ~/.ssh/config alias without spaces or shell characters`,
    );
  }

  let host = rawHost;
  if (rawHost.includes("@")) {
    const parts = rawHost.split("@");
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw makeSshError("E_EVAL_INVALID_INPUT", `Invalid SSH user@host format: "${rawHost}"`);
    }
    if (!user) user = parts[0];
    host = parts[1];
  }

  if (!SAFE_HOST_RE.test(host)) {
    throw makeSshError("E_EVAL_INVALID_INPUT", `Invalid SSH hostname or alias: "${host}"`);
  }
  if (user && (!SAFE_USER_RE.test(user) || user.startsWith("-"))) {
    throw makeSshError("E_EVAL_INVALID_INPUT", `Invalid SSH username: "${user}"`);
  }

  let cleanPort;
  if (port !== undefined && port !== null && String(port).trim() !== "") {
    const n = Number(port);
    if (!Number.isInteger(n) || n < 1 || n > 65535) {
      throw makeSshError("E_EVAL_INVALID_INPUT", `Invalid SSH port: "${port}" (must be 1–65535)`);
    }
    cleanPort = n;
  }

  let identityFile;
  if (identityFileRaw) {
    if (identityFileRaw.startsWith("-") || /[\r\n\0]/.test(identityFileRaw)) {
      throw makeSshError("E_EVAL_INVALID_INPUT", "Invalid SSH identityFile path");
    }
    identityFile = identityFileRaw;
  }

  const rawWorkDir = String(raw?.workDir ?? "").trim() || "~/.agh-eval-remote";
  if (!SAFE_WORKDIR_RE.test(rawWorkDir) || rawWorkDir.includes("..") || rawWorkDir.startsWith("-")) {
    throw makeSshError(
      "E_EVAL_INVALID_INPUT",
      `Invalid remote workDir "${rawWorkDir}": use a clean path such as "~/.agh-eval-remote" or "/tmp/agh-eval"`,
    );
  }

  const rawConc = raw?.maxConcurrency !== undefined ? Number(raw.maxConcurrency) : 8;
  const maxConcurrency = Number.isFinite(rawConc) ? Math.max(1, Math.min(64, Math.floor(rawConc))) : 8;

  const slug = `${user ? `${user}-` : ""}${host}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "remote";
  const runnerId = String(raw?.runnerId ?? "").trim() || `ssh-${slug}`;
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(runnerId)) {
    throw makeSshError("E_EVAL_INVALID_INPUT", `Invalid runnerId: "${runnerId}"`);
  }

  const displayName = String(raw?.displayName ?? "").trim() || (user ? `${user}@${host}` : host);

  return {
    runnerId,
    kind: "ssh",
    displayName,
    host,
    ...(user ? { user } : {}),
    ...(cleanPort ? { port: cleanPort } : {}),
    ...(identityFile ? { identityFile } : {}),
    workDir: rawWorkDir,
    maxConcurrency,
  };
}

export function buildSshArgs(runner, remoteCmd) {
  const clean = sanitizeSshRunnerInput(runner);
  const args = [
    "-o", "BatchMode=yes",
    "-o", "ConnectTimeout=10",
    "-o", "ServerAliveInterval=15",
    "-o", "ServerAliveCountMax=3",
    "-o", "StrictHostKeyChecking=accept-new",
  ];
  if (clean.port) {
    args.push("-p", String(clean.port));
  }
  if (clean.identityFile) {
    const expandedKey = clean.identityFile.startsWith("~/")
      ? path.join(os.homedir(), clean.identityFile.slice(2))
      : clean.identityFile;
    args.push("-i", expandedKey, "-o", "IdentitiesOnly=yes");
  }
  const dest = clean.user ? `${clean.user}@${clean.host}` : clean.host;
  args.push("--", dest, remoteCmd);
  return args;
}

export function runSshCommand(runner, remoteCmd, options = {}) {
  const args = buildSshArgs(runner, remoteCmd);
  const timeoutMs = Math.max(2000, Number(options.timeoutMs) || 20000);
  const maxBytes = options.maxBytes ?? 8 * 1024 * 1024;
  const startMs = Date.now();

  return new Promise((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    let stdout = "";
    let stderr = "";
    const child = spawn("ssh", args, {
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
    });

    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (options.signal) options.signal.removeEventListener("abort", onAbort);
      fn(val);
    };

    const killChild = () => {
      try { child.kill("SIGTERM"); } catch {}
      setTimeout(() => {
        try { if (child.exitCode === null) child.kill("SIGKILL"); } catch {}
      }, 800).unref?.();
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killChild();
      finish(resolve, {
        code: 124,
        stdout,
        stderr: stderr || `SSH command timed out after ${timeoutMs}ms`,
        latencyMs: Math.max(1, Date.now() - startMs),
        timedOut: true,
      });
    }, timeoutMs);
    timer.unref?.();

    const onAbort = () => {
      killChild();
      finish(reject, makeSshError("E_EVAL_ABORTED", "SSH operation aborted"));
    };
    if (options.signal) {
      if (options.signal.aborted) {
        onAbort();
        return;
      }
      options.signal.addEventListener("abort", onAbort, { once: true });
    }

    child.stdout.on("data", (chunk) => {
      if (stdout.length < maxBytes) {
        stdout += chunk.toString("utf8");
      }
    });
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 65536) {
        stderr += chunk.toString("utf8");
      }
    });
    child.on("error", (err) => {
      finish(
        reject,
        makeSshError(
          "E_EVAL_SSH_EXEC",
          `Failed to spawn ssh: ${err.message}`,
          "Ensure OpenSSH (`ssh`) is installed and available on PATH.",
        ),
      );
    });
    child.on("close", (code) => {
      finish(resolve, {
        code: typeof code === "number" ? code : 1,
        stdout,
        stderr,
        latencyMs: Math.max(1, Date.now() - startMs),
        timedOut,
      });
    });

    try {
      if (options.stdinText !== undefined && options.stdinText !== null) {
        child.stdin.end(String(options.stdinText), "utf8");
      } else {
        child.stdin.end();
      }
    } catch {}
  });
}

/** Read local ~/.ssh/config (read-only) and return concrete Host aliases for 1-click setup. */
export async function discoverSshConfigHosts() {
  const cfgPath = path.join(os.homedir(), ".ssh", "config");
  let raw = "";
  try {
    raw = await fs.readFile(cfgPath, "utf8");
  } catch {
    return { configPath: cfgPath, found: false, hosts: [] };
  }

  const hosts = [];
  let current = [];
  const pushCurrent = () => {
    for (const entry of current) {
      if (!entry.alias) continue;
      hosts.push(entry);
    }
    current = [];
  };

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const match = /^([A-Za-z0-9_-]+)(?:\s*=\s*|\s+)(.+)$/.exec(line);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const val = match[2].trim();
    if (key === "host") {
      pushCurrent();
      const aliases = val
        .split(/\s+/)
        .filter((a) => a && !/[*?!]/.test(a) && SAFE_HOST_RE.test(a) && !a.startsWith("-"));
      current = aliases.map((alias) => ({ alias }));
    } else if (current.length > 0) {
      for (const entry of current) {
        if (key === "hostname" && !entry.hostName) entry.hostName = val;
        else if (key === "user" && !entry.user) entry.user = val;
        else if (key === "port" && !entry.port) {
          const n = Number(val);
          if (Number.isInteger(n) && n >= 1 && n <= 65535) entry.port = n;
        } else if (key === "identityfile" && !entry.identityFile) {
          entry.identityFile = val.replace(/^["']|["']$/g, "");
        }
      }
    }
  }
  pushCurrent();

  const dedup = [];
  const seen = new Set();
  for (const h of hosts) {
    if (seen.has(h.alias)) continue;
    seen.add(h.alias);
    dedup.push(h);
    if (dedup.length >= 30) break;
  }
  return { configPath: cfgPath, found: true, hosts: dedup };
}

const REMOTE_PROBE_PY = `
import json, os, platform, shutil, subprocess, sys
def run_one(cmd):
    try:
        p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, timeout=4)
        return p.stdout.strip() if p.returncode == 0 else ""
    except Exception:
        return ""
ram = ""
if os.path.exists("/proc/meminfo"):
    try:
        with open("/proc/meminfo") as f:
            for ln in f:
                if ln.startswith("MemTotal:"):
                    kb = int(ln.split()[1])
                    ram = f"{round(kb / 1024 / 1024)} GB"
                    break
    except Exception:
        pass
elif sys.platform == "darwin":
    mb = run_one(["sysctl", "-n", "hw.memsize"])
    if mb.isdigit():
        ram = f"{round(int(mb) / (1024**3))} GB"
gpu = ""
if shutil.which("nvidia-smi"):
    g = run_one(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"])
    if g:
        lines = [x.strip() for x in g.splitlines() if x.strip()]
        gpu = f"{len(lines)}x {lines[0]}" if len(lines) > 1 else lines[0]
node_v = run_one(["node", "-v"]) if shutil.which("node") else ""
docker_v = run_one(["docker", "--version"]) if shutil.which("docker") else ""
print(json.dumps({
    "ok": True,
    "hostname": platform.node(),
    "os": f"{platform.system()} {platform.release()}",
    "arch": platform.machine(),
    "cpus": os.cpu_count() or 1,
    "ram": ram,
    "gpu": gpu,
    "pythonVersion": platform.python_version(),
    "nodeVersion": node_v,
    "dockerVersion": docker_v.split(",")[0] if docker_v else "",
    "runtime": "python3"
}))
`.trim();

/** Zero-side-effect SSH probe detecting OS, CPU, RAM, GPU, Python 3, Node, and Docker. */
export async function probeSshRunner(runner, signal) {
  const clean = sanitizeSshRunnerInput(runner);
  const cmd = `sh -lc 'PY=$(command -v python3 || command -v python); if [ -z "$PY" ]; then echo "__NO_PYTHON__"; exit 127; fi; exec "$PY" -'`;
  const res = await runSshCommand(clean, cmd, {
    stdinText: REMOTE_PROBE_PY,
    timeoutMs: 15000,
    signal,
  });

  if (res.stdout.includes("__NO_PYTHON__")) {
    return {
      runnerId: clean.runnerId,
      ok: false,
      latencyMs: res.latencyMs,
      errorMessage: "Python 3 is not installed on the remote SSH host (required for zero-install remote execution).",
      probedAt: new Date().toISOString(),
    };
  }

  if (res.code !== 0) {
    const rawErr = (res.stderr || res.stdout || `SSH exited with code ${res.code}`).trim();
    const firstLine = rawErr.split(/\r?\n/).filter(Boolean).slice(-2).join(" | ").slice(0, 240);
    return {
      runnerId: clean.runnerId,
      ok: false,
      latencyMs: res.latencyMs,
      errorMessage: firstLine || `SSH exited with code ${res.code}`,
      probedAt: new Date().toISOString(),
    };
  }

  try {
    const jsonLine = res.stdout.trim().split(/\r?\n/).reverse().find((l) => l.trim().startsWith("{"));
    const info = jsonLine ? JSON.parse(jsonLine) : {};
    return {
      runnerId: clean.runnerId,
      ok: true,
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
      runtime: "python3",
      probedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      runnerId: clean.runnerId,
      ok: false,
      latencyMs: res.latencyMs,
      errorMessage: `SSH connected, but probe JSON could not be parsed: ${err instanceof Error ? err.message : String(err)}`,
      probedAt: new Date().toISOString(),
    };
  }
}

const REMOTE_HTTP_HELPER_PY = `
import json, sys, time, urllib.request, urllib.error

cfg = json.loads(sys.stdin.read() or "{}")
mode = cfg.get("mode", "probe")
base_url = str(cfg.get("baseUrl", "")).rstrip("/")
proto = str(cfg.get("protocol", "openai_chat"))
model = str(cfg.get("modelName", ""))
api_key = str(cfg.get("apiKey", ""))
t0 = time.time()

def make_headers():
    h = {"Content-Type": "application/json", "Accept": "application/json"}
    if proto == "anthropic_messages":
        if api_key: h["x-api-key"] = api_key
        h["anthropic-version"] = "2023-06-01"
    elif proto == "gemini_generate":
        if api_key: h["x-goog-api-key"] = api_key
    else:
        if api_key: h["Authorization"] = f"Bearer {api_key}"
    return h

try:
    if mode == "discover":
        url = f"{base_url}/models"
        req = urllib.request.Request(url, headers=make_headers(), method="GET")
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8", "replace"))
            items = data.get("data") or data.get("models") or []
            ids = []
            for it in items:
                if isinstance(it, dict):
                    mid = it.get("id") or it.get("name")
                    if isinstance(mid, str):
                        if mid.startswith("models/"): mid = mid[7:]
                        ids.append(mid)
            print(json.dumps({"ok": True, "httpStatus": resp.status, "latencyMs": max(1, int((time.time()-t0)*1000)), "models": ids[:60], "recommendedModel": ids[0] if ids else None}))
    else:
        if proto == "anthropic_messages":
            url = f"{base_url}/messages"
            body = {"model": model, "max_tokens": 8, "messages": [{"role": "user", "content": "Reply with OK."}]}
        elif proto == "gemini_generate":
            url = f"{base_url}/models/{model}:generateContent"
            body = {"contents": [{"role": "user", "parts": [{"text": "Reply with OK."}]}], "generationConfig": {"maxOutputTokens": 8}}
        elif proto == "openai_completions":
            url = f"{base_url}/completions"
            body = {"model": model, "prompt": "Reply with OK.", "max_tokens": 8, "temperature": 0}
        else:
            url = f"{base_url}/chat/completions"
            body = {"model": model, "messages": [{"role": "user", "content": "Reply with OK."}], "max_tokens": 8, "temperature": 0}
        req = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"), headers=make_headers(), method="POST")
        with urllib.request.urlopen(req, timeout=12) as resp:
            data = json.loads(resp.read().decode("utf-8", "replace"))
            obs = data.get("model") or data.get("modelVersion") or model
            print(json.dumps({"ok": True, "httpStatus": resp.status, "latencyMs": max(1, int((time.time()-t0)*1000)), "observedModel": obs}))
except urllib.error.HTTPError as e:
    err_body = ""
    try: err_body = e.read().decode("utf-8", "replace")[:200]
    except Exception: pass
    print(json.dumps({"ok": False, "httpStatus": e.code, "latencyMs": max(1, int((time.time()-t0)*1000)), "errorMessage": f"HTTP {e.code}: {err_body or e.reason}"}))
except Exception as e:
    print(json.dumps({"ok": False, "latencyMs": max(1, int((time.time()-t0)*1000)), "errorMessage": str(e)[:220]}))
`.trim();

async function runRemoteHttpHelper(runner, payload, signal) {
  const b64Script = Buffer.from(REMOTE_HTTP_HELPER_PY, "utf8").toString("base64");
  const cmd = `sh -lc 'PY=$(command -v python3 || command -v python); if [ -z "$PY" ]; then echo "{\\"ok\\":false,\\"errorMessage\\":\\"python3 not installed on SSH host\\"}"; exit 0; fi; exec "$PY" -c "import base64; exec(base64.b64decode(\\"${b64Script}\\").decode())"'`;
  const res = await runSshCommand(runner, cmd, {
    stdinText: JSON.stringify(payload),
    timeoutMs: 18000,
    signal,
  });
  if (res.code !== 0 && !res.stdout.trim().startsWith("{")) {
    return {
      ok: false,
      latencyMs: res.latencyMs,
      errorMessage: (res.stderr || res.stdout || `SSH exited ${res.code}`).trim().slice(0, 220),
    };
  }
  const line = res.stdout.trim().split(/\r?\n/).reverse().find((l) => l.trim().startsWith("{"));
  try {
    return line ? JSON.parse(line) : { ok: false, latencyMs: res.latencyMs, errorMessage: "Empty response from SSH probe" };
  } catch {
    return { ok: false, latencyMs: res.latencyMs, errorMessage: "Invalid JSON from SSH probe" };
  }
}

export async function discoverModelsOverSsh(runner, input, signal) {
  const out = await runRemoteHttpHelper(
    runner,
    {
      mode: "discover",
      baseUrl: input.baseUrl,
      protocol: input.protocol || "openai_chat",
      apiKey: input.apiKey || "",
    },
    signal,
  );
  return {
    ok: Boolean(out.ok),
    protocol: input.protocol || "openai_chat",
    models: Array.isArray(out.models) ? out.models : [],
    ...(out.recommendedModel ? { recommendedModel: out.recommendedModel } : {}),
    latencyMs: Number(out.latencyMs) || 1,
    ...(out.httpStatus !== undefined ? { httpStatus: out.httpStatus } : {}),
    ...(out.errorMessage ? { errorMessage: out.errorMessage } : {}),
  };
}

export async function probeModelOverSsh(runner, target, apiKey, signal) {
  const out = await runRemoteHttpHelper(
    runner,
    {
      mode: "probe",
      baseUrl: target.endpoint?.baseUrl || "",
      modelName: target.endpoint?.modelName || target.targetId,
      protocol: target.endpoint?.protocol || "openai_chat",
      apiKey: apiKey || "",
    },
    signal,
  );
  return {
    targetId: target.targetId,
    ok: Boolean(out.ok),
    ...(out.httpStatus !== undefined ? { httpStatus: out.httpStatus } : {}),
    latencyMs: Number(out.latencyMs) || 1,
    ...(out.observedModel ? { observedModel: out.observedModel } : {}),
    ...(out.errorMessage ? { errorMessage: out.errorMessage } : {}),
    probedAt: new Date().toISOString(),
  };
}

/**
 * Self-contained, zero-dependency Python 3 remote evaluation worker.
 * Runs detached on the SSH host, supports OpenAI/Anthropic/Gemini protocols,
 * thinking normalization, multi-concurrency, A/B candidate+baseline, remote
 * code_exec unit tests, and external_runner command suites.
 */
export const REMOTE_PYTHON_WORKER_PY = `#!/usr/bin/env python3
import concurrent.futures
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

JOB_DIR = os.path.dirname(os.path.abspath(__file__))
JOB_PATH = os.path.join(JOB_DIR, "job.json")
SECRETS_PATH = os.path.join(JOB_DIR, "secrets.json")
STATUS_PATH = os.path.join(JOB_DIR, "status.json")
CASES_PATH = os.path.join(JOB_DIR, "cases.jsonl")

CANCELLED = threading.Event()
LOCK = threading.Lock()

def handle_signal(signum, frame):
    CANCELLED.set()

signal.signal(signal.SIGTERM, handle_signal)
signal.signal(signal.SIGINT, handle_signal)

def iso_now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

def write_status(state, completed, total, message=""):
    payload = {
        "state": state,
        "pid": os.getpid(),
        "completedCases": completed,
        "totalCases": total,
        "progressRatio": round(completed / total, 4) if total > 0 else 0.0,
        "updatedAt": iso_now(),
    }
    if message:
        payload["message"] = message[:600]
    tmp = STATUS_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f)
    os.replace(tmp, STATUS_PATH)

def append_case(sample):
    line = json.dumps(sample, ensure_ascii=False)
    with LOCK:
        with open(CASES_PATH, "a", encoding="utf-8") as f:
            f.write(line + "\\n")
            f.flush()

TAG_ALT = r"think|thinking|thought|reasoning|analysis|scratchpad|seed:think"

def strip_thinking(raw):
    if not raw:
        return ""
    if re.search(r"<\\|channel\\|>(?:analysis|final)<\\|message\\|>", raw, re.I):
        m = re.search(r"<\\|channel\\|>final<\\|message\\|>([\\s\\S]*?)(?:<\\|return\\|>|<\\|end\\|>|$)", raw, re.I)
        return m.group(1).strip() if m else ""
    cleaned = re.sub(rf"<({TAG_ALT})(?:\\s[^>]*)?>[\\s\\S]*?</\\1\\s*>", "", raw, flags=re.I)
    cleaned = re.sub(r"<\\|begin_of_thought\\|>[\\s\\S]*?<\\|end_of_thought\\|>", "", cleaned, flags=re.I)
    cleaned = re.sub(r"<\\|thought\\|>[\\s\\S]*?<\\|/thought\\|>", "", cleaned, flags=re.I)
    cleaned = re.sub(r"\\[(thought|think)\\][\\s\\S]*?\\[/\\1\\]", "", cleaned, flags=re.I)
    unclosed = re.search(rf"<({TAG_ALT})(?:\\s[^>]*)?>|<\\|begin_of_thought\\|>|<\\|thought\\|>|\\[(?:thought|think)\\]", cleaned, re.I)
    if unclosed:
        cleaned = cleaned[:unclosed.start()]
    else:
        orphan = re.search(rf"</(?:{TAG_ALT})\\s*>|<\\|end_of_thought\\|>|<\\|/thought\\|>|\\[/(?:thought|think)\\]", cleaned, re.I)
        if orphan:
            cleaned = cleaned[orphan.end():]
    return cleaned.strip()

def build_messages(case_input, sys_prompt):
    msgs = []
    if isinstance(case_input, dict) and isinstance(case_input.get("messages"), list) and len(case_input["messages"]) > 0:
        for m in case_input["messages"]:
            if isinstance(m, dict):
                msgs.append({"role": str(m.get("role", "user")), "content": str(m.get("content", ""))})
    else:
        prompt = case_input.get("prompt", "") if isinstance(case_input, dict) else str(case_input or "")
        msgs.append({"role": "user", "content": str(prompt)})
    if sys_prompt:
        if msgs and msgs[0]["role"] == "system":
            msgs[0]["content"] = sys_prompt + "\\n\\n" + msgs[0]["content"]
        else:
            msgs.insert(0, {"role": "system", "content": sys_prompt})
    return msgs

def invoke_model(target, api_key, messages, params):
    ep = target.get("endpoint") or {}
    base_url = str(ep.get("baseUrl", "")).rstrip("/")
    proto = str(ep.get("protocol", "openai_chat"))
    model = str(ep.get("modelName") or target.get("targetId") or "")
    temp = params.get("temperature", 0)
    max_tokens = int(params.get("maxTokens") or 2048)
    timeout_s = max(5.0, min(600.0, float(params.get("timeoutMs") or 120000) / 1000.0))
    extra_headers = ep.get("extraHeaders") if isinstance(ep.get("extraHeaders"), dict) else {}
    extra_body = ep.get("extraBody") if isinstance(ep.get("extraBody"), dict) else {}

    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    for k, v in extra_headers.items():
        headers[str(k)] = str(v)

    if proto == "anthropic_messages":
        if api_key:
            headers["x-api-key"] = api_key
        headers.setdefault("anthropic-version", "2023-06-01")
        sys_parts = [m["content"] for m in messages if m["role"] == "system" and m["content"]]
        non_sys = [m for m in messages if m["role"] != "system"]
        url = f"{base_url}/messages"
        body = {
            **extra_body,
            "model": model,
            "max_tokens": max_tokens,
            "temperature": temp,
            "messages": non_sys or [{"role": "user", "content": ""}],
        }
        if sys_parts:
            body["system"] = "\\n\\n".join(sys_parts)
    elif proto == "gemini_generate":
        if api_key:
            headers["x-goog-api-key"] = api_key
        sys_parts = [{"text": m["content"]} for m in messages if m["role"] == "system" and m["content"]]
        contents = []
        for m in messages:
            if m["role"] == "system":
                continue
            role = "model" if m["role"] == "assistant" else "user"
            contents.append({"role": role, "parts": [{"text": m["content"]}]})
        url = f"{base_url}/models/{model}:generateContent"
        body = {
            **extra_body,
            "contents": contents or [{"role": "user", "parts": [{"text": ""}]}],
            "generationConfig": {"temperature": temp, "maxOutputTokens": max_tokens},
        }
        if sys_parts:
            body["systemInstruction"] = {"parts": sys_parts}
    elif proto == "openai_completions":
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        prompt_text = "\\n\\n".join(m["content"] for m in messages if m["content"])
        url = f"{base_url}/completions"
        body = {
            **extra_body,
            "model": model,
            "prompt": prompt_text,
            "temperature": temp,
            "max_tokens": max_tokens,
        }
    else:
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        url = f"{base_url}/chat/completions"
        body = {
            **extra_body,
            "model": model,
            "messages": messages,
            "temperature": temp,
            "max_tokens": max_tokens,
        }

    req_data = json.dumps(body).encode("utf-8")
    last_err = ""
    last_http = None
    for attempt in range(3):
        if CANCELLED.is_set():
            return {"ok": False, "text": "", "finishReason": "cancelled", "latencyMs": 0, "errorMessage": "Cancelled"}
        t0 = time.time()
        try:
            req = urllib.request.Request(url, data=req_data, headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                raw_bytes = resp.read()
                latency_ms = max(1, int((time.time() - t0) * 1000))
                data = json.loads(raw_bytes.decode("utf-8", "replace"))
                text = ""
                finish_reason = None
                obs_model = model
                usage = {"latencyMs": latency_ms}
                if proto == "anthropic_messages":
                    blocks = data.get("content") or []
                    thinking = "\\n".join(str(b.get("thinking", "")).strip() for b in blocks if isinstance(b, dict) and b.get("type") == "thinking" and b.get("thinking"))
                    text_out = "".join(str(b.get("text", "")) for b in blocks if isinstance(b, dict) and b.get("type") == "text")
                    text = f"<think>\\n{thinking}\\n</think>\\n{text_out}" if (thinking and text_out) else (f"<think>\\n{thinking}\\n</think>" if thinking else text_out)
                    sr = data.get("stop_reason")
                    finish_reason = "length" if sr == "max_tokens" else sr
                    u = data.get("usage") or {}
                    if isinstance(u.get("input_tokens"), int): usage["promptTokens"] = u["input_tokens"]
                    if isinstance(u.get("output_tokens"), int): usage["completionTokens"] = u["output_tokens"]
                    if isinstance(data.get("model"), str): obs_model = data["model"]
                elif proto == "gemini_generate":
                    cands = data.get("candidates") or []
                    c0 = cands[0] if cands else {}
                    parts = (c0.get("content") or {}).get("parts") or []
                    thinking = "\\n".join(str(p.get("text", "")).strip() for p in parts if isinstance(p, dict) and p.get("thought") is True and p.get("text"))
                    text_out = "".join(str(p.get("text", "")) for p in parts if isinstance(p, dict) and p.get("thought") is not True and isinstance(p.get("text"), str))
                    text = f"<think>\\n{thinking}\\n</think>\\n{text_out}" if (thinking and text_out) else (f"<think>\\n{thinking}\\n</think>" if thinking else text_out)
                    gf = c0.get("finishReason")
                    finish_reason = "length" if gf == "MAX_TOKENS" else (str(gf).lower() if gf else None)
                    u = data.get("usageMetadata") or {}
                    if isinstance(u.get("promptTokenCount"), int): usage["promptTokens"] = u["promptTokenCount"]
                    if isinstance(u.get("candidatesTokenCount"), int): usage["completionTokens"] = u["candidatesTokenCount"]
                    if isinstance(data.get("modelVersion"), str): obs_model = data["modelVersion"]
                else:
                    choices = data.get("choices") or []
                    c0 = choices[0] if choices else {}
                    msg = c0.get("message") or {}
                    raw_content = msg.get("content") if isinstance(msg.get("content"), str) else (c0.get("text") if isinstance(c0.get("text"), str) else "")
                    rd = msg.get("reasoning_details")
                    rd_txt = "\\n".join(str(d.get("text") or d.get("summary") or "") for d in rd if isinstance(d, dict)) if isinstance(rd, list) else ""
                    reasoning = str(msg.get("reasoning_content") or msg.get("reasoning") or rd_txt or "").strip()
                    already_tagged = bool(re.match(rf"^<(?:{TAG_ALT})(?:\\s[^>]*)?>", raw_content.lstrip(), re.I))
                    if reasoning and not already_tagged:
                        text = f"<think>\\n{reasoning}\\n</think>\\n{raw_content}" if raw_content else f"<think>\\n{reasoning}\\n</think>"
                    else:
                        text = raw_content
                    finish_reason = c0.get("finish_reason")
                    u = data.get("usage") or {}
                    if isinstance(u.get("prompt_tokens"), int): usage["promptTokens"] = u["prompt_tokens"]
                    if isinstance(u.get("completion_tokens"), int): usage["completionTokens"] = u["completion_tokens"]
                    if isinstance(data.get("model"), str): obs_model = data["model"]
                return {
                    "ok": True,
                    "text": text,
                    "finishReason": finish_reason,
                    "observedModel": obs_model,
                    "usage": usage,
                    "serverRequestId": data.get("id") if isinstance(data.get("id"), str) else None,
                }
        except urllib.error.HTTPError as e:
            last_http = e.code
            try:
                err_txt = e.read().decode("utf-8", "replace")[:260]
            except Exception:
                err_txt = str(e.reason)
            last_err = f"HTTP {e.code}: {err_txt}"
            if e.code in (429, 502, 503, 504) and attempt < 2 and not CANCELLED.is_set():
                time.sleep(min(4.0, 0.8 * (2 ** attempt)))
                continue
            return {"ok": False, "text": "", "finishReason": "error", "httpStatus": e.code, "usage": {"latencyMs": max(1, int((time.time() - t0) * 1000))}, "errorMessage": last_err}
        except Exception as e:
            last_err = str(e)[:260]
            if attempt < 2 and not CANCELLED.is_set():
                time.sleep(min(3.0, 0.6 * (2 ** attempt)))
                continue
            return {"ok": False, "text": "", "finishReason": "error", "httpStatus": last_http, "usage": {"latencyMs": max(1, int((time.time() - t0) * 1000))}, "errorMessage": last_err}
    return {"ok": False, "text": "", "finishReason": "error", "usage": {"latencyMs": 0}, "errorMessage": last_err or "Request failed"}

def extract_code_block(response_text, language):
    cleaned = strip_thinking(response_text)
    lang_pat = r"(?:python|py)" if language == "python" else r"(?:javascript|js|mjs|node)"
    m = re.search(rf"\`\`\`{lang_pat}\\s*\\r?\\n([\\s\\S]*?)\`\`\`", cleaned, re.I)
    if m:
        return m.group(1).strip()
    m2 = re.search(r"\`\`\`[a-zA-Z0-9_-]*\\s*\\r?\\n([\\s\\S]*?)\`\`\`", cleaned)
    if m2:
        return m2.group(1).strip()
    return cleaned

def run_remote_code_exec(response_text, test_code, language, timeout_s=15):
    lang = "python" if language == "python" else "javascript"
    candidate_code = extract_code_block(response_text, lang)
    if not candidate_code.strip():
        return {
            "verdict": "fail",
            "score": 0,
            "reason": "code_exec: empty candidate code extracted",
            "extractedValue": {
                "language": lang, "exitCode": 1, "timedOut": False,
                "candidateCode": "", "testCode": test_code, "stdout": "", "stderr": "Empty candidate code",
            },
        }
    tmp_dir = tempfile.mkdtemp(prefix="agh_code_")
    try:
        ext = "py" if lang == "python" else "mjs"
        script_path = os.path.join(tmp_dir, f"solution.{ext}")
        full_src = candidate_code + "\\n\\n" + (test_code or "") + "\\n"
        with open(script_path, "w", encoding="utf-8") as f:
            f.write(full_src)
        runtime_bin = sys.executable if lang == "python" else (shutil.which("node") or "node")
        try:
            proc = subprocess.run(
                [runtime_bin, script_path],
                cwd=tmp_dir,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=max(2, min(60, int(timeout_s))),
            )
            passed = proc.returncode == 0
            return {
                "verdict": "pass" if passed else "fail",
                "score": 1 if passed else 0,
                "reason": f"remote code_exec ({lang}) passed (exit 0)" if passed else f"remote code_exec ({lang}) failed (exit {proc.returncode})",
                "extractedValue": {
                    "language": lang,
                    "exitCode": proc.returncode,
                    "timedOut": False,
                    "candidateCode": candidate_code[:8192],
                    "testCode": (test_code or "")[:8192],
                    "stdout": (proc.stdout or "")[:4096],
                    "stderr": (proc.stderr or "")[:4096],
                },
            }
        except subprocess.TimeoutExpired as te:
            return {
                "verdict": "fail",
                "score": 0,
                "reason": f"remote code_exec ({lang}) timed out after {timeout_s}s",
                "extractedValue": {
                    "language": lang,
                    "exitCode": 124,
                    "timedOut": True,
                    "candidateCode": candidate_code[:8192],
                    "testCode": (test_code or "")[:8192],
                    "stdout": (te.stdout.decode("utf-8", "replace") if isinstance(te.stdout, bytes) else (te.stdout or ""))[:4096],
                    "stderr": (te.stderr.decode("utf-8", "replace") if isinstance(te.stderr, bytes) else (te.stderr or "Timed out"))[:4096],
                },
            }
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

def run_external_suite(job, secrets):
    spec = job.get("runnerSpec") or {}
    cmd = spec.get("command")
    if not cmd:
        raise RuntimeError("External runner benchmark missing runnerSpec.command")
    out_json = os.path.join(JOB_DIR, "eval_output.json")
    cand = job.get("candidateTarget") or {}
    ep = cand.get("endpoint") or {}
    env = dict(os.environ)
    env["EVAL_RUN_ID"] = str(job.get("runId", ""))
    env["EVAL_TASK_NAME"] = str(spec.get("taskName", ""))
    env["EVAL_CASE_LIMIT"] = str(job.get("caseLimit") or 0)
    env["EVAL_MODEL_NAME"] = str(ep.get("modelName") or cand.get("targetId") or "")
    env["EVAL_BASE_URL"] = str(ep.get("baseUrl") or "")
    env["EVAL_API_KEY"] = str(secrets.get("candidateApiKey") or "")
    env["EVAL_OUTPUT_JSON"] = out_json
    write_status("running", 0, int(job.get("caseLimit") or 1), "Running external suite on SSH host")
    proc = subprocess.Popen(cmd, shell=isinstance(cmd, str), cwd=JOB_DIR, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    while proc.poll() is None:
        if CANCELLED.is_set():
            proc.terminate()
            try: proc.wait(timeout=3)
            except Exception: proc.kill()
            write_status("cancelled", 0, 1, "Cancelled by user")
            return
        time.sleep(0.4)
    _, stderr = proc.communicate()
    if proc.returncode != 0:
        raise RuntimeError(f"External runner exited {proc.returncode}: {(stderr or '')[:300]}")
    if os.path.exists(out_json):
        with open(out_json, "r", encoding="utf-8") as f:
            data = json.load(f)
        samples = data.get("caseSamples") or data.get("samples") or (data if isinstance(data, list) else [])
        for idx, s in enumerate(samples):
            if isinstance(s, dict):
                s.setdefault("caseId", f"case_{idx+1}")
                s.setdefault("responseText", "")
                s["nativeGraded"] = True
                append_case(s)
        write_status("completed", len(samples), max(1, len(samples)))
    else:
        write_status("completed", 0, 1, "External runner finished without eval_output.json")

def main():
    completed = 0
    total = 0
    try:
        with open(JOB_PATH, "r", encoding="utf-8") as f:
            job = json.load(f)
        secrets = {}
        if os.path.exists(SECRETS_PATH):
            with open(SECRETS_PATH, "r", encoding="utf-8") as f:
                secrets = json.load(f)

        if job.get("evalMode") == "external_runner":
            run_external_suite(job, secrets)
            return

        cases = job.get("cases") or []
        cand = job.get("candidateTarget")
        base = job.get("baselineTarget")
        trials = max(1, int(job.get("trialsPerCase") or 1))
        conc = max(1, min(32, int(job.get("concurrency") or 4)))
        params = job.get("inferenceParams") or {}
        sys_prompt = str(params.get("systemPrompt") or "").strip()

        tasks = []
        for c in cases:
            for trial_no in range(1, trials + 1):
                tasks.append(("candidate", cand, secrets.get("candidateApiKey", ""), c, trial_no))
                if base:
                    tasks.append(("baseline", base, secrets.get("baselineApiKey", ""), c, trial_no))

        total = len(tasks)
        write_status("running", 0, total)

        def run_one_task(item):
            role, target, api_key, case_obj, attempt_no = item
            if CANCELLED.is_set():
                return None
            msgs = build_messages(case_obj.get("input"), sys_prompt)
            resp = invoke_model(target, api_key, msgs, params)
            sample = {
                "targetRole": role,
                "caseId": case_obj["caseId"],
                "attemptNo": attempt_no,
                "responseText": resp.get("text", ""),
                "observedModel": resp.get("observedModel"),
                "finishReason": resp.get("finishReason"),
                "usage": resp.get("usage"),
                "serverRequestId": resp.get("serverRequestId"),
            }
            if not resp.get("ok"):
                sample["verdict"] = "error"
                sample["score"] = 0
                sample["reason"] = resp.get("errorMessage") or "Remote request failed"
                sample["nativeGraded"] = True
            elif case_obj.get("remoteCodeExec"):
                cg = run_remote_code_exec(
                    sample["responseText"],
                    str(case_obj.get("testCode") or ""),
                    str(case_obj.get("codeLanguage") or "python"),
                    int(case_obj.get("codeTimeoutSec") or 15),
                )
                sample["verdict"] = cg["verdict"]
                sample["score"] = cg["score"]
                sample["reason"] = cg["reason"]
                sample["extractedValue"] = cg["extractedValue"]
                sample["nativeGraded"] = True
            return sample

        with concurrent.futures.ThreadPoolExecutor(max_workers=conc) as pool:
            futs = [pool.submit(run_one_task, t) for t in tasks]
            for fut in concurrent.futures.as_completed(futs):
                if CANCELLED.is_set():
                    break
                res = fut.result()
                if res is not None:
                    append_case(res)
                    completed += 1
                    write_status("running", completed, total)

        if CANCELLED.is_set():
            write_status("cancelled", completed, total, "Cancelled by user")
        else:
            write_status("completed", completed, total)
    except Exception as exc:
        write_status("failed", completed, max(1, total), str(exc))
        raise
    finally:
        try:
            if os.path.exists(SECRETS_PATH):
                os.remove(SECRETS_PATH)
        except Exception:
            pass

if __name__ == "__main__":
    main()
`;

const REMOTE_SUBMIT_BOOTSTRAP_PY = `
import json, os, subprocess, sys
payload = json.loads(sys.stdin.read())
work_dir = os.path.expanduser(payload["workDir"])
job_id = payload["cloudJobId"]
job_dir = os.path.join(work_dir, "jobs", job_id)
os.makedirs(job_dir, mode=0o700, exist_ok=True)
try: os.chmod(job_dir, 0o700)
except Exception: pass
worker_path = os.path.join(job_dir, "worker.py")
job_path = os.path.join(job_dir, "job.json")
secrets_path = os.path.join(job_dir, "secrets.json")
status_path = os.path.join(job_dir, "status.json")
log_path = os.path.join(job_dir, "worker.log")
with open(worker_path, "w", encoding="utf-8") as f:
    f.write(payload["workerScript"])
with open(job_path, "w", encoding="utf-8") as f:
    json.dump(payload["job"], f)
fd = os.open(secrets_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w", encoding="utf-8") as f:
    json.dump(payload["secrets"], f)
with open(status_path, "w", encoding="utf-8") as f:
    json.dump({"state": "queued", "completedCases": 0, "totalCases": payload["totalTasks"], "progressRatio": 0.0}, f)
log_f = open(log_path, "ab")
proc = subprocess.Popen(
    [sys.executable, worker_path],
    cwd=job_dir,
    stdin=subprocess.DEVNULL,
    stdout=log_f,
    stderr=subprocess.STDOUT,
    start_new_session=True,
    close_fds=True,
)
print(json.dumps({"started": True, "pid": proc.pid, "jobDir": job_dir}))
`.trim();

const REMOTE_STATUS_PY = `
import json, os, sys
cfg = json.loads(sys.stdin.read())
job_dir = os.path.join(os.path.expanduser(cfg["workDir"]), "jobs", cfg["cloudJobId"])
status_path = os.path.join(job_dir, "status.json")
if not os.path.exists(status_path):
    print(json.dumps({"state": "failed", "message": "Remote job status file not found"}))
    sys.exit(0)
with open(status_path, "r", encoding="utf-8") as f:
    st = json.load(f)
pid = st.get("pid")
if st.get("state") in ("running", "queued") and isinstance(pid, int) and pid > 1:
    alive = True
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        alive = False
    except PermissionError:
        alive = True
    if not alive:
        # Re-read once in case it finished cleanly right between reads
        with open(status_path, "r", encoding="utf-8") as f:
            st = json.load(f)
        if st.get("state") in ("running", "queued"):
            tail = ""
            log_path = os.path.join(job_dir, "worker.log")
            if os.path.exists(log_path):
                try:
                    with open(log_path, "r", encoding="utf-8", errors="replace") as lf:
                        tail = lf.read()[-400:].strip()
                except Exception:
                    pass
            st["state"] = "failed"
            st["message"] = f"Remote SSH worker exited unexpectedly: {tail}" if tail else "Remote SSH worker exited unexpectedly"
print(json.dumps(st))
`.trim();

const REMOTE_CASES_PY = `
import json, os, sys
cfg = json.loads(sys.stdin.read())
job_dir = os.path.join(os.path.expanduser(cfg["workDir"]), "jobs", cfg["cloudJobId"])
cases_path = os.path.join(job_dir, "cases.jsonl")
offset = max(0, int(cfg.get("offset", 0)))
limit = max(1, min(500, int(cfg.get("limit", 200))))
items = []
total = 0
if os.path.exists(cases_path):
    with open(cases_path, "r", encoding="utf-8") as f:
        for idx, line in enumerate(f):
            ln = line.strip()
            if not ln:
                continue
            total += 1
            if idx < offset:
                continue
            if len(items) < limit:
                try:
                    items.append(json.loads(ln))
                except Exception:
                    pass
next_off = offset + len(items) if (offset + len(items)) < total else None
print(json.dumps({"items": items, "total": total, "nextOffset": next_off}))
`.trim();

const REMOTE_CANCEL_PY = `
import json, os, signal, sys
cfg = json.loads(sys.stdin.read())
job_dir = os.path.join(os.path.expanduser(cfg["workDir"]), "jobs", cfg["cloudJobId"])
status_path = os.path.join(job_dir, "status.json")
killed = False
if os.path.exists(status_path):
    with open(status_path, "r", encoding="utf-8") as f:
        st = json.load(f)
    pid = st.get("pid")
    if isinstance(pid, int) and pid > 1:
        try:
            os.killpg(pid, signal.SIGTERM)
            killed = True
        except Exception:
            try:
                os.kill(pid, signal.SIGTERM)
                killed = True
            except Exception:
                pass
print(json.dumps({"cancelled": True, "signalled": killed}))
`.trim();

function makePyRunnerCmd(scriptSource) {
  const b64 = Buffer.from(scriptSource, "utf8").toString("base64");
  return `sh -lc 'PY=$(command -v python3 || command -v python); if [ -z "$PY" ]; then echo "__NO_PYTHON__"; exit 127; fi; exec "$PY" -c "import base64; exec(base64.b64decode(\\"${b64}\\").decode())"'`;
}

export class SshExternalRunnerAdapter {
  constructor(repo, credentials) {
    this.repo = repo;
    this.credentials = credentials;
    this.jobRunnerMap = new Map();
    this.byKey = new Map();
  }

  resolveRunnerForJob(cloudJobId) {
    const cachedId = this.jobRunnerMap.get(cloudJobId);
    if (cachedId) {
      const r = this.repo.getRunner(cachedId);
      if (r) return r;
    }
    // Recover across restarts by scanning saved runs for matching cloudJobId
    const runs = this.repo.listRuns(100);
    for (const run of runs) {
      if (run.runnerExecution?.cloudJobId === cloudJobId && run.runnerExecution?.runnerId) {
        const r = this.repo.getRunner(run.runnerExecution.runnerId);
        if (r) {
          this.jobRunnerMap.set(cloudJobId, r.runnerId);
          return r;
        }
      }
    }
    throw makeSshError("E_EVAL_CLOUD_JOB_FAILED", `SSH runner record not found for remote job: ${cloudJobId}`);
  }

  async lookupByIdempotencyKey(cloudIdempotencyKey) {
    const existing = this.byKey.get(cloudIdempotencyKey);
    return existing ? { cloudJobId: existing } : void 0;
  }

  async submitJob(input, signal) {
    const existingId = this.byKey.get(input.cloudIdempotencyKey);
    if (existingId) return { cloudJobId: existingId };

    const runnerId = input.runnerId;
    const runner = runnerId ? this.repo.getRunner(runnerId) : null;
    if (!runner) {
      throw makeSshError(
        "E_EVAL_INVALID_INPUT",
        `SSH compute runner not found: "${runnerId ?? ""}"`,
        "Configure an SSH runner in Models -> Cloud SSH before launching on SSH.",
      );
    }
    if (!runner.approved) {
      throw makeSshError(
        "E_EVAL_APPROVAL_REQUIRED",
        `SSH compute runner "${runner.runnerId}" has not been approved via eval.runner.upsert.`,
      );
    }

    const digest = createHash("sha256")
      .update(`${input.cloudIdempotencyKey}:${Date.now()}`)
      .digest("hex")
      .slice(0, 12);
    const cloudJobId = `sshjob_${digest}`;
    if (!SAFE_JOB_ID_RE.test(cloudJobId)) {
      throw makeSshError("E_EVAL_INVALID_INPUT", "Generated invalid cloudJobId");
    }

    const candidateApiKey = input.target?.endpoint?.credentialRef
      ? (await this.credentials.resolve(input.target.endpoint.credentialRef)) ?? ""
      : "";
    const baselineApiKey = input.baselineTarget?.endpoint?.credentialRef
      ? (await this.credentials.resolve(input.baselineTarget.endpoint.credentialRef)) ?? ""
      : "";

    const rawCases = input.dataset?.cases ?? [];
    const defaultGrader = input.benchmarkVersion?.manifest?.defaultGrader;
    const casePayload = rawCases.map((c) => {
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

    const roleCount = input.baselineTarget ? 2 : 1;
    const trials = Math.max(1, Number(input.trialsPerCase) || 1);
    const totalTasks =
      input.benchmarkVersion?.evalMode === "external_runner"
        ? Math.max(1, Number(input.caseLimit) || 1)
        : casePayload.length * roleCount * trials;

    const concurrency = Math.max(
      1,
      Math.min(runner.maxConcurrency || 16, Number(input.concurrency) || 4),
    );

    const bootstrapPayload = {
      workDir: runner.workDir || "~/.agh-eval-remote",
      cloudJobId,
      totalTasks,
      workerScript: REMOTE_PYTHON_WORKER_PY,
      job: {
        cloudJobId,
        runId: input.runId,
        evalMode: input.benchmarkVersion?.evalMode || "api_single_turn",
        gradingMode: input.gradingMode || "agh_eval",
        concurrency,
        trialsPerCase: trials,
        caseLimit: input.caseLimit,
        inferenceParams: input.inferenceParams || {},
        candidateTarget: input.target,
        ...(input.baselineTarget ? { baselineTarget: input.baselineTarget } : {}),
        ...(input.benchmarkVersion?.runnerSpec ? { runnerSpec: input.benchmarkVersion.runnerSpec } : {}),
        cases: casePayload,
      },
      secrets: {
        candidateApiKey,
        baselineApiKey,
      },
    };

    const res = await runSshCommand(runner, makePyRunnerCmd(REMOTE_SUBMIT_BOOTSTRAP_PY), {
      stdinText: JSON.stringify(bootstrapPayload),
      timeoutMs: 30000,
      signal,
    });

    if (res.stdout.includes("__NO_PYTHON__")) {
      throw makeSshError("E_EVAL_CLOUD_JOB_FAILED", `Python 3 is not installed on SSH host "${runner.displayName}"`);
    }
    if (res.code !== 0) {
      const msg = (res.stderr || res.stdout || `SSH submit exited ${res.code}`).trim().slice(0, 320);
      throw makeSshError("E_EVAL_CLOUD_JOB_FAILED", `SSH job submission failed on "${runner.displayName}": ${msg}`);
    }

    this.jobRunnerMap.set(cloudJobId, runner.runnerId);
    this.byKey.set(input.cloudIdempotencyKey, cloudJobId);
    return { cloudJobId };
  }

  async getJobStatus(cloudJobId, signal) {
    const runner = this.resolveRunnerForJob(cloudJobId);
    const res = await runSshCommand(runner, makePyRunnerCmd(REMOTE_STATUS_PY), {
      stdinText: JSON.stringify({ workDir: runner.workDir || "~/.agh-eval-remote", cloudJobId }),
      timeoutMs: 15000,
      signal,
    });
    if (res.code !== 0) {
      throw makeSshError("E_EVAL_CLOUD_JOB_FAILED", `SSH status poll failed (network): ${(res.stderr || res.stdout).trim().slice(0, 220)}`);
    }
    const line = res.stdout.trim().split(/\r?\n/).reverse().find((l) => l.trim().startsWith("{"));
    if (!line) {
      throw makeSshError("E_EVAL_CLOUD_JOB_FAILED", "SSH status poll returned empty output");
    }
    const st = JSON.parse(line);
    return {
      cloudJobId,
      state: st.state || "running",
      completedCases: typeof st.completedCases === "number" ? st.completedCases : 0,
      totalCases: typeof st.totalCases === "number" ? st.totalCases : 0,
      progressRatio: typeof st.progressRatio === "number" ? st.progressRatio : 0,
      ...(st.message ? { message: String(st.message) } : {}),
    };
  }

  async getJobCases(cloudJobId, page, signal) {
    const runner = this.resolveRunnerForJob(cloudJobId);
    const res = await runSshCommand(runner, makePyRunnerCmd(REMOTE_CASES_PY), {
      stdinText: JSON.stringify({
        workDir: runner.workDir || "~/.agh-eval-remote",
        cloudJobId,
        offset: page?.offset ?? 0,
        limit: page?.limit ?? 200,
      }),
      timeoutMs: 20000,
      signal,
    });
    if (res.code !== 0) {
      throw makeSshError("E_EVAL_CLOUD_JOB_FAILED", `SSH case fetch failed: ${(res.stderr || res.stdout).trim().slice(0, 220)}`);
    }
    const line = res.stdout.trim().split(/\r?\n/).reverse().find((l) => l.trim().startsWith("{"));
    const parsed = line ? JSON.parse(line) : { items: [], nextOffset: null };
    return {
      items: Array.isArray(parsed.items) ? parsed.items : [],
      nextOffset: typeof parsed.nextOffset === "number" ? parsed.nextOffset : null,
    };
  }

  async cancelJob(cloudJobId, signal) {
    const runner = this.resolveRunnerForJob(cloudJobId);
    await runSshCommand(runner, makePyRunnerCmd(REMOTE_CANCEL_PY), {
      stdinText: JSON.stringify({ workDir: runner.workDir || "~/.agh-eval-remote", cloudJobId }),
      timeoutMs: 10000,
      signal,
    });
  }
}

export class CompositeExternalRunner {
  constructor(localRunner, sshRunner, httpRunner = null) {
    this.localRunner = localRunner;
    this.sshRunner = sshRunner;
    this.httpRunner = httpRunner;
  }

  isSshJob(cloudJobId) {
    return typeof cloudJobId === "string" && cloudJobId.startsWith("sshjob_");
  }

  isHttpJob(cloudJobId) {
    return typeof cloudJobId === "string" && cloudJobId.startsWith("httpjob_");
  }

  async lookupByIdempotencyKey(key, signal) {
    if (this.httpRunner) {
      const httpHit = await this.httpRunner.lookupByIdempotencyKey(key, signal);
      if (httpHit) return httpHit;
    }
    const sshHit = await this.sshRunner.lookupByIdempotencyKey(key, signal);
    if (sshHit) return sshHit;
    return this.localRunner.lookupByIdempotencyKey(key, signal);
  }

  async submitJob(input, signal) {
    if (input?.runnerKind === "http" && this.httpRunner) {
      return this.httpRunner.submitJob(input, signal);
    }
    if (input?.runnerId) {
      return this.sshRunner.submitJob(input, signal);
    }
    return this.localRunner.submitJob(input, signal);
  }

  async getJobStatus(cloudJobId, signal) {
    if (this.isHttpJob(cloudJobId) && this.httpRunner) {
      return this.httpRunner.getJobStatus(cloudJobId, signal);
    }
    if (this.isSshJob(cloudJobId)) {
      return this.sshRunner.getJobStatus(cloudJobId, signal);
    }
    return this.localRunner.getJobStatus(cloudJobId, signal);
  }

  async getJobCases(cloudJobId, page, signal) {
    if (this.isHttpJob(cloudJobId) && this.httpRunner) {
      return this.httpRunner.getJobCases(cloudJobId, page, signal);
    }
    if (this.isSshJob(cloudJobId)) {
      return this.sshRunner.getJobCases(cloudJobId, page, signal);
    }
    return this.localRunner.getJobCases ? this.localRunner.getJobCases(cloudJobId, page, signal) : { items: [], nextOffset: null };
  }

  async cancelJob(cloudJobId, signal) {
    if (this.isHttpJob(cloudJobId) && this.httpRunner) {
      return this.httpRunner.cancelJob(cloudJobId, signal);
    }
    if (this.isSshJob(cloudJobId)) {
      return this.sshRunner.cancelJob(cloudJobId, signal);
    }
    return this.localRunner.cancelJob(cloudJobId, signal);
  }

  shutdown() {
    if (this.localRunner?.shutdown) this.localRunner.shutdown();
  }
}
