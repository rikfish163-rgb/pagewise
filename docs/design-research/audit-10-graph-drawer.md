# Audit 10 — Knowledge Graph, ProjectMemory & ContextDrawer

**Auditor:** `audit-e-2` (Ruthless Product & Visual Craft Auditor)  
**Workspace:** `/home/dianrobot/yebian/reader/.sites-checkout`  
**Files Audited:**
- `src/components/NoteGraphView.tsx` (2221 lines)
- `src/components/note-graph.css` (1472 lines)
- `src/components/note-graph-clusters.css` (531 lines, imported by `NoteGraphView.tsx:78`)
- `src/components/project-memory.css` (1816 lines)
- `src/components/context-drawer.css` (192 lines)
- `src/components/ContextDrawer.tsx` (274 lines, companion for slide choreography)
- `src/components/Workspace.tsx` (lines 66, 696–706, 4133–4246 — `ContextDrawer` mount & `review-list-drawer`)
- `src/components/workspace-nav.css` (lines 415–485 — `review-list-drawer` styling)
- `src/lib/messages-en.ts` (lines 1583, 1858 — EN pluralization dictionary)

**Hard Invariants Baseline (`src/tests/v5-visual-guards.test.mjs`):**
1. Glass `backdrop-filter`: PASS — `note-graph.css:74-75` uses `var(--glass-2-filter)`; `ContextDrawer.tsx:194` uses `.pw-glass-3`.
2. Infinite animations (8-item whitelist): PASS — `note-graph.css:404` uses `ng-beacon`; `project-memory.css:248` uses `pw-light-rail`.
3. Reader paper red line: PASS — no `.reader-page` selectors touched.
4. Stroke/border/outline `--lumen-*-ink`: PASS — all border/stroke rules in audited files use `-ink` variants.
5. Focus telemetry class names: N/A for assigned files.
6. `--masthead-h` centralization: PASS — no assignments outside `workspace-nav.css`.

---

## Executive Summary

The Knowledge Graph, ProjectMemory, and ContextDrawer are structurally mature and already pass all 6 `v5-visual-guards` invariants. However, ruthless craft inspection uncovers **1 live EN grammar bug**, **1 double-shadow compositing bug on graph nodes**, **1 competing dual-sticky-CTA bug in `review-list-drawer`**, **non-integer font weight & pill-soup drift from `DESIGN.md`**, and **exit-choreography / 390px mobile touch-target gaps**.

---

## P0 — Fix Immediately (Bugs & DESIGN.md Constitution Violations)

### 1. EN Pluralization Bug: `"2 notes · 1 links"` / `"1 notes · 1 links"`
- **Where:** `src/components/NoteGraphView.tsx:1964`
  ```tsx
  <span>{t('{0} 笔记 · {1} 关联', { 0: graph.nodes.length, 1: graph.edges.length })}</span>
  ```
- **Dictionary:** `src/lib/messages-en.ts:1858`
  ```ts
  "{0} 笔记 · {1} 关联": "{0} notes · {1} links",
  ```
  (Same pattern exists at `src/lib/messages-en.ts:1583`: `"{0} 条笔记 · {1} 条关联": "{0} notes · {1} links"`.)
- **Root Cause:** `NoteGraphView.tsx` already implements plural-aware `formatLinkCount()` (lines 250–253) and correctly pluralizes the SVG `aria-label` (line 1425: `` `${graph.nodes.length} ${graph.nodes.length === 1 ? 'note' : 'notes'} and ${formatLinkCount(graph.edges.length, locale, t)}` ``), but the bottom-bar legend button at line 1964 bypasses it.
- **Polish Spec:**
  ```tsx
  <span>
    {locale === 'en'
      ? `${graph.nodes.length} ${graph.nodes.length === 1 ? 'note' : 'notes'} · ${formatLinkCount(graph.edges.length, locale, t)}`
      : t('{0} 笔记 · {1} 关联', { 0: graph.nodes.length, 1: graph.edges.length })}
  </span>
  ```

### 2. Double Drop Shadow on Every Graph Node (Light/Dark/OLED Mud + GPU Cost)
- **Where:**
  - `src/components/note-graph.css:380`: `.ng-node-card { filter: drop-shadow(0 1px 2px rgb(var(--shadow-rgb) / .08)); }`
  - `src/components/NoteGraphView.tsx:1435-1438` & `1626`: `<filter id="ng-node-shadow">` with hardcoded warm black `floodColor="rgb(24, 20, 16)"` attached via `filter="url(#ng-node-shadow)"` on the exact same `<rect className="ng-node-card">`.
- **Impact:** Stacks two separate drop-shadow rasterization passes on every node during pan/zoom; hardcoded warm flood color fights cool Dark/OLED surfaces (`#0D0D0F` / `#000`).
- **Polish Spec:** Remove the SVG `filter="url(#ng-node-shadow)"` attribute (and the unused `<filter>` block) and drive a single theme-aware shadow via CSS `.ng-node-card` (`--shadow-rgb`), dropping it to `filter: none` on `.ng-node.is-dimmed` and under `:root[data-background="black"]`.

### 3. Non-Integer Font Weight & Pill Soup (`DESIGN.md` §3 & §4)
- **Non-integer weight:** `src/components/note-graph-clusters.css:496` — `.ng-cluster-practice-btn` sets `font: 550 12px/1 var(--font-sans);`. Change to `600` (integer weights only: `400 / 500 / 600 / 700`). Matches `.ng-preview-actions button.is-cluster-practice` (`note-graph-clusters.css:473`).
- **Pill soup:** `src/components/note-graph-clusters.css:221, 231, 347` — `.ng-kind-badge`, `.ng-mastery-badge`, `.ng-review-badge`, `.ng-due-pill` use `border-radius: 999px`, conflicting with `note-graph.css:548` (`.ng-weak-badge` = `4px`) and `note-graph.css:463` (`.ng-edge-pill-tag` = `4px`). Unify metadata badges to `border-radius: 4px` (Micro tier).
- **Double-border / hardcoded shadow on pressed chip:** `src/components/note-graph-clusters.css:25` — `.ng-kind-chip[aria-pressed="true"]` uses `box-shadow: 0 1px 2px rgb(0 0 0 / .12), 0 0 0 1px var(--line);`. Replace with `border: 1px solid var(--line); box-shadow: none;` (matches `.ng-segmented button[aria-pressed="true"]` at `note-graph.css:719`).

### 4. Dual Competing Sticky Primary CTAs in `review-list-drawer`
- **Where:** `src/components/Workspace.tsx:4214-4239` & `src/components/workspace-nav.css:471-482`
- **Problem:** Both `"冲刺刷完全部（N 项）"` and `"自由刷卡"` reuse `.review-list-drawer__sprint`, which applies `position: sticky; bottom: 0; background: var(--primary-fill);`. Inside a mobile bottom sheet, two stacked full-width primary buttons consume ~88px of permanent chrome and compete for visual priority.
- **Polish Spec:** Wrap both in a single sticky footer container (`.review-list-drawer__footer { position: sticky; bottom: 0; display: grid; gap: 8px; padding-top: 10px; background: var(--paper); border-top: 1px solid var(--line); }`). Keep `"冲刺刷完全部"` as the sole primary fill button and make `"自由刷卡"` a secondary outlined button (`border: 1px solid var(--line-strong); background: var(--elevated); color: var(--ink);`).

---

## P1 — High-Impact Visual Craft, Motion & Mobile 390px

### 5. `ContextDrawer` Exit Choreography (`DESIGN.md` §5)
- **Where:** `src/components/ContextDrawer.tsx:194, 224`
- **Problem:** On desktop, `exit` shares `SPRING_DRAWER` (`stiffness: 400, damping: 36, mass: 0.81`), giving a sluggish ~350–450ms close tail. `DESIGN.md` §5 specifies crisp **`110ms–140ms`** exits with `--ease-exit: cubic-bezier(0.4, 0, 1, 1)`.
- **Polish Spec:** Keep `SPRING_DRAWER` for enter (`animate`), and add an explicit `exit` transition override on desktop: `{ duration: 0.13, ease: [0.4, 0, 1, 1] }` (respecting `reducedMotion` -> `INSTANT_TRANSITION`).

### 6. Node & Edge Visual Clarity Across Light / Dark / White / OLED
- **Dimmed node recession:** `src/components/note-graph.css:371` keeps `.ng-node.is-dimmed { opacity: 1; }`, and dimmed `.ng-node-jewel` bars retain full saturation. Add `.ng-node.is-dimmed:not(:hover):not(:focus-visible):not(.is-selected) .ng-node-jewel { opacity: 0.35; }` so 1-hop focused neighborhoods pop clearly without sacrificing text contrast.
- **EN title wrapping width:** `src/components/NoteGraphView.tsx:162-169` — `splitNodeTitleLines(node.title, 13)` counts UTF-16 code units, forcing narrow 13-char breaks on English titles inside a `208px` card (e.g., `"Introduction "` / `"to Signals…"`). Detect ASCII vs CJK character width (approx. `maxPerLine = hasCjk ? 13 : 24`, or weighted display width `2` for CJK / `1` for ASCII) so English node cards read naturally.
- **Hardcoded inline locale ternaries:**
  - `src/components/NoteGraphView.tsx:1092`: `locale === 'en' ? 'Distant same-document links' : '同讲义远页关联'`
  - `src/components/NoteGraphView.tsx:1143`: `locale === 'en' ? 'Collapse' : '收起'`
  - `src/components/NoteGraphView.tsx:1150`: `locale === 'en' ? 'Reset' : '重置'`
  - `src/components/Workspace.tsx:4237`: `locale === 'en' ? 'Free flashcards' : '自由刷卡'`
  Move all four to `t(...)` dictionary entries for consistency.
- **Cluster zone contrast on OLED (`data-background="black"`):** `src/components/note-graph-clusters.css:93` mixes `--cluster-tone` into `--paper`. Verify `#000` canvas legibility; consider bumping border stroke mix from `32%` to `40%` under `:root[data-background="black"]` so cluster boundaries remain crisp without glowing.

### 7. Filter Bar Elegance & Floating Preview Card Choreography
- **Duplicate mobile/coarse rules:** `src/components/note-graph.css` overrides touch heights for `.ng-chip-btn`, `.ng-segmented button`, `.ng-zoom-bar button`, and `.ng-preview-close` **three separate times**:
  - `max-width: 767px` (lines 1300–1317): `38px` / `36px`
  - `@media (pointer: coarse)` #1 (lines 1409–1431): `40px` / `38px`
  - `@media (pointer: coarse)` #2 (line 1446): `44px`
  Consolidate into a single `@media (pointer: coarse)` rule using `44px` so specificity never drifts.
- **Preview card top snap:** `NoteGraphView.tsx:359-368` updates `--ng-preview-top` via `ResizeObserver` when the filter panel toggles. Add `transition: top 180ms var(--ease-out);` on desktop `.ng-preview-card` (`note-graph.css:500`) so the card glides smoothly out of the way instead of jumping.
- **Mobile 390px filter selects:** `note-graph.css:1224-1231` sets `.ng-toolbar-filters.is-open > .ng-select` to `flex: 1 1 calc(50% - 6px)` with `min-width: min(148px, calc(50% - 6px))`. At 390px (`370px` usable width), 2-column selects plus `padding-right: 29px` arrow clearance clip long labels (`全部复习状态`, `按聚类维度分组`). Tighten mobile select right-padding to `24px` and `font-size: 12.5px`, or stack single-column below `390px`.
- **Mobile 390px bottom HUD dock:** When users toggle from default `list` to `canvas` on a 390px viewport, `.ng-hud-dock` wraps across 2 lines because the 4-button layout switcher + legend pill + 4 zoom buttons exceed `370px`. Hide the text portion of the legend count (keeping icon + numeric `2·1`) or tighten horizontal button padding under `@media (max-width: 480px)`.
- **Mobile touch target in `review-list-drawer`:** `src/components/workspace-nav.css:458-467` sets `.review-list-drawer__go` (`"开始"`) to `min-height: 30px` with no `@media (pointer: coarse)` override. Bump to `min-height: 44px; min-width: 56px;` on coarse pointers.

---

## P2 — Polish & Consistency (`project-memory.css`)

### 8. Timeline Node Mask Halo on Hover
- **Where:** `src/components/project-memory.css:1032-1041`
- **Problem:** `.learning-evidence-item::before` draws a `box-shadow: 0 0 0 3px var(--paper);` mask over the vertical timeline line. When hovering `.learning-card` (line 778: `background: var(--wash);`), the dot ring stays `--paper`, creating faint light halos against the tinted row in both Light and Dark themes.
- **Polish Spec:** Define `--pm-card-bg: var(--paper)` on `.learning-card`, set `--pm-card-bg: var(--wash)` on `.learning-card:hover, .learning-card:focus-within`, and use `box-shadow: 0 0 0 3px var(--pm-card-bg);` on `.learning-evidence-item::before`.

### 9. Search / Control Height Alignment
- **Where:** `src/components/project-memory.css:47` (`.memory-control select` = `min-height: 34px`) vs line `732` (`.memory-search` = `min-height: 40px`).
- **Polish Spec:** Align desktop `.memory-search` to `min-height: 34px` to match sibling toolbar controls (`34px` desktop, `44px` coarse pointer).

### 10. Sync Popover Viewport Safety on Mobile 390px
- **Where:** `src/components/project-memory.css:154-160`
- **Detail:** `.memory-sync-popover` uses `right: 0; width: min(304px, calc(100vw - 32px));`. Verify inside mobile `ContextDrawer` (390px viewport, 16px body padding) that if `.memory-control` wraps the pill to the start edge, `right: 0` does not push the popover past the left screen edge.

---

## Verification Matrix (Recommended Post-Fix Checks)

| Check | Target |
|---|---|
| `node --test src/tests/v5-visual-guards.test.mjs` | All 6 hard invariants remain green |
| `node --test src/tests/note-graph-clustering.test.mjs` | Update/add `1 note · 1 link` & `2 notes · 1 link` EN plural assertions |
| Desktop `1440×900` Light/Dark/White/OLED | Verify single crisp node shadow, cluster boundary legibility, smooth `--ng-preview-top` glide, fast 130ms `ContextDrawer` exit |
| Mobile `390×844` ZH & EN | Verify `review-list-drawer` single sticky footer + 44px `"开始"` target, filter select truncation, compact canvas HUD dock |
