# GPT-Craft-07 · Margin Panel, StudyDesk, and Academic Tools

## Direction

The lecture stays in view on desktop. In the margin, left-align the transcript, then use the same gutter for the dock and answer media. Keep the waiting indicator beside the work it describes. In the toolbox, line up the captured source and its editable result like two specimens on a workbench.

| Reference | Pagewise application |
| --- | --- |
| Linear | Align controls to a single baseline. Use an underline for the current view and a hairline to separate content. [Linear UI redesign](https://linear.app/now/how-we-redesigned-the-linear-ui) |
| Cursor | Keep source scope and model choice close to the draft. Show the current model in its picker and expose its capabilities when choosing it. [Cursor Agent controls](https://cursor.com/en-US/changelog/1-4) |
| Claude Code | Put slash actions within keyboard reach and give Escape a clear order of operations. Keep the stopped state and recovery actions visible in the transcript. [Claude Code interaction](https://code.claude.com/docs/en/interactive-mode) |
| 21st.dev | Use one composer surface with attachments above the input and a stable send/stop slot. [Prompt Input](https://21st.dev/%40ibelick/components/prompt-input/with-actions) |
| shadcn/ui | Give the input group one boundary. Keep visible focus and checkmark selection in the existing Pagewise controls. [Input Group](https://ui.shadcn.com/docs/components/base/input-group) |

Use Pagewise tokens from both `DESIGN.md` files. The light palette is `--surface` #F6F5F2, `--paper` #FCFBF9, `--elevated` #FFFFFF, `--ink` #141416, and `--accent-ink` #174696. Dark, white, and OLED inherit the corresponding tokens. Use `--font-sans` for UI and answers, `--font-serif` for quoted lecture text, and `--font-code` for source, page indices and timers. Use weights 400/500/600/700, a 4/8/12/16px spacing rhythm, and 8px controls, 12px content surfaces and 12–16px floating windows. Keep status and source links legible at 4.5:1. Reserve moving light for active work.

```text
44px  [Companion 3   Notes 1]       [+] [History ▾] [return on overlay]
      Question
      Pagewise answer → prose, equation, code → source links → actions
      2px rail │ Work in progress                         7s  Stop
      ┌───────────────────────────────────────────────────┐
      │ Readiness message and next action, when needed     │  above form
      ├───────────────────────────────────────────────────┤
      │ Selected materials, when present                   │
      │ Ask about this page…                               │
      │ [Reference: page 1 ▾] [Tutor · Intuition ▾]    [↑] │
      └───────────────────────────────────────────────────┘
```

The status sits directly above the composer card with an 8px gap. Line numbers below refer to the inspected checkout.

## 1. Margin header and conversation

**`MarginPanel.tsx:979–1113`, `study-desk.css:294–369`, `1969–2016`.** Consolidate the three panel header height rules into the existing workspace-scoped header selector. Set `display: flex`, `box-sizing: border-box`, `flex: 0 0 var(--reader-toolbar-height)`, `block-size` and `min-block-size: var(--reader-toolbar-height)`, `flex-wrap: nowrap`, `align-items: center`, `gap: 4px`, `padding-inline: 12px`, and an inset 1px bottom hairline on `--paper`. Use `border: 0; box-shadow: inset 0 -1px 0 var(--line)` to keep the full 44px available for coarse-pointer controls. `study-desk.css:2` supplies 44px to both this header and the reader toolbar (`reader.css:15`). The document heading is a separate row. Keep header and transcript scroll ownership separate so the panel header stays outside `.conversation`.

- Preserve the tab button semantics, order, count text and `SpringUnderline`. Set `.panel-tabs` to `flex: 1 1 auto; min-inline-size: 0; block-size: 100%; gap: 4px`. Set button text to `500 13px/1.2` and the active label to 600. Style direct count spans as plain 11.5px tabular text with `padding: 0; background: transparent`. Preserve the 2px underline at the bottom edge and give header controls an inset focus outline so the outline stays within the row.
- Give the inline thread strip `flex: none; min-block-size: 0; block-size: 100%; gap: 2px; padding: 0`. On fine pointers use 32px controls. On coarse pointers use 44px tall controls with 44px-wide icon hit areas. Use a `History` disclosure with its draft indicator and keep the existing focus return. For the searchable history surface use a named nonmodal dialog with ordinary buttons and a labelled search field. Change the popup from `role="menu"` to `role="dialog"` and set the trigger to `aria-haspopup="dialog"`. Move focus to search on open when search exists, otherwise to its first enabled button.
- At overlay widths (`≤959px`), use 8px gutters and an icon-only New button with its existing accessible name. At `≤480px`, use the existing named return control as a 44px icon button. Keep History visible. Include the optional memory tab in the width check. Move Delete into the existing History surface using the same handler and disabled rule, freeing a fixed slot at every width. Give tab labels a shrinkable text span with ellipsis, a localized full accessible name, and reserve space for counts and the active indicator. Verify the history surface stays in the panel and that the selected tab, return button and both actions fit with a three-digit count in either locale.

## 2. Composer dock and Verify-B

**`MarginPanel.tsx:880,1408–1769`, `study-desk.css:1325–1512,2159–2501`.** Delete **`MarginPanel.tsx:1598`** exactly. It emits the extra page string as a clipped node in the current stylesheet and is the sole adjacent `P.{scopePageNumber}` fallback. A visibility change would leave two strings in the trigger DOM.

```diff
- <span className="sr-only">P.{scopePageNumber}</span>
```

Use one `scopeLabel` derived from `effectiveScopePage ?? page` and the existing locale text. Set it as the visible span text and use it as the trigger's accessible name. Keep `+N` as a separate attachment count. Preserve switching to current/origin page, attachment upload, and the short page indices on actual citations. Verify on page 1 that the closed trigger contains `参考：第 1 页` or `Reference: page 1` once as visible text and contains no `P.1` node. Repeat with the effective page and current reader page differing.

- Make `.composer-shell` the bottom flex sibling of `.conversation`. Use `position: relative; flex: 0 0 auto; margin: 0 16px 12px`. Give `.conversation` matching 16px gutters and `scroll-padding-block-end: 16px`. At `≤767px`, use 12px gutters and `margin-block-end: max(8px, env(safe-area-inset-bottom))`. Resolve the older short-height form margin rule in favor of the shell margin for this variant.
- In the existing `.composer--v5` override use `display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; margin: 0; padding: 8px; border: 1px solid var(--line-strong); border-radius: var(--radius-card); background: var(--elevated); box-shadow: none`. Reset inherited grid placement to `auto` on its edit bar and textarea. Use `:has(> textarea:focus-visible)` for the outer 2px `--ring` outline, and retain individual focus outlines on the toolbar controls. Retire the generating border tint so the transcript rail carries the work state. Use a 52px textarea minimum and 144px maximum, `font: 400 15px/1.55 var(--font-sans)`, `padding: 4px 2px`, and vertical overflow. Use 16px text on mobile. Use existing two rows as the fallback and optionally `field-sizing: content` inside `@supports` for growth as the draft lengthens.
- Scope the toolbar rule to `.workspace .composer.composer--v5 > .composer-bottom-bar` to win over the legacy `.composer > div` layout. Give it `display: grid; justify-content: normal` and three columns `minmax(0, 1fr) minmax(0, 1fr) auto` and a 4px gap, with `position: relative`, `padding: 4px 0 0`, and one top hairline. Make both `.composer-capsule` controls 32px high with 8px radius, 6px inline padding, transparent base, `--wash` hover/open, and a single-line label span using `min-inline-size: 0`, ellipsis and its full accessible name. Keep icons and send/stop fixed, with a shared 32px square action using `--primary-fill` and `--accent-foreground`; use 44px heights for all three controls on touch. Remove the extra stop outline pseudo-element. Make the closed control fit 280px and retain the full scope string in the opened reference panel.
- Keep the form submit, IME 229/composition guards, Shift+Enter, image paste, slash commands, draft editing and stop callbacks. Make the form submit guard use `canSendQuestion` as the same gate as the submit button and keep the stop button as `type="button"`. Anchor the scope and vibe popovers to the toolbar with `inset-inline: 0`, `min-inline-size: 0`, `max-block-size: min(320px, 48dvh)` and internal scroll. Keep the existing desktop glass class and solid mobile surface. If a surface uses a ring-bearing shadow token, use that ring as its boundary. Anchor the slash list above the **form** by making it a positioned sibling of a form wrapper, so the status banner can sit higher in the dock without becoming the slash menu's anchor.

## 3. Readiness status

**`MarginPanel.tsx:887–969,1125–1138,1222–1236,1461–1519`.** The same material error can render twice inside the composer and an additional status repeats readiness beside the quick actions. Move the single readiness presentation to `.composer-shell` immediately before the form wrapper. Add a `tone: 'info' | 'warning' | 'error'` to the current derived return object while keeping its branch order, input dependencies and replay-credit exception. Use info for screenshot/attachment processing and model or balance lookup; warning for missing image, insufficient credits or model setup; error for material planning and credit fetch failure. Convert the missing-image banner's existing replace/remove button into a readiness action in that same branch. If a material-plan error takes precedence while a screenshot is missing, keep the screenshot recovery action available on the displayed banner. Delete the duplicate material-error row and quick-action status copy. Only show the tray for real attachments, citation notices, quote actions or excerpts.

Render `.composer-readiness[data-tone]` with a decorative 14px icon, `<p id={readinessId} role="status">{readiness.message}</p>`, and a separate wrapping action row. Use `useId()` for the status and keep `aria-describedby={readiness ? readinessId : undefined}` on the input and quick actions. Remove the old reference to `question-materials`, which exists only in the error sub-branch. Keep all current action callbacks, including model setup, note/switch route, reload and sign-in. Set `display: grid; grid-template-columns: 14px minmax(0, 1fr); gap: 4px 8px; padding: 8px 10px; border-inline-start: 2px solid var(--status-tone); border-radius: 8px; background: var(--surface)`. Set `--status-tone` to the applicable semantic token, message to `400 12px/1.5` in `--ink`, and action text to `500 12px/1.4`, with 28px desktop and 44px touch height. Text wraps and carries the meaning independently of the icon. Keep this status inline across ready, loading, blocked and failure transitions without autofocus or a new live region in the transcript.

## 4. Model picker and keyboard ownership

**`MarginPanel.tsx:795–828,1651–1744`, `ComposerModelPicker.tsx:21–56`, `composer-model-picker.css:1–96`.** Keep the shared Base UI Select and both the site and personal callers. Add a visible `模型` / `Model` label to the vibe model section using the existing localized model string. Within `.composer-vibe-model`, give `.composer-model-trigger` full available width, 36px minimum height, `padding: 6px 8px`, 8px radius, `1px solid var(--line)` on `--paper`, and a flexing ellipsis `.composer-model-value`. Keep the chevron and capability note legible. Use 44px trigger and option heights on coarse pointers. Keep provider/source and available price adjacent in the vibe footer as text separated by `·`, with a control only where it opens settings.

Remove the old `.question-price > strong` CSS selector for the low-credit dot because it classified every readiness failure as low credit. Keep the explicit `data-low="true"` path where a caller supplies a balance signal.

The list remains portal-positioned inside the margin dialog with its existing collision boundary. Set `inline-size: min(20rem, var(--available-width))`, `max-block-size: min(18rem, var(--available-height))`, `padding: 4px`, and 12px radius. Keep `--shadow-2` as the single ring and remove its duplicate border. Give options `min-block-size: 38px; padding: 6px 8px; grid-template-columns: minmax(0, 1fr) 16px`. Set `.composer-model-copy` to a two-line grid for name and description with 13px and 12px type, 2px gap, and `overflow-wrap: anywhere`. Retain the selected checkmark and differentiate the highlighted row from the selected row, including when both states apply. Use `--wash` and `--wash-strong` or an inset focus outline for these combinations. Remove translation/scale under reduced motion.

Treat this portal as inside the vibe interaction: the document `pointerdown` test must include the closest `.composer-model-positioner` belonging to this `panelHost`, because it is outside `vibePopoverRef` in DOM ancestry. Without it, choosing an option can dismiss the parent before the selection finishes. For Escape, give the inner Select first refusal. Handle parent Escape after child handling, honoring `defaultPrevented` and excluding events from the model positioner or an expanded model trigger. Store scope and vibe trigger refs for focus restoration on parent Escape. Stop propagation at the owning layer so Escape unwinds picker → vibe/scope → pending reply or overlay. Outside-pointer close leaves focus with the clicked target. Exercise both site and personal routes by mouse and keyboard inside the mobile dialog, including focus restoration after the picker closes.

## 5. Thinking rail

**`PagewiseThinking.tsx:9–81`, `MarginPanel.tsx:1347–1349`, `study-desk.css:486–598,664–671`.** Key the pending child by `active` so switching between pending discussions resets the displayed wait timer, which measures time since opening the indicator. Keep the existing Pagewise header, phase timing and stop handler. Move `role="status" aria-live="polite" aria-atomic="true"` to a persistent wrapper around the phase only. Keep the elapsed timer and button outside the live region, retaining their labels. Render the phase directly inside the live wrapper, with wrapping instead of ellipsis. Retain `.pw-thinking-activity` and the logo markup for the current visual tests. Existing CSS already disables logo animations inside this block.

Set `.pw-thinking` to `margin-block-start: 20px; padding: 6px 0 6px 12px; gap: 2px`. The header is a wrapping flex row with `gap: 4px 6px`. Reserve `3ch` minimum for the monospace timer, with tabular digits. Use 12px status text, 12px model metadata, and 8px radius for Stop with 28px desktop and 44px touch height. Keep the model metadata aligned under the name. Retain the single `pw-light-rail` animation declaration on the 2px `--lumen-cool-ink` rail. Under reduced motion show the full-height static rail. Keep `initial={false}` and use an opacity-only 120ms exit or zero duration when the already available reduced-motion value is true. No phase enter/exit queue is needed. When OCR opens over a pending discussion, the rail behind the dialog must become static so the visible tool owns the continuous indicator. The scoped dialog-open selector is specified in section 8.

## 6. Markdown, LaTeX and code

**`MarkdownAnswerView.tsx:3–5`, `MarkdownAnswer.tsx:5–10`, `markdown-answer.css:1–217`, `MarginPanel.tsx:1262–1281`.** Keep the lazy CSS entry, sanitized Markdown renderer and quote-selection boundary. Leave assistant prose on the panel paper. Use `font: 400 15px/1.7 var(--font-sans)` and `max-inline-size: 68ch` on `.assistant-message .markdown-answer`. Set headings to 18/16/15px at weight 600, margins `1.25em 0 .45em`, and body paragraphs to `margin: 0 0 .75em`. Replace the existing `strong` weight 650 with 700. Use 1.35em list indentation, muted markers and compact nested list margins. Set blockquotes in `--font-serif` with 12px left padding and the existing 2px neutral rule. The Suspense fallback gets a `.markdown-answer--raw` modifier with `white-space: pre-wrap` so source formatting survives the lazy load.

Replace the existing fenced-code, table and display-math blocks in place. Use these values on top of the existing local scroll styles.

```css
.markdown-answer pre {
  margin-block: 12px;
  max-inline-size: 100%;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--surface);
  color: var(--ink);
  font: 400 12.5px/1.6 var(--font-code);
  overflow-x: auto;
  overflow-wrap: normal;
  white-space: pre;
}
.markdown-answer pre > code { font-size: inherit; }
.assistant-message .markdown-answer .katex-display {
  margin-block: 12px;
  padding: 8px 10px;
  max-inline-size: 100%;
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--surface);
  overflow-x: auto;
  overflow-y: hidden;
  overflow-wrap: normal;
}
.markdown-answer .katex-display > .katex {
  display: block;
  inline-size: max-content;
  min-inline-size: 100%;
  text-align: center;
}
```

Keep inline KaTeX at `1.06em`, retain visually clipped MathML and leave inline code at `.87em` with 4px radius. Keep 13px table type with 6px × 8px cell padding, local horizontal overflow, a single external border and existing row rules. Preserve meaningful link underlines, the 420ms reveal ceiling and opacity-only math reveal. Keep code and math selectable and confirm that long blocks can be scrolled with a keyboard as well as touch. Where a supported browser leaves a scroll owner out of the tab order, make that scroll container focusable and give it a visible inset focus ring while preserving native table and equation semantics. Keep copy-answer on the current message action row. Any within-block controls would require a separate renderer change and are outside this polish pass.

## 7. Citation pills and quote attachments

**`MarginPanel.tsx:236–280,594–642,1267–1271`, `study-desk.css:931–1003,1584–1630,2116–2130`.** Keep `deduplicateDisplaySources`, `restoreAnswerCitation`, legacy origin semantics, the `>6` disclosure and `onLocate` callbacks. Add explicit `.citation-page` and `.citation-excerpt` classes inside `CitationLocation`. Use a full localized accessible name, with a page-only fallback using the existing `第 {page} 页` key when there is no snippet. Include full snippet text where available. Answer-origin references retain their disabled semantics when no answer index is available. Leave screenshot previews on their existing thumbnail path.

- Give each actual source control `min-inline-size: 0; max-inline-size: 100%; min-block-size: 28px; padding: 3px 7px; gap: 6px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); box-shadow: none`. Keep the `11.5px/1.2` mono page index at `flex: none` and color `--accent-ink` on actionable sources. Give the 12px excerpt `min-inline-size: 0; max-inline-size: 22ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap`. Use `--wash` on hover and a 2px inset `--ring` on focus. Disabled citations use muted text and static styling.
- Keep locate and remove as sibling buttons within one 8px outer attachment surface. The wrapper owns the hairline and the inner buttons are transparent. Give the remove button a 24px square desktop target and 44px on touch, and ensure a page-only removal name still includes the page. Limit the attachment list to `min(20dvh, 132px)` with its existing dedicated scroll area. Give answer source rows a 12px top gap and a 6px wrap gap. Keep `本轮引用` / `本轮起点` as plain 12px labels and separate source styling from `.ws-answer-actions`.
- Keep `.answer-sources button` as the landing anchor for the existing one-shot citation animation. Only animate to a visible, enabled source. When the source list is collapsed, the native disclosure remains the entry point. Keep the static landed frame for reduced motion and clean the class on effect teardown.

## 8. Academic Toolbox and formula OCR

**`AcademicMcpPanel.tsx:175–211,309`, `academic-mcp.css:1–96,364–423,434–665,1128–1286,1317–1332`.** Keep the current five tools in the scrolling nav and preserve lazy visited panels. Use `.pw-nav-primary` as the one visual rail with `gap: 2px; padding: 3px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface)`. Use 36px controls, 44px on coarse pointers, and an 8px selected `SpringPill` with `--elevated` and a single 1px boundary. Use `scroll-padding-inline: 4px` and an inset focus ring so the horizontal nav does not clip focus. Keep the active tab visible when the verifier bridge selects it. The dialog owns the outer border. Inside each tool, align explicit action rows and local result grids on a 12px gap. Keep the shared selectors for other tools stable by scoping OCR grid and typography to a new `.pw-tool-pane--formula-ocr` modifier. For explicit academic actions, replace blue hover borders, lift and layered shadows with `--wash` / `--line-strong` state styling. Primary buttons use `--primary-fill` and `--accent-hover` at hover. Keep native selects, checkboxes, focus and tool-specific preview scroll regions.

**`FormulaOcrTool.tsx:331–527`.** Use the flow `Source controls → source image / formula preview + source editor → actions → status`. Keep uploads, camera, paste and the optional hint in the first group. Give the hint a visible label and class and use `flex: 1 1 14rem; min-inline-size: 0` so it wraps below the buttons without shrinking the camera action. Use section labels `原图` / `Source image` and `公式预览` / `Formula preview` with a separately labelled TeX textarea. Give the empty source state a 1px dashed `--line-strong` border, 12px radius and one instruction. The current empty display is instructional, so keep its file input access on the upload label. Render the sample state as plain 12px text, with the existing save prerequisite shown once near the editor. Keep multiple formula buttons immediately above the preview, with `aria-pressed` and wrap for long names.

- Set `.pw-tool-pane--formula-ocr .pw-formula-grid` to `grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px`. Switch to one column at an available content width under 620px using `container-type: inline-size` on the OCR pane and `@container (width < 620px)` for its grid. Align both specimen areas on a 144px minimum height. Source imagery uses `object-fit: contain` and a 256px ceiling, with the captured colors intact. The formula preview uses 12px padding, 12px radius, one hairline, `--paper` and the existing transparent-output checkerboard. The inner `.katex-display` owns horizontal overflow. Remove competing horizontal scrollers from the OCR render box and `.pw-formula-render-box .markdown-answer` within this modifier. Keep the TeX editor at `font: 400 13px/1.55 var(--font-code)`, minimum 92px and resizable vertically.
- Promote the existing OCR uncertainty text to a full-width row beside the preview, using `--warning` for a 2px inline-start rule and `--ink` for wrapped text. Keep Copy LaTeX, Copy Image and Save to Page Notes in the visible action row. Keep export background, PNG, SVG, inline/block TeX, Word and Verify inside the existing `details` control. Give the summary the visible label `更多` / `More`, a 36px desktop and 44px touch target, and keep the secondary action panel in flow under the row. Preserve `formulaIsSample`, `saving`, credit refresh, PNG background, raw TeX, math renderer, clipboard error feedback, and the verifier and note callbacks.
- Move `aria-busy` from the pane root to the source/output work region and keep a persistent `<output className="pw-tool-status" role="status">` as its sibling. Keep status updates from the existing handlers. Show the shared 2px rail only during active OCR and use its static reduced-motion fallback. The pending discussion underneath an open tool dialog uses the static rail via `.workspace:has(dialog.study-tool-dialog[open]) .pw-thinking-rail::after`. Keep tool activity and camera cleanup tied to the existing `active` branch.

## Acceptance and handoff

| Check | Acceptance condition |
| --- | --- |
| Geometry | At 1440×900, the margin header and reader toolbar each compute to 44px and share a baseline. Repeat at the 280px panel floor and with the memory tab enabled. At 390×844, history, return, send/stop and the keyboard stay usable, with no panel-wide horizontal overflow. |
| Visual matrix | Review desktop light/dark, mobile light/dark, white and OLED surfaces, reduced motion and forced colors. Check focus rings, empty and populated layouts, scroll edges, long English model names and 200% zoom. |
| Composer | Confirm Verify-B in both languages, page rebase, one readiness message, one CTA per action, no dangling ID references, IME input, Shift+Enter, slash navigation, uploading/pasting, and the blocked or previously paid replay paths. |
| Reply | Verify Stop and retry against the active discussion while switching threads. Confirm one live phase announcement per transition, only one moving rail when OCR overlaps, and no clipping of a wide matrix, code line or table. |
| Provenance | Check a selected-text cite, screenshot, answer quote, legacy origin and a collapsed list of seven sources. Confirm locate, remove, preview, raw copy and quote selection. |
| Toolbox | Check desktop and stacked mobile layouts, manual edit, sample save gate, capture success, denied camera, multiple results, uncertainty, copy/export formats, verification and save receipt. |

The existing rendering assertion in `src/tests/v5-t2-reader.test.mjs:479` explicitly requires `>P.5<`. Deleting line 1598 conflicts with that test. Implementation needs a test-owner decision on the superseded assertion. Scope the replacement contract to the composer scope trigger. Assert one localized `参考：第 5 页` visible label and its accessible name, and assert no `P.5` descendant, while retaining the surrounding tab, vibe and quick-action assertions. Keep the visual guards and all unrelated assertions intact.

**Baseline verified.** `node --experimental-strip-types --test src/tests/v5-visual-guards.test.mjs` passed 6/6. The `MarginPanel renders` and `PagewiseThinking renders` cases in `v5-t2-reader.test.mjs` also passed on the baseline. Browser and post-implementation verification remain pending. At implementation, run `npm test` and `npm run lint` from `src`, then check the browser matrix above. Retain the five focus telemetry selectors, `--masthead-h` ownership, glass tokenization, paper filter whitelist, the eight permitted infinite names and `--lumen-*-ink` for lumen strokes.
