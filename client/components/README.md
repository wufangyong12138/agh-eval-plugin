# Eval Workbench components

[Workbench entry](../index.js) · [Tab views](../views/) · [Shared logic](../lib/) · [Styles](../styles.css)

## Icons and illustrations

| To change | Open |
| --- | --- |
| An icon shape | [iconPaths.js](icons/iconPaths.js) lists the Lucide shapes alphabetically by name. |
| Icon size, stroke or fallback | [Icon.js](icons/Icon.js) renders the shared icons. |
| Provider logos | [ProviderMark.jsx](icons/ProviderMark.jsx) contains the SVGs for Agnes, Anthropic, DeepSeek, Gemini, OpenAI and Qwen. |
| Which logo a model uses | [ModelLogo.jsx](icons/ModelLogo.jsx) maps model names and IDs to providers. |
| The trophy and podium on the empty leaderboard | [Podium.jsx](leaderboard/Podium.jsx) draws the illustration. Search for `ev-lb-podium` in [styles.css](../styles.css) to adjust its size. |

## Components by feature

| Folder | Components |
| --- | --- |
| [benchmarks](benchmarks/) | [Catalog cards](benchmarks/OpenCatalogCards.js), [dataset quality](benchmarks/DatasetQualityStrip.js), [input preview](benchmarks/FormattedInput.js), [upload preview & column mapper](benchmarks/UploadPreviewMapper.jsx) |
| [cases](cases/) | [Case evidence](cases/CaseEvidence.jsx), [code execution viewer](cases/CodeExecViewer.jsx), [detail drawer](cases/CaseSheet.jsx), [agent timeline](cases/AgentTrajectoryTimeline.js) |
| [chat](chat/) | [Eval Assistant tools](chat/ChatTools.jsx) |
| [leaderboard](leaderboard/) | [Rankings, filters and empty state](leaderboard/LeaderboardMatrix.js), [podium](leaderboard/Podium.jsx) |
| [model-report](model-report/) | [Model comparison and details](model-report/ModelReport.jsx), [charts](model-report/ModelCharts.jsx) |
| [reports](reports/) | [Run history sidebar](reports/RunHistory.jsx), [run overview](reports/ReportOverview.js), [report charts](reports/ReportCharts.jsx), [saved run comparison](reports/SavedRunComparison.jsx), [run details and traces](reports/RunDetails.jsx), [verdict](reports/PlainVerdictStrip.js), [active runs](reports/ActiveRunsPanel.jsx), [progress cards and list](reports/ProgressPanel.jsx), [run details and cancellation](reports/RunDialog.jsx), [live display state](reports/runState.jsx), [throughput chart](reports/ThroughputChart.jsx), [sampled task rates](../lib/runMetrics.js), [per-run subscriptions](../hooks/useRunProgress.js), [score history](reports/ScoreTrendSparkline.js) |
| [shared](shared/) | [Buttons](shared/Button.jsx), [dropdowns](shared/Dropdown.jsx), [text, search, password, number and multiline inputs](shared/Input.jsx), [model output & thinking viewer](shared/ModelOutput.jsx), [quick-start bar](shared/QuickStartBar.jsx), [skeleton loaders](shared/Skeleton.jsx), [error boundary](shared/EvalErrorBoundary.js), [text preview](shared/TextPreview.js) |
| [targets](targets/) | [Cloud SSH compute runners](targets/SshRunnersPanel.jsx) |

For the five tabs, start in [ReportsView](../views/ReportsView.jsx), [LaunchView](../views/LaunchView.jsx), [BenchmarksView](../views/BenchmarksView.jsx), [TargetsView](../views/TargetsView.jsx) or [SandboxView](../views/SandboxView.jsx). The Models tab uses `TargetsView`.

The [client descriptor](../agnes.client.json) loads the generated `client/bundle.js`. Make edits in the source files, then rebuild the client from `client/index.js` using `npx --yes esbuild client/index.js --bundle --format=esm --minify --external:react --loader:.js=jsx --loader:.jsx=jsx --outfile=client/bundle.js`. Icon credits are in [NOTICE.txt](../NOTICE.txt).

## Dropdowns

Use [Dropdown](shared/Dropdown.jsx) for one choice. Pass a visible `label` in forms or a translated `aria-label` for a compact toolbar. Keep the selected value in the parent. Each option needs a unique string `value` and a concise translated `label`. Use `detail` for explanations and IDs. An empty string can represent a choice such as “No baseline”.

```jsx
<Dropdown
  label={t('targets.protocolLabel')}
  value={protocol}
  onValueChange={setProtocol}
  options={protocols.map(item => ({
    value: item.id,
    label: item.name,
    detail: item.description,
    disabled: !item.available,
  }))}
/>
```

Use `disabled` for a locked field and `placeholder` for an unmatched value. `fieldClassName` styles the labeled field and `className` styles the button. Use `align="end"` for a field against the right edge of a toolbar. The shared control handles typeahead, arrows, Home, End, Enter, Space, Escape, Tab, disabled options and scrolling. Closed values use one line and open options wrap.

For actions use [DropdownMenu](shared/DropdownMenu.jsx) with `actions` and a render function receiving `close`. Give each action button `role="menuitem"`. See [ReportOverview](reports/ReportOverview.js). For filters with a search box or checkboxes, omit `actions` to keep native tab order. See [ModelReport](model-report/ModelReport.jsx).

Both controls use [DropdownSurface](shared/DropdownSurface.jsx) to stay inside the visible Harness pane or dialog. Keep positioning here so scrolling, resizing, flipping above the trigger and outside dismissal work the same throughout the plugin.

## Buttons

Use [Button](shared/Button.jsx) for all plugin buttons. It renders a native button with `type="button"` by default. It forwards refs, keyboard events, accessibility attributes and other native props.

```jsx
<Button variant="primary" icon="play" onClick={run} loading={running}>
  {t('sandbox.runBtn')}
</Button>
<Button size="sm" icon="x" variant="ghost" aria-label={t('common.close')} onClick={close} />
<Button variant="chip" aria-pressed={selected} onClick={toggle}>{label}</Button>
```

| Variant | Use |
| --- | --- |
| `secondary` (default) | Standard action or supporting action |
| `primary` | Main action in a section |
| `subtle` | Emphasized utility such as the assistant |
| `ghost` | Compact toolbar or dismiss action |
| `danger` | Confirm a destructive action |
| `chip` | Filter or preset. Supply `aria-pressed` for toggle states |
| `plain` | A specialized control with its own layout, such as a tab, chart, list row, dropdown or stepper |

Use `size="sm"` in toolbars and tables. The standard and compact actions are 36 and 32 CSS pixels high, increasing to 44 and 38 in narrow panes. Use `icon` or `endIcon` with names from [iconPaths.js](icons/iconPaths.js). A single icon without children produces a square button. Pass `iconOnly` when the icon comes through children. Always give an icon-only control a translated `aria-label`.

Use `disabled` when the action is unavailable. Use `loading` for the action in progress. It displays a spinner, sets `aria-busy` and prevents repeat activation. The shared styles in [styles.css](../styles.css) handle both themes, keyboard focus, reduced motion and forced colors.

## Model outputs & thinking

Use [ModelOutput](shared/ModelOutput.jsx) whenever rendering LLM responses anywhere in the workbench. It delegates parsing to [thinkingParser.js](../lib/thinkingParser.js), which automatically recognizes exposed reasoning across model families (`<think>`, `<thinking>`, `<thought>`, `<reasoning>`, `<analysis>`, `<scratchpad>`, `<seed:think>`, `<|begin_of_thought|>`, `<|thought|>`, `[THOUGHT]`/`[THINK]`, OpenAI Harmony `<|channel|>analysis<|message|>`, template-prefilled orphan closing tags, unclosed truncated blocks, and plain `Thinking Process:` blocks).

```jsx
{/* Full card/drawer view with collapsible Thinking, Final output, Raw toggle, and Copy */}
<ModelOutput text={row.responsePreview} truncated={Boolean(row.truncationFlag)} emptyLabel={t('common.emptyResponse')} />

{/* Compact table-row preview with subtle Thinking badge + clean final output */}
<ModelOutput text={item.responsePreview} compact clampLines={2} truncated={Boolean(item.truncationFlag)} emptyLabel="—" />
```

When a response contains no reasoning block, `ModelOutput` renders clean standard text without extra chrome. When a response exposes thinking with no final output afterward (e.g., truncated mid-thought or thought-only), the Thinking section opens automatically and displays a clear notice in the Final output panel.
