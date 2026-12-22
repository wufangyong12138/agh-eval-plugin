# Eval Agent Workbench (`@wufangyong12138/eval-workbench`)

Model evaluation workbench plugin for **Agnes Harness (AGH)** (`engines.agh: >=0.1.0 <1.0.0`, Extension API `^5.32.0`).

> **模型评测 Agent 工作台**：面向 Agnes Harness 的免切换应用（Additive UI）模型评测插件，内置独立可视化评测工作台、对话右侧上下文辅助面板，以及普通会话可直接调用的 2 套领域技能与 26 项评测工具。

## Key Capabilities

- **Additive UI (No Application Switching)**: Registers a `primary` sidebar entry (`@wufangyong12138/eval-workbench#eval`) directly in your current AGH workbench without replacing your adopted application. Works even with zero active conversations and syncs live with host locale (`zh-CN` / `en`) and theme (`light` / `dark`).
- **Contextual Conversation Panel**: Provides an optional right-side workbench dock panel (`eval-workbench-panel`) showing live model, benchmark, and recent run summaries with one-click navigation back to the workbench.
- **Normal-Session Skills & Tools**: Registers 2 agent skills (`eval-workbench-guide`, `eval-failure-triage`) and 26 `eval_*` tools directly usable in default conversations.
- **End-to-End Evaluation Workflow**:
  - Connect any OpenAI / Anthropic / Gemini compatible endpoint with auto model discovery and encrypted local credential vault storage (`vault:<id>`).
  - Optional remote Linux SSH runner onboarding (`~/.ssh/config` scan, hardware/runtime probing, remote job dispatch).
  - Pull curated open-source benchmarks (`arc-easy`, `arc-challenge`, `cmmlu-zh`, `ceval-zh`, `gsm8k`, `truthfulqa-mc1`, `humaneval-py`), upload JSONL/JSON/CSV custom datasets with live preview and column mapping, and run automated dataset quality health checks.
  - Smoke checks, AR1-approved full evaluations, A/B paired comparisons with 95% Wilson CI & McNemar significance, multi-model matrix sweeps, reasoning-model 8K presets with collapsible thinking traces, OpenTelemetry Trace audit exports, offline regrading, HTML/CSV/Markdown/SFT/CI-gate exports, leaderboard matrix, and an injection-hardened LLM-as-a-Judge grader sandbox.

## Installation & Native UI Approval

1. Install from the AGH Plugin Market (or via `agh plugins add`), trust, and enable `@wufangyong12138/eval-workbench`.
2. In **Settings → Plugins → Eval Agent Workbench**, click **Review & Add Interface (审核并添加界面)** to approve the additive sidebar workbench and contextual conversation panel without switching applications.
3. To remove the sidebar entry while preserving backend data, click **Revoke Interface Approval (撤销界面批准)** and refresh.

## Verification Record

- **Tested AGH Version**: `AgnesAI-Labs/agnes-harness` `main` (commit `033863d`, Node.js `v24.20.0`)
- **Verified Flows**:
  - Installed, trusted, and enabled without approving additive UI → official AGH workbench untouched; normal-session skills (`eval-workbench-guide`, `eval-failure-triage`) and all 26 `eval_*` tools operational.
  - Approved additive UI → sidebar entry (`模型评测` / `Eval Workbench`) rendered with zero active conversations, live locale/theme sync verified, contextual conversation panel verified.
  - Revoked additive UI approval and refreshed → sidebar entry completely removed (`0` leaked UI nodes) while preserving backend data.
  - Full production acceptance completed with live OpenAI-compatible router (`agnes-3.0-flash` / `agnes-2.5-flash`), online Hugging Face / GitHub benchmarks (`arc-easy` 200 cases, `cmmlu-zh` 100 cases), custom JSONL upload, remote SSH Linux runner dispatch, AR1 full run approval, OTel Trace audit, and prompt-injection LLM judge verification (`0` console/page errors).

## Security Hardening (v1.3.4)

- **Approval-free Sandbox Hardening**: `code_exec` (direct or nested inside `composite`) is explicitly rejected in approval-free `eval_test_grader` / `eval.grader.test`, and host-subprocess benchmarks (`code_exec` / `external_runner`) are rejected in approval-free `eval.run.smoke` and `eval_run_matrix`.
- **Credential Isolation**: Removed arbitrary `env:*` credential resolution from `CompositeCredentialResolver` and `EnvCredentialResolver`; only `vault:<id>` references are accepted, and `vault:<id>` credentials bound to a registered target cannot be reused against a different `baseUrl` in `discoverModels` / `registerEndpoint` / `upsertTarget`.
- **No Shell Interpolation in External Runners**: Refactored `LocalExternalRunnerAdapter.submitJob` across `lm_eval`, `evalscope`, `custom_oci`, and `custom_cmd` to use `spawn(bin, argv, { shell: false })` with strict argument/URL/image/task validation.
- **Approval Boundaries & File Access**: Upgraded `eval_run_benchmark` to `requiresApproval: "always"`, marked all network-calling read-only tools (`eval_discover_models`, `eval_probe_target`, `eval_test_grader`, `eval_recommend_benchmarks`, `eval_pairwise_judge`) with `isOpenWorld: true`, and restricted `eval_check_contamination` `corpusPath` via canonical `realpath` containment strictly to the plugin managed data directory.

## License

Apache-2.0 — see [LICENSE](./LICENSE).
