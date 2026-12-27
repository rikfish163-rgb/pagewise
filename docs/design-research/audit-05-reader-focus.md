# Audit 05 — Reader, Crop, SelectionMagicBar & FocusMode Polish Spec

- **Scope:** `src/components/Reader.tsx`, `src/components/reader.css`, `src/components/reader-enhancements.css`, `src/components/SelectionMagicBar.tsx`, `src/components/FocusModeCapsule.tsx`, `src/components/focus-mode.css`
- **Design Standard:** `DESIGN.md` (Editorial Swiss Atelier — Linear / Readwise Reader / Heptabase)
- **Constraints:** Zero new npm deps; zero `src/` edits during audit; 100% compliant with all 6 hard invariants in `src/tests/v5-visual-guards.test.mjs`.

---

## Hard Invariant Compliance Check (Current Baseline)

| # | Guard (`v5-visual-guards.test.mjs`) | Status in Audited Files | Notes for Implementers |
|---|---|---|---|
| 1 | Glass tokenization (`var(--glass-1\|2\|3-filter)`) | PASS | `SelectionMagicBar.tsx` uses `.pw-glass-2`; `FocusModeCapsule.tsx` uses `.pw-glass-2` / `.pw-glass-3`. Never write literal `backdrop-filter`. |
| 2 | Infinite animation whitelist (8 items) | PASS | `focus-mode.css` uses `focus-orb-breathe`; `reader-enhancements.css` uses `pw-spin`. |
| 3 | `.reader-page` paper red line | PASS | Only whitelisted `filter` on `canvas` under `[data-paper]` and `mix-blend-mode` on `.reader-hl-rect`. Keep overlays outside `.reader-page`. |
| 4 | `--lumen-*-ink` for `stroke`/`border`/`outline` | PASS | All border/stroke rules use `*-ink`. Note: several crop/highlight rules overuse `--lumen-cool-ink` at 100% opacity where neutral `--line` belongs (see P1 items below). |
| 5 | 5 focus telemetry class names | PASS | `reader-scroll` present in `Reader.tsx:1714`; `FocusModeCapsule.tsx:277-282` listens to `nb-editor`, `nl-split-editor`, `composer`, `reader-scroll`, `hl-inspector`. Must remain intact. |
| 6 | `--masthead-h` assignment only in `workspace-nav.css` | PASS | `focus-mode.css` only reads `var(--masthead-h, 48px)`. |

---

## Top P1 Defects (High Impact — Structural, Overflow, Theme, A11y & Sluggishness)

### 1. [P1] | `src/components/reader-enhancements.css:256-265` & `src/components/Reader.tsx:1483-1488` | Desktop SelectionMagicBar capped at `280px` forces awkward 2-row wrap
- **What feels unpolished:** With `提问` + `+` + `批注` + `存入笔记` + formula icon + close button + color orb, the natural single-row width is ~360–420px even when the palette is collapsed. Hard-capping desktop width at `280px` (in both CSS and JS positioning) breaks the Liquid Glass bar into a clunky 2-line rectangle on 1440px screens.
- **Exact fix:**
  - Raise desktop collapsed cap in `reader-enhancements.css:256` from `280px` to `min(460px, calc(100% - 16px))` and in `Reader.tsx:1487` from `280` to `460`.
  - Keep `reader-magic-row` `flex-wrap: nowrap` on desktop (`>= 768px`) when `data-palette-open` is unset so the bar renders as a single crisp horizontal floating strip (Readwise/Linear craft); allow wrapping only when `data-palette-open="true"` or `data-formula-open="true"` or on narrow container queries (`@container reader (width < 520px)`).

### 2. [P1] | `src/components/reader.css:1239-1247` & `src/components/Reader.tsx:1756-1792` | Mobile 390px crop bar clips English labels & duplicates Close button
- **What feels unpolished:** At 390px viewport, `.reader-crop-primary-row` uses `grid-template-columns: repeat(4, minmax(0, 1fr))` with `white-space: nowrap`, giving each button only ~86px. `"Save screenshot"` overflows/clips its text. Worse, the 4th button (`Close`) duplicates the top-right `X` button already in `.reader-crop-actions-head` (`Reader.tsx:1756`).
- **Exact fix:**
  - Remove the duplicate `Close` button from `.reader-crop-primary-row` in `Reader.tsx:1788-1791` (keep the top-right `X` icon button).
  - Change `.reader-crop-primary-row` in `reader.css:1240` to `grid-template-columns: repeat(3, minmax(0, 1fr));` with `overflow: hidden; text-overflow: ellipsis;` on `.reader-crop-cmd`.
  - Shorten the EN label in `Reader.tsx:1770` from `'Save screenshot'` to `'Save'` (or `'Save image'`).

### 3. [P1] | `src/components/reader.css:951-962` | Loading & empty-text status overlays flash blinding white in Dark / OLED / inverted paper modes
- **What feels unpolished:** `.reader-page-status` hardcodes `background: rgb(255 255 255 / 88%); color: #5a5a5a;` and `.is-empty` hardcodes `rgb(255 255 255 / 94%)`. Turning pages in dark or OLED mode causes jarring white flashes over the document canvas.
- **Exact fix:**
  - Replace hardcoded RGB/hex with theme-aware tokens: `background: color-mix(in srgb, var(--paper) 92%, transparent); color: var(--muted);` (strictly keeping zero `filter`/`backdrop-filter`/`mix-blend-mode` on `.reader-page` per guard 3).
  - On `.reader-page-status.is-empty`, add `border: 1px solid var(--line); box-shadow: var(--shadow-1);`.

### 4. [P1] | `src/components/reader-enhancements.css:269-271` & `src/components/focus-mode.css:445-447` | Glass bars lack solid `--elevated` fallback in Pure-White & OLED-Black modes
- **What feels unpolished:** `focus-mode.css:445` gives `.focus-popover.pw-glass-3` an explicit solid `var(--elevated)` background under `:root:is([data-background="white"], [data-background="black"])`, but `.focus-capsule.pw-glass-2` and `.reader-magic-bar.pw-glass-2` do NOT get that override. Over dense text on pure-white/OLED backgrounds, translucent glass degrades legibility.
- **Exact fix:**
  - Add `:root:is([data-background="white"], [data-background="black"]) .reader-magic-bar.pw-glass-2 { background: var(--elevated); }` in `reader-enhancements.css`.
  - Add `:root:is([data-background="white"], [data-background="black"]) .focus-capsule.pw-glass-2 { background: var(--elevated); }` in `focus-mode.css`.

### 5. [P1] | `src/components/reader.css:359` | Non-integer `font-weight: 650` violates Chinese typography rule
- **What feels unpolished:** `.reader-crop-actions-title strong` uses `font-weight: 650`. `DESIGN.md §3` strictly forbids non-integer/non-standard weights (`450/550/620/640/650`) to prevent PingFang SC / YaHei weight jumping across adjacent elements.
- **Exact fix:** Change `font-weight: 650;` to `font-weight: 600;`.

### 6. [P1] | `src/components/Reader.tsx:1744` & `src/components/reader.css:371,401` | Crop toolbar misuses `role="status"` & uses full cobalt blue for resting structural borders
- **What feels unpolished:**
  - Putting `role="status" aria-live="polite"` on the entire interactive `.reader-crop-actions` toolbar causes screen readers to read out every button label when the bar mounts or expands `More`.
  - `.reader-crop-annotation-tools` (`border-block: 1px solid var(--lumen-cool-ink)`) and `.reader-highlight-quick-palette` (`border: 1px solid var(--lumen-cool-ink)`) paint harsh full-saturation blue borders on resting containers, violating `DESIGN.md §2` (`--accent` / `--lumen-cool-ink` reserved for focus/active/anchor states only).
- **Exact fix:**
  - Change `.reader-crop-actions` container to `role="group" aria-label={t('截图操作')}`, and move `role="status" aria-live="polite"` strictly onto the `<strong />` feedback message inside `.reader-crop-actions-title`.
  - Replace `var(--lumen-cool-ink)` with `var(--line)` on `.reader-crop-annotation-tools` and `var(--line-strong)` on `.reader-highlight-quick-palette`.

### 7. [P1] | `src/components/Reader.tsx:314-317` | Outline & Highlights popovers never close on outside click when toolbar is inline (`>= 920px`)
- **What feels unpolished:** The `pointerdown`/`focusin` outside listener only handles `toolsMenu` when `!inline`. On desktop (`>= 920px`), clicking the PDF canvas after opening Outline (`大纲`) or Highlights (`本页批注`) leaves the popover hanging over the reading surface.
- **Exact fix:**
  - Extend the outside listener in `Reader.tsx:314-317` to also close `outlineMenu.current` (syncing `setOutlineOpen(false)`) and `highlightsMenu.current` when `event.target` is outside those `<details>` elements.
  - Auto-focus the `.reader-outline-search input` when the Outline drawer opens via click or `O` shortcut.

### 8. [P1] | `src/components/SelectionMagicBar.tsx:125` & `SelectionMagicBar.tsx:86-105` | Hardcoded amber color orb & un-aborted formula verification requests
- **What feels unpolished:**
  - The color orb always displays `data-color="amber"` regardless of the user's selected `paletteColor` in `Reader.tsx`.
  - `runFormulaVerify` fires `fetch('/api/study/mcp/invoke')` with no `AbortController`, so closing the card or switching selections mid-flight risks stale responses writing into the new card state.
- **Exact fix:**
  - Add `activeColor?: HighlightColor` prop to `SelectionMagicBarProps`, pass `paletteColor` from `Reader.tsx:1825`, and bind `data-color={activeColor}` on `.reader-magic-orb`.
  - Store an `AbortController` ref in `SelectionMagicBar`, abort prior requests on re-run/close/unmount, and ignore `AbortError`.

### 9. [P1] | `src/components/reader-enhancements.css:514-518` | Mobile SelectionMagicBar buttons fall 4px below 44px touch target floor
- **What feels unpolished:** `.reader-magic-orb`, `.reader-magic-swatch`, and `.reader-magic-icon-btn` set `min-width: 40px; min-height: 40px;` on `< 767px`, conflicting with `reader.css:1194` (44px floor for all other reader controls). When `paletteOpen` is true at 390px, the 5 swatches collide with action buttons into 3 messy rows.
- **Exact fix:**
  - Raise mobile touch targets to `min-width: 44px; min-height: 44px;`.
  - When `data-palette-open="true"` on mobile, make `.reader-magic-palette` span a clean dedicated top row (`flex-basis: 100%; justify-content: space-between; padding-bottom: 4px; border-bottom: 1px solid var(--line);`).

### 10. [P1] | `src/components/focus-mode.css:742-789` | Mobile 390px `rest` capsule overflows/clips on narrow screens
- **What feels unpolished:** With mobile `min-width: 44px` on every button (including `.focus-grip`), the `rest` state (`grip + LumenRing + Break + 05:00 + Graph + Skip + sanctuary`) totals ~356–375px, risking horizontal clipping in English or on 360px devices.
- **Exact fix:**
  - Keep `.focus-grip` visually `28px` wide on mobile with an expanded transparent `::after` tap hit-area (`inset: -6px -8px`) so it remains touch-friendly without bloating capsule width.
  - Hide the `<span>{t('星图')}</span>` text inside `.focus-digest-link` at `<= 420px` (keeping icon + `aria-label` + `title`).

---

## P2 Polish Items (Tactility, Hierarchy, Motion, Radius Consistency & Micro-Friction)

### 11. [P2] | `src/components/reader.css:184,412` & `src/components/reader-enhancements.css:184,379,488` | Pill-soup `border-radius: 999px` on rectangular action buttons
- **What feels unpolished:** Action buttons `.reader-crop-cmd`, `.reader-crop-more-toggle`, `.reader-magic-ask`, `.reader-formula-action`, and `.reader-crop-color-option` all use `999px` pill borders, violating `DESIGN.md §4` (Control tier is `6px–8px` / `var(--radius-control)`). Close buttons also mix 3 shapes: `50%` (`reader-enhancements.css:169`), `var(--radius-control)` (`reader.css:286`), and `6px` (`reader-enhancements.css:438`).
- **Exact fix:** Normalize all action buttons and close buttons in floating bars to `border-radius: var(--radius-control)` (`6px–8px`), reserving `999px` exclusively for color dots, orb icons, and avatar/status dots.

### 12. [P2] | `src/components/reader.css:35-84` | `.reader-mode` segmented control height (`32px`) breaks 28px toolbar horizontal rhythm & uses hardcoded black rgba shadow
- **What feels unpolished:** `.reader-mode` has `padding: 3px` around `26px` buttons (`32px` total), 4px taller than sibling `28px` toolbar buttons. Its active state uses `rgb(0 0 0 / 8%)` which vanishes in Dark/OLED themes.
- **Exact fix:** Set `.reader-mode { padding: 2px; height: 28px; }` and `.reader-mode > button { height: 24px; }`. Replace raw black rgba with `box-shadow: var(--shadow-1);` and remove redundant `0 0 0 .5px` hairline.

### 13. [P2] | `src/components/reader.css:101` | Undefined `--surface-2` fallback in `.reader-display`
- **What feels unpolished:** `background: var(--surface-2, transparent);` references a token absent from the 4-tier `DESIGN.md §2` ladder (`--desk < --surface < --paper < --elevated`).
- **Exact fix:** Use `background: var(--wash);` (or `transparent` with `1px solid var(--line)` for a crisp Linear-style control cluster).

### 14. [P2] | `src/components/reader.css:1688-1699` & `Reader.tsx:1689-1699` | Zoom readout `100%` isn't clickable to reset zoom
- **What feels unpolished:** Users dragging the smooth zoom slider or `Ctrl/Cmd+wheel` zooming must reach for the separate `适应` button inside `.reader-tools-body` (collapsed on `< 920px`).
- **Exact fix:** Turn `.reader-zoom-value` into a subtle `<button type="button">` that calls `changeZoom(1)` on click, with `title={t('重置为 100%')}` and hover wash. Keep `tabular-nums` and `min-width: 3.4em` so width never jitters between `50%` and `300%`.

### 15. [P2] | `src/components/reader.css:843` | Hover `translateY(-1px)` bounce on margin discussion badges
- **What feels unpolished:** `.reader-page-annotation:is(:hover, :focus-visible)` jumps upward by `-1px`, conflicting with `DESIGN.md §5` (eliminate decorative hover bounce on small tool/badge controls).
- **Exact fix:** Remove `transform: translateY(-1px);` and transition strictly `border-color`, `background-color`, and `box-shadow`.

### 16. [P2] | `src/components/reader.css:933` | Legacy terracotta selection hex `#da775655` in PPTX slides
- **What feels unpolished:** `.pptx-text-overlay span::selection` uses a hardcoded orange-terracotta hex instead of Pagewise's Optical Cobalt Blue `--accent`.
- **Exact fix:** Replace with `background: color-mix(in srgb, var(--accent) 26%, transparent);`.

### 17. [P2] | `src/components/reader.css:980-1010` | `TextReading` sticky header & academic typography
- **What feels unpolished:** `.reader-text-reading` has `padding: 24px 28px`, so `.reader-text-heading { position: sticky; top: 0; }` leaves scrolled text peeking faintly under the container padding. Body copy inherits sans-serif instead of editorial serif.
- **Exact fix:** Set `top: -24px; padding-top: 16px;` (or wrap header outside padded body) so the opaque `var(--paper)` header docks flush to the scrollport edge. Apply `font-family: var(--font-serif); max-width: 65ch; margin-inline: auto;` to `.reader-text-body` for Readwise-grade serene reading.

### 18. [P2] | `src/components/reader-enhancements.css:11-23,101` & `src/components/reader.css:468` | Missing desktop popover entrance motion & muted active page number in TOC
- **What feels unpolished:** `.reader-outline-popover` and `.reader-highlights-popover` snap in instantaneously on desktop (`>= 920px`), while mobile gets `pw-panel-enter`. In the outline TOC, the active item's page badge `.reader-outline-item-page` stays `--muted` against `--accent-soft`.
- **Exact fix:** Add `animation: selection-arrive 140ms var(--ease-out);` (disabled under `prefers-reduced-motion`) to desktop outline/highlights popovers. Add `.reader-outline-item[aria-current="location"] .reader-outline-item-page { color: var(--accent-ink); }`.

### 19. [P2] | `src/components/reader.css:1032,1219` | Magic `96px` / `88px` left padding on `.reader-pagination` creates lopsided bottom scrubber
- **What feels unpolished:** Hardcoded `padding-inline-start: max(96px, env(safe-area-inset-left))` leaves a huge asymmetric empty gap on the left of the reading progress bar even when nothing occupies that corner.
- **Exact fix:** Replace with a semantic token `--reader-bottom-left-clearance` (defaulting to `24px` desktop / `12px` mobile, raised only when a bottom-left floating widget is actually mounted).

### 20. [P2] | `src/components/FocusModeCapsule.tsx:128,379-409` & `src/components/focus-mode.css:195` | Dock position not persisted, zero drag snap feedback & excess `--focus-height` gap
- **What feels unpolished:**
  - `dock` resets to `'top-right'` on every reload even though `mode`/`target` are saved in `localStorage`.
  - Dragging `.focus-grip` clears `translate` abruptly on release with zero preview of the target quadrant.
  - `--focus-height: 58px` (66px mobile) leaves ~12px extra dead vertical space between the capsule bottom and `.reader-toolbar`.
- **Exact fix:**
  - Persist `dock` inside `FOCUS_PREFS_KEY`.
  - Show a subtle hairline dock-zone outline while dragging and transition snap release cleanly (`160ms var(--ease-out)`).
  - Tighten `--focus-height` to `50px` desktop / `58px` mobile so the top clearance aligns cleanly with the Swiss grid.

### 21. [P2] | `src/components/FocusModeCapsule.tsx:480-560` & `src/components/focus-mode.css:362,472-480` | Barren running popover, instant unmount & inconsistent keepalive button tokens
- **What feels unpolished:**
  - Opening the popover while a timer is running hides the mode/preset controls and leaves only title + today's bar — no compact readout of active mode/target (e.g., `番茄钟 · 25 分钟`).
  - `.focus-popover` pops out instantly with zero exit transition (`110ms–140ms --ease-exit` per `DESIGN.md §5`).
  - `.focus-keepalive-btn` uses `var(--ink)` / `var(--accent)` instead of matching `.focus-start` / `.focus-popover-cta` (`var(--primary-fill)` / `var(--accent-hover)`).
- **Exact fix:**
  - Render a single crisp metadata line (`{modeLabel} · {target} min`) with `tabular-nums` inside the running popover.
  - Animate popover exit with `120ms cubic-bezier(0.4, 0, 1, 1)` (`--ease-exit`).
  - Align `.focus-keepalive-btn` to `background: var(--primary-fill); color: var(--accent-foreground);` and hover `var(--accent-hover)`.

### 22. [P2] | `src/components/FocusModeCapsule.tsx:419` & `src/components/SelectionMagicBar.tsx:168-174` | Subtle completion feedback & Escape scoping inside SelectionMagicBar
- **What feels unpolished:**
  - Completing a Pomodoro flashes `.is-aurora-complete` border for 1.8s with no brief status cue inside the capsule.
  - Pressing `Escape` while the SelectionMagicBar palette or formula card is open dismisses the entire text selection instead of closing the inner sub-panel first.
- **Exact fix:**
  - Show a crisp `✓` icon or `t('完成')` micro-label during the 1.8s `justCompleted` window.
  - Add a capturing `Escape` handler inside `SelectionMagicBar` that closes `paletteOpen` or `formulaOpen` first (`stopPropagation()`), returning focus to the orb/calculator trigger before a second `Escape` clears the selection.
