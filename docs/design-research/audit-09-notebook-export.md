# Audit 09 — Notebook, Editor, NoteSave & Export Polish Spec

> **Swarm Slice:** `audit-e-1`
> **Benchmark References:** Heptabase (editorial card craft, spatial note-to-graph discipline), Craft (quiet document typography, hairline rhythm), Linear (1px Swiss grid, restrained single-accent focus, keyboard-first ergonomics).
> **Scope:** `src/components/Notebook.tsx`, `src/components/NotebookEditor.tsx`, `src/components/notebook.css`, `src/components/notebook-library.css`, `src/components/note-save.css`, `src/components/ExportGuideDialog.tsx` (plus rendered-surface notes on `src/components/export-guide.css`).
> **Status:** Spec only — zero `src/` edits made. All 6 invariants in `src/tests/v5-visual-guards.test.mjs` respected.

---

## 1. DESIGN.md Hard Invariant Pre-Check

| Invariant | Status in Audited Files | Notes |
| --- | --- | --- |
| 1. `backdrop-filter` tokenized to `var(--glass-1|2|3-filter)` | PASS | None of the 4 audited CSS files declare raw `backdrop-filter`. |
| 2. Infinite animations restricted to 8-item whitelist | PASS | Only one-shot `note-saved` (`200ms`) and `nb-fade` (`160ms`) exist. |
| 3. `.reader-page` red line | PASS | Out of scope; no reader surface selectors in audited CSS. |
| 4. `--lumen-*-ink` on `stroke`/`border`/`outline` | PASS | `note-save.css:235` uses `border-left: 2px solid var(--lumen-cool-ink)`. |
| 5. Focus anti-AFK telemetry classes preserved | **MUST KEEP** | `nb-editor` (`NotebookEditor.tsx:419`) and `nl-split-editor` (`Notebook.tsx:1013`) must never be renamed or removed. |
| 6. `--masthead-h` defined only in `workspace-nav.css` | PASS | `notebook-library.css:10` only consumes `var(--masthead-h, 52px)` (note fallback mismatch with `DESIGN.md` `48px` — see §4.4). |

---

## 2. Top 6 Highest-Impact Polish Items

1. **P0 — `note-save.css` & `export-guide.css` border/shadow collision + AI-slop hover bounce**: `export-guide.css:229-265` stacks `border: 1px solid` + `--shadow-1` + `translateY(-1px)` hover bounce on `.eg-btn`, violating `DESIGN.md` §4 (single border ownership) and §5 (no tool-button hover bounce). Same double-border pattern on `.eg-toggle-item:has(input:checked)` (`export-guide.css:273`) combining `--shadow-1` and `0 0 0 1px var(--line)`.
2. **P0 — `Notebook.tsx` & `notebook-library.css` empty-state AI slop (`AmbientDustCanvas` + `PointerSpotlight`) + mobile dark-mode filter hack**: `Notebook.tsx:819-820` mounts floating dust particles and `PointerSpotlight` inside `.nl-document-empty`, directly forbidden by `DESIGN.md` §0.3 & §5. Remove both and keep the clean editorial vignette; replace `filter: brightness(0.82) contrast(1.06)` (`notebook-library.css:401`) with a subtle `opacity`/surface-border treatment.
3. **P0 — `notebook.css` toolbar height mismatch, unclipped absolute tooltip, and split-pane scroll/layout defects**:
   - `nb-modes` is `min-height: 40px` (`notebook.css:101`) while `DESIGN.md` §3 mandates `44px` alignment across reader/margin toolbars.
   - `.nb-hl-swatch .nb-hl-tag` (`notebook.css:359-364`) is an `overflow: hidden` victim inside `.nb-editor { overflow: hidden }` (`notebook.css:93`) and `.nb-format { overflow-x: auto }` on mobile (`notebook-library.css:571-579`), so semantic highlight hover labels clip invisibly at the pane edge.
   - `.nb-hl-dot` uses raw hex (`#d97706`, `#e11d48`, `#0284c7`, `#7c3aed`, `#059669`) and `mark.nb-hl-*` mixes raw hex with `var(--paper)` (`notebook.css:276-308`), degrading legibility on Dark/OLED if not boosted via semantic contrast ratios.
4. **P1 — `notebook-library.css` note-card scanning rhythm & hardcoded `border-radius` / fallback inconsistencies**:
   - `.nl-note` (`notebook-library.css:314-322`) combines `border-bottom: 1px solid var(--line)` with `border-radius: 6px`, creating notched horizontal hairlines where the radius meets the rule; remove `border-radius` on resting divider-separated rows or apply it only on `:hover`/`[aria-current="page"]` with hidden adjacent rule.
   - `.nl-full` fallback `--masthead-h` is `52px` (`notebook-library.css:10`) while `DESIGN.md` §3 locks `--masthead-h: 48px`; align fallback to `48px` so cold SSR/story loads don't jump `4px`.
   - `nl-note-heading` (`notebook-library.css:323-325`) mixes `--muted` `#NNN` with title, optional `精炼` pill, and unsaved dot in one tight row with zero `min-width: 0` on the flex container when inside narrow compact switcher (`max-height: 180px`).
5. **P1 — `ExportGuideDialog.tsx` raw `<pre>` code block preview + unguarded print iframe / i18n copy bugs**:
   - `ExportGuideDialog.tsx:373-381` renders a stark `slice(0, 2400)` raw Markdown `<pre>` with no truncation notice (just `…`), no keyboard-accessible region label, and no visual distinction between YAML frontmatter and body sections.
   - `ExportGuideDialog.tsx:333` & `346` hardcode un-localized ` · ` and parenthetical counts without `tabular-nums` alignment on the checkbox label row (`eg-toggle-item` lacks `flex-wrap`/`align-items: flex-start` for the two-line Frontmatter label at `ExportGuideDialog.tsx:351-358`, causing checkbox vertical-centering drift on 390px mobile).
   - `ExportGuideDialog.tsx:100` uses `useEffectEvent` + silent `Promise.allSettled` batching without showing partial load progress (`X / Y`) for cold exports.
6. **P1 — `NotebookEditor.tsx` split-pane divider ergonomics & keyboard/touch polish**:
   - `NotebookDivider` (`NotebookEditor.tsx:66-94`) sets `--nb-left` only on the inline DOM style without persisting split ratio, has no `onPointerCancel` safety, and lacks visual center grip feedback or `aria-valuetext` (e.g. `50% / 50%`).
   - `NotebookEditor.tsx:266-277` intercepts `Cmd/Ctrl+B` only, missing `Cmd/Ctrl+I`, `Cmd/Ctrl+K` (wiki-link/source link), and `Cmd/Ctrl+E` or `Cmd/Ctrl+\` for quick edit/split/preview toggling.
   - `NotebookEditor.tsx:446` `nb-wiki-select` lacks `font-family: var(--font-sans)` parity and truncates titles hard at `20` chars (`slice(0,20)`) with no ellipsis, while `nb-format` select (`标题`) relies on `appearance: none` (`notebook.css:6`) with **no custom chevron background-image**, making dropdowns in `notebook.css` look like plain static text!

---

## 3. File-by-File Line-Numbered Audit Findings

### 3.1 `src/components/notebook.css`

| Line(s) | Severity | Issue | Concrete Fix |
| --- | --- | --- | --- |
| `3` | P1 | `.nb button:active:not(:disabled) { transform: scale(.98); }` fires on every toolbar button, even flat text switches, causing micro-jitter during rapid formatting clicks. | Reserve `scale(.98)` for primary/pill actions; use crisp `background-color` + `color` feedback on inline toolbar icon buttons. |
| `4`, `42-52`, `134-138` | P1 | **Duplicate rule definitions & cascade debt**: `.nb-menu`, `.nb-outline-menu`, `.nb-dialog`, `.nb-flow`, and `.nb textarea` are each declared twice across lines 4–140 and 156–164, making overrides fragile. | Consolidate each selector into a single canonical block. |
| `6` | P0 | `.nb select { appearance: none; -webkit-appearance: none; -moz-appearance: none; padding: 4px 28px 4px 9px; }` strips native dropdown arrows **without supplying a custom chevron SVG**, leaving `28px` of dead blank space on the right side of every `<select>` (font, spacing, layout, heading, wiki-select). | Add a theme-aware subtle chevron icon via `background-image: linear-gradient(...)` / data-URI or wrap `<select>` with a trailing `<ChevronDown size={13} aria-hidden="true" />` matching `nb-outline-trigger`. |
| `10`, `11-12` | P1 | `.nb-status` shows `已同步` using `var(--success)` on `svg`, then `note-saved` keyframe immediately transitions it to `var(--accent-ink)` (`@keyframes note-saved`), causing an unintended green-to-blue color flash after every autosave. | Keep settled saved icon color consistent (`var(--lumen-aurora-ink)` or `var(--muted)`), animate opacity/scale subtly in `160ms var(--ease-out)` without color hopping. |
| `14`, `140` | P2 | `.nb-flow .markdown-answer h2 { padding-top: .6em; border-top: 1px solid var(--line); }` adds a divider line above every H2, creating visual clutter inside short Craft/Heptabase-style notes. | Replace top border with generous `margin-top: 1.4em` or reserve the hairline exclusively for `h2` preceded by a section break (`hr`). |
| `93` | P1 | `.nb-editor { overflow: hidden }` clips `.nb-typography` and `.nb-hl-swatch .nb-hl-tag` when the note body is short or scrolled. | Use `overflow: visible` on `.nb-editor` header bar (or portaled tooltip / Radix Popover for `.nb-typography` and `.nb-hl-tag`). |
| `101` | P0 | `.nb-modes { min-height: 40px; }` sits 4px shorter than the `44px` horizontal baseline mandated by `DESIGN.md` §3 for workspace reader/margin toolbars. | Bump `.nb-modes` to `min-height: 44px; padding: 4px 0;` so editor tabs sit level with the reader toolbar. |
| `108` | P2 | `.nb-modes button[aria-pressed="true"] { font-weight: 600; }` shifts button width horizontally between inactive (`400`/`500`) and active (`600`) states, visibly nudging sibling tabs on click. | Keep consistent `font-weight: 500` on all mode tabs, distinguish active state via `--elevated` pill / `--wash-strong` surface + `--ink` color (matches `nl-view-switch` rhythm). |
| `204-208` | P1 | `@media (max-width: 767px) .nb-editor .nb-split-body` forces a `2`-row equal split even though `.nb-mode-split` is hidden at `<= 767px` (`notebook.css:201`). If a user enters split on desktop and resizes to 390px, both stacked panes become cramped half-height boxes with no divider. | Also force `editorMode` effective view to single-pane edit/preview via media query or matchMedia fallback when viewport `<= 767px`, and ensure `min-height: 0` cleanly scrolls. |
| `276-280` | P1 | `.nb-hl-dot` uses hardcoded light-mode Tailwind hexes (`#d97706`, `#e11d48`, `#0284c7`, `#7c3aed`, `#059669`) that vibrate harshly on OLED `#000` / Dark `#131316`. | Define theme-aware `--hl-amber`, `--hl-coral`, `--hl-sky`, `--hl-lavender`, `--hl-sage` tokens (slightly desaturated/luminous in dark mode) and adjust `color-mix` percentages for Dark/OLED contrast. |
| `359-364` | P0 | `.nb-hl-swatch .nb-hl-tag` is `position: absolute; top: 100%;` inside `.nb-format` (which scrolls horizontally on mobile and sits inside `overflow: hidden`). Hovering a dot shows a clipped or off-screen pill. | Use a native `title` or Radix Tooltip portaled to `document.body`; on mobile show accessible label via `aria-label` without clipped hover popups. |
| `385-391` | P2 | `.nb-wiki-preview` uses `box-shadow: 0 12px 32px ...` hardcoded instead of `var(--shadow-2)` / `var(--shadow-3)` token. | Replace raw shadow with `var(--shadow-2)` and keep `1px solid var(--line-strong)` (no double border). |
| `420-427` | P1 | `.nb-divider` is a bare `12px` column with a `1px` gradient line — no subtle center drag handle Affordance (Craft/Linear/Heptabase style) until hovered. | Render a subtle `2px × 28px` rounded-full pill handle (`background: var(--line-strong)`) centered on `.nb-divider`, transitioning to `var(--accent-ink)` on hover/focus-visible/drag. |

### 3.2 `src/components/notebook-library.css`

| Line(s) | Severity | Issue | Concrete Fix |
| --- | --- | --- | --- |
| `10` | P1 | `.nl-full { height: calc(100dvh - var(--masthead-h, 52px)); }` uses fallback `52px`, contradicting `DESIGN.md` §3 `--masthead-h: 48px`. | Change fallback to `48px`. |
| `57-59` | P1 | `.nl-header .nl-create:hover:not(:disabled)` uses `background: var(--accent-hover)` on a `--primary-fill` (`#161618` / `#FAFAFA`) button — jarring sudden jump from near-black/white to blue on hover. | Hover should shift lightness subtly (`color-mix(in srgb, var(--primary-fill) 88%, var(--paper))`), matching `export-guide.css:256` without jumping hues. |
| `143-170` | P2 | `.nl-tag-chip` uses `border-radius: 4px` (micro) while `.nl-tag-input` uses `border: 1px dashed` + `border-radius: 4px`. Looks slightly utilitarian next to `DESIGN.md` editorial Swiss style. | Keep `4px` micro radius or quiet `·` metadata rhythm, align `min-height: 26px` across chip & input, and use `border-color: var(--line-strong)` solid subtle ring on hover instead of stark dashed box. |
| `221-225` | P2 | `.notebook-library .nb-format .nb-wiki-select` has `max-width: 112px` with no custom chevron (same issue as `notebook.css:6`), truncating `#001 标题…` aggressively. | Widen `max-width` to `148px` on desktop, add trailing chevron, and keep compact icon-only fallback below `767px`. |
| `297-311` | P1 | `.nl-filters select` repeats `appearance: none` without a `background-image` chevron declaration (`background-position: right 10px center; background-size: 11px;` are declared on lines 309–310 with **no `background-image`** — dead CSS!). | Restore the `background-image` chevron token or verify inherited global rule applies on `.nl-filters select` in all 4 themes. |
| `314-322` | P1 | `.nl-note` sets `border-bottom: 1px solid var(--line)` AND `border-radius: 6px`. On active/hover rows, the rounded background overlaps the hairline creating notched corners; on resting rows, the divider curves awkwardly at ends. | Set `border-radius: 6px` with `border-bottom-color: transparent` on `:hover` / `[aria-current="page"]` (and `:has(+ .nl-note:hover)` or `inset` bottom rule via `::after` with `left: 10px; right: 10px;`). |
| `324-326` | P2 | `.nl-note-excerpt` + `.nl-note small` share tight `margin: 3px 0` with `line-height: 1.6`. Adding subtle `gap` rhythm (`padding: 12px 10px`, `margin-top: 6px` on metadata line) improves vertical scanning cadence across 20+ notes. | Tune `.nl-note` to `padding: 12px 10px;` and `.nl-note small { margin-top: 4px; }`. |
| `398-403` | P1 | `.nl-empty-art img` in Dark/OLED applies `filter: brightness(0.82) contrast(1.06);` directly to raster art. | Prefer subtle surface backdrop / `opacity: 0.9` with `border: 1px solid var(--line)` so editorial line-art stays sharp without contrast clipping. |
| `448-451` | P2 | `.nl-dialog` uses `padding: 24px` while `.nl-dialog-actions` uses `margin-top: 24px` and `.nsd-actions` uses `padding: 16px 24px` with a hairline top border. Inconsistent dialog footer rhythm across `sourceDialog` / `connectDialog` / `synthDialog` vs `NoteSaveDialog` and `ExportGuideDialog`. | Standardize all notebook dialogs with a bottom `border-top: 1px solid var(--line)` action bar rhythm matching `NoteSaveDialog`. |
| `518-524` | P1 | On mobile `390px`, `.nl-full .nl-header-nav .nl-synth-trigger` uses `flex: 1 1 calc(50% - 4px)` with `border: 1px solid var(--line)` and `background: var(--surface)`, while on desktop it's borderless text. At 390px with EN copy `"Synthesize note"` + `"Export guide"`, 2 side-by-side buttons can squeeze tightly. | Verify `white-space: nowrap` + `text-overflow: ellipsis` or allow `flex-wrap` with `min-height: 44px` on `pointer: coarse` (currently `36px` at line 521, overridden only on `pointer: coarse` at line 623). |

### 3.3 `src/components/note-save.css`

| Line(s) | Severity | Issue | Concrete Fix |
| --- | --- | --- | --- |
| `10` | P2 | `.nsd` hardcodes `box-shadow: 0 20px 48px -12px ...` instead of `var(--shadow-3)`. | Use `var(--shadow-3)` for single elevation source of truth. |
| `31` | P1 | `.nsd-header h2` uses `font: 600 17px/1.3 var(--font-display); letter-spacing: .01em;` — positive letter spacing on a heading contradicts `DESIGN.md` §3 negative optical tracking (`-0.02em`). | Change to `letter-spacing: -0.015em; font-family: var(--font-sans);` for parity with `eg-header h2` and `nl-dialog h2`. |
| `149-151` | P1 | `.nsd-list button[aria-pressed="true"]` mixes `color-mix(in srgb, var(--ink) 9%, var(--paper))` with `box-shadow: inset 2px 0 0 var(--accent-ink)`. In Dark/OLED modes, `9%` white on `#131316` is subtle; also differs from `.nl-note[aria-current="page"]` which uses `var(--wash-strong)`. | Use `background: var(--wash-strong); box-shadow: inset 2px 0 0 var(--accent-ink);` for identical active-selection affordance across NoteSave and Notebook list. |
| `197-201` | P1 | `.nsd-actions .nsd-primary:hover:not(:disabled)` switches `--primary-fill` to `var(--accent-hover)` (same hue-jump flaw as `.nl-create`). | Shift lightness subtly with `color-mix(in srgb, var(--primary-fill) 88%, var(--paper))`. |
| `217` | P2 | On mobile `<= 560px`, `.nsd` becomes a bottom sheet (`border-radius: 16px 16px 0 0`) — awesome! Missing a subtle `36px × 4px` drag-handle visual cue at the top edge and `border-bottom: 0` so bottom safe-area fits flush against the viewport edge. | Add `border-bottom: 0;` on `.nsd` at `<= 560px` and optional CSS `::before` grabber indicator inside `.nsd-header` (or top padding tweak). |
| `235` | P2 | `.nsd-refine` uses `border: 1px solid var(--line); border-left: 2px solid var(--lumen-cool-ink);` — cleanly passes Guard 4 (`--lumen-cool-ink`). Check contrast in `white` theme where `--lumen-cool-ink` sits on `--surface`. | Keep `--lumen-cool-ink`; consider `padding: 14px 16px` for slightly calmer breathing room around `.nsd-title-field`. |
| `359` | P1 | `.nsd-title-field input:focus` sets `box-shadow: 0 0 0 3px var(--accent-soft); outline: none;` — relies solely on soft tinted ring which fails visibility in high-contrast / forced-colors mode. | Add `outline: 2px solid transparent;` (for Windows High Contrast) and tighten ring to `var(--accent)` border + `2px` soft halo. |
| `392` | P2 | `.nsd-tag-chip button` is `16px × 16px` — too small for reliable touch tap targets (`44px` rule not applied to `.nsd-tag-chip button` in `note-save.css:229-232`). | Enlarge hit area to `20px × 20px` desktop / `28px` touch with transparent padding pseudo-element if needed. |
| `424` | P1 | `.nsd-dup-warn` uses `background: color-mix(in srgb, var(--warning) 10%, var(--paper))` with `var(--ink-secondary)` text; verify `--warning` token exists across all 4 themes and keeps WCAG AA `>= 4.5:1` in Light/White. | Ensure warning icon uses `--lumen-warm-ink` and background stays subtle (`8%` tint). |

### 3.4 `src/components/Notebook.tsx`

| Line(s) | Severity | Issue | Concrete Fix |
| --- | --- | --- | --- |
| `819-820` | **P0** | `<AmbientDustCanvas seed={216} count={34} paused={!visible || !full} />` and `<PointerSpotlight />` inside `.nl-document-empty` violate `DESIGN.md` §0.3 & §5 ("剔除……列表项满屏 `PointerSpotlight`、彩色漂浮波点粒子背景"). | Remove both components from the Notebook empty state; rely on the crisp editorial vignette + hairline framing. |
| `850` | P1 | `<button type="button" className="nl-wiki-back">` renders `{previousWikiNote.title}` directly with no fallback if the previous note is untitled (`""`), showing a bare `#003 ` button! | Render `{previousWikiNote.title || t('未命名笔记')}` (matching lines 791 and 1074). |
| `870-895` | P2 | Tag input adds a tag on `onBlur` (`if (tagDraft.trim()) addTag(tagDraft)`), so clicking the delete button or switching notes accidentally commits a half-typed tag; also no `Enter` duplicate feedback toast when a tag already exists. | Only commit on `Enter` / `,` (or ignore empty/cancel on `Escape`); keep `Escape` clearing `tagDraft`. |
| `924` | P2 | `aria-label={t("移除关联：{0}", {0: label})}` good; however `nl-sources-heading` buttons sit inside `hidden={!sourcesOpen}` cleanly. Consider showing a `tabular-nums` source count subtly without the awkward ` · ` leading into a chevron rotated by CSS transform. | Swap CSS-rotated `<ChevronLeft>` (`notebook-library.css:371-372`) for a crisp `ChevronDown` rotating `-90deg` when collapsed so icon intent matches code. |
| `955-975` | P1 | In `nl-header-nav`, `aria-label` on `.nl-view-switch` says `'Notebook layout with Notes + Graph'` even when the `nl-split-btn` is hidden on `<= 640px`. | Match `aria-label` to `t('笔记本视图')` cleanly across breakpoints. |
| `1053`, `1066`, `1091`, `1129` | P1 | **Dialog backdrop-click dismissal missing**: All 4 `<dialog className="nl-dialog">` elements (`sourceDialog`, `connectDialog`, `synthDialog`, `deleteDialog`) lack `onClick={e => { if (e.target === e.currentTarget) dialog.close(); }}`, unlike `ExportGuideDialog.tsx:62`. Clicking outside the modal on desktop does nothing. | Add guarded backdrop click handler (ignoring `deleting`/`connectBusy`/`synthBusy`). |
| `1114-1122` | P1 | `synthDialog` has 3 buttons in `.nl-synth-actions`: `取消`, `零成本结构化整理`, `AI 精炼笔记`. Both action buttons render the exact same `<FileText>` icon, weakening visual distinction between zero-cost deterministic synthesis and credit-consuming AI synthesis. | Use distinct icons (e.g., `ListTree` or `AlignLeft` for deterministic outline, `Sparkles` for AI refinement) and keep button hierarchy crystal clear (secondary outline vs `--primary-fill`). |
| `1130` | P2 | Delete confirmation copy interpolates `removing.title` without untitled fallback (`「」` when title is empty). | Use `removing.title || t('未命名笔记')`. |

### 3.5 `src/components/NotebookEditor.tsx`

| Line(s) | Severity | Issue | Concrete Fix |
| --- | --- | --- | --- |
| `66-94` | P1 | `NotebookDivider` never calls `setPointerCapture` check on `onPointerCancel` / `onLostPointerCapture`, does not persist `--nb-left` width across note switches/reloads, and omits `aria-valuetext`. | Add `aria-valuetext={`${Math.round(pct)}% / ${100 - Math.round(pct)}%`}`, persist ratio under `pagewise:nb-split-ratio:v1`, and add a clean visual drag grip inside `.nb-divider`. |
| `266-277` | P1 | Editor keyboard shortcuts only bind `Cmd/Ctrl+B` (bold). Power users expecting Craft/Linear/Heptabase ergonomics expect `Cmd/Ctrl+I` (italic), `Cmd/Ctrl+K` (insert `[[#]]` link), and `Cmd/Ctrl+Shift+P` or `Cmd/Ctrl+\` to toggle Edit/Split/Preview. | Add `Cmd/Ctrl+I`, `Cmd/Ctrl+K` (opening wiki autocomplete cleanly), and `Cmd/Ctrl+\` mode toggle inside `editorKey`. |
| `418` | P2 | `{(saving ?? status === '保存中…') && <span className="nb-save-rail" aria-hidden="true"/>}` renders a static `2px` `--lumen-moon-ink` bar with zero subtle motion/pulse — easily missed during save. (Wait: **Guard 2 forbids adding a new infinite animation** — reuse existing whitelisted `pw-light-rail`!) | Apply the whitelisted `animation: pw-light-rail 1.4s var(--ease-out) infinite;` (gated to `prefers-reduced-motion: no-preference`) or smooth opacity fade. |
| `446` | P1 | `nb-wiki-select` truncates titles via `.slice(0,20)` without appending `…`, and renders raw numbers without `tabular-nums` spacing. | Use `title.length > 20 ? title.slice(0, 20) + '…' : title` and add trailing select chevron. |
| `449` | P1 | In `editorMode === 'preview'`, `.nb-layout` contains `<label>{t("版式 ")}<select>…</select></label>` with a trailing space in the i18n key `"版式 "`. Fragile for translators. | Use `t("版式")` without trailing space and let CSS `gap: 6px` handle spacing. |
| `474` | P2 | `<footer className="nb-status">` shows `body.length.toLocaleString()` (`字符`). Adding a quiet word/minute hint or keeping `tabular-nums` with a `·` separator gives cleaner Craft-like rhythm (`已同步` left, `1,240 字符` right). When `status` is an error string (e.g. `保存失败`), `nb-status` renders it in `--muted` instead of `--error`! | Add `is-error` class when `status` is `'保存失败'` / conflict error so error text gets `color: var(--error)` + accessible `role="alert"`. |

### 3.6 `src/components/ExportGuideDialog.tsx` (+ `src/components/export-guide.css`)

| Line(s) | Severity | Issue | Concrete Fix |
| --- | --- | --- | --- |
| `311-363` | P1 | In `.eg-toggle-grid`, the two-line Frontmatter label (`Include course, date, and tag information` + `<small>`) uses `display: flex; align-items: center;` (`export-guide.css:93-95`), vertically misaligning the checkbox relative to line 1 on 390px mobile and desktop wrapping. Also `<small>` has no `display: block; color: var(--muted); font-size: 11.5px; margin-top: 2px;` styling — it currently renders inline smashed right next to the primary label! | Set `.eg-toggle-item { align-items: flex-start; }` (with `margin-top: 2px` on checkbox) and explicitly style `.eg-toggle-item small { display: block; color: var(--muted); font-size: 11.5px; line-height: 1.4; margin-top: 2px; }`. |
| `333`, `346` | P2 | `({availableCounts.weaknessCount})` renders inline after the label with no gap consistency. | Add `className="eg-toggle-count"` with `margin-inline-start: 4px; color: var(--muted); font-variant-numeric: tabular-nums;`. |
| `365` | P1 | `{exportLoading && <p role="status">{t('正在同步资料…')}</p>}` renders an unstyled paragraph with no loading skeleton or spinner (`pw-spin` is in the 8-item whitelist!). | Style `.eg-loading` with a subtle `14px` `pw-spin` indicator and quiet muted surface matching `.eg-preview-box`. |
| `366-369` | P1 | `{loadFailed && <div role="alert">...</div>}` renders unstyled block text + button with no spacing or error tint. | Style `.eg-error-box` with `display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--error) 32%, transparent); border-radius: 8px; background: color-mix(in srgb, var(--error) 8%, var(--paper));`. |
| `373-381` | **P0** | Markdown preview slices at `2400` chars appending only raw `\n…` with no indication of total length or that export/copy includes the full document. Also `.eg-preview-code` lacks `tabIndex={0}` / `role="region"` / `aria-label` for keyboard scrolling. | Add `tabIndex={0} role="region" aria-label={t('Markdown 预览')}` and show a footer hint when truncated (`已预览前 2,400 字，复制/下载包含全部 X 字`). |
| `export-guide.css:229-265` | **P0** | `.eg-btn` mixes `border: 1px solid var(--line-strong)` + `box-shadow: inset 0 1px 0 var(--edge-highlight), var(--shadow-1)` and adds `transform: translateY(-1px)` hover bounce. Violates `DESIGN.md` §4 (single border ownership) and §5 (no hover bounce on controls). | Remove `--shadow-1` ring conflict and `translateY(-1px)` hover lift on `.eg-btn` / `.eg-btn.is-primary`; use clean `border-color` + subtle `--wash` / brightness shift. |
| `export-guide.css:273` | **P0** | `.eg-toggle-item:has(input:checked)` stacks `box-shadow: var(--shadow-1), 0 0 0 1px var(--line);` inside the `.eg-toggle-grid` container (`background: var(--wash)`), double-layering pseudo-borders. | Use crisp `background: var(--elevated); border: 1px solid var(--line);` (with `border: 1px solid transparent` on unchecked items to prevent layout shift) and zero shadow. |
| `395-408` | P1 | On mobile `390px`, 4 buttons (`取消`, `复制 Markdown`, `打印 / 导出 PDF`, `下载 .md`) wrap unevenly across 2–3 rows inside `.eg-actions` (`flex-wrap: wrap; justify-content: flex-end`). | On `<= 540px`, convert `.eg-actions` to a clean 2-column grid with `.is-primary` (`下载 .md`) spanning full width at the bottom for clear thumb ergonomics. |

---

## 4. Cross-Cutting Craft Matrix

### 4.1 Four Themes (`Light` / `Dark` / `White` / `OLED`)
- **Highlight dots & rendered `mark.nb-hl-*` (`notebook.css:276-308`)**: Move hardcoded Tailwind hexes into CSS custom properties tuned per theme so Dark `#131316` and OLED `#000000` maintain `>= 4.5:1` contrast on highlighted text without neon glare.
- **Selected-item contrast (`note-save.css:150`)**: Replace `color-mix(in srgb, var(--ink) 9%, var(--paper))` with `var(--wash-strong)` so selected target notes match `.nl-note[aria-current="page"]` across all 4 themes.
- **Empty-state vignette (`notebook-library.css:401`)**: Replace `filter: brightness(0.82) contrast(1.06)` on dark themes with clean surface opacity/bordering.
- **Button primary hover (`notebook-library.css:58`, `note-save.css:198`)**: Eliminate black/white-to-blue hue jumps; harmonize with `color-mix(in srgb, var(--primary-fill) 88%, var(--paper))`.

### 4.2 Desktop `1440px` vs Mobile `390px`
- **Desktop `1440px`**: Align `.nb-modes` to `44px`, add subtle center grip on `.nb-divider` + persist split width, remove hover bounce on `.eg-btn`, widen `.nb-wiki-select` to `148px`.
- **Mobile `390px`**: Fix 2-row forced split on resize (`notebook.css:204`), convert `.eg-actions` to 2-col + full-width primary grid, fix `.eg-toggle-item` Frontmatter `<small>` stacking and checkbox top-alignment, enforce `44px` tap targets on `.nl-synth-trigger` and `.nsd-tag-chip button` close icon hit areas, and add backdrop-click dismissal to all 4 `.nl-dialog` modals.

### 4.3 ZH & EN Copy Hygiene
- Remove trailing whitespace from i18n key `t("版式 ")` (`NotebookEditor.tsx:449`).
- Provide untitled fallback `t('未命名笔记')` in `nl-wiki-back` (`Notebook.tsx:850`) and `deleteDialog` (`Notebook.tsx:1130`).
- Append `…` when truncating wiki titles in `nb-wiki-select` (`NotebookEditor.tsx:446`).
- Differentiate `synthDialog` deterministic vs AI icons (`Notebook.tsx:1114-1122`).
- Add truncation summary in `ExportGuideDialog.tsx:379` when Markdown exceeds `2,400` chars.

### 4.4 Keyboard Ergonomics & Focus
- Add `Cmd/Ctrl+I`, `Cmd/Ctrl+K`, and `Cmd/Ctrl+\` in `NotebookEditor.tsx:266-277`.
- Add `aria-valuetext` and `onPointerCancel` safety to `NotebookDivider` (`NotebookEditor.tsx:66-94`).
- Make `.eg-preview-code` keyboard-scrollable (`tabIndex={0}`, `role="region"`, `aria-label`).
- Keep `outline: 2px solid transparent` on `.nsd-title-field input:focus` for forced-colors mode.
- Standardize `--masthead-h` fallback from `52px` → `48px` (`notebook-library.css:10`).

### 4.5 Micro-Motion & Reduced Motion
- Remove forbidden `AmbientDustCanvas` + `PointerSpotlight` from Notebook empty state (`Notebook.tsx:819-820`).
- Remove hover `translateY(-1px)` bounce from `.eg-btn` (`export-guide.css:243,259`).
- Reuse whitelisted `pw-light-rail` on `.nb-save-rail` (`NotebookEditor.tsx:418`) and `pw-spin` on Export loading (`ExportGuideDialog.tsx:365`).
- Fix `note-saved` green-to-blue color flash (`notebook.css:11-12`).
- Keep `font-weight: 500` stable across `.nb-modes button` states (`notebook.css:108`) to stop horizontal jitter on mode switch.

---

## 5. Verification Plan (Post-Implementation)

1. Run `node --test src/tests/v5-visual-guards.test.mjs` — confirm all 6 invariants pass (especially `nb-editor` / `nl-split-editor` class names, `pw-light-rail` / `pw-spin` whitelist, and zero `--lumen-*` non-ink borders).
2. Inspect desktop `1440×900` (Light + Dark) and mobile `390×844` (ZH + EN):
   - Notebook document mode, empty state, split editor mode (resize across `767px` breakpoint), and split Graph+Notes mode.
   - NoteSave dialog (desktop center modal & `<= 560px` bottom sheet), including refinement card & duplicate warning.
   - ExportGuideDialog (loading, error, truncated preview > 2,400 chars, two-line Frontmatter label wrap, 390px footer grid).
3. Verify keyboard navigation: `Cmd/Ctrl+B/I/K/\`, `ArrowLeft`/`ArrowRight`/`Home` on `NotebookDivider`, `Tab` into `.eg-preview-code`, `Escape` / backdrop-click on all 4 `.nl-dialog` modals.
