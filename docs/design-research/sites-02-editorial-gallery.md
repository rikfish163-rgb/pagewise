# Slice 02 Design Research: Editorial & Ultra-Restraint Galleries (Sites 05–08)

**Sources Studied:**
- [Refero Styles](https://styles.refero.design) — 2,000+ real-world site style breakdowns & `DESIGN.md` token exports
- [Minimal Gallery](https://minimal.gallery) — Ultra-restraint, single-accent, whitespace-driven editorial curation
- [Godly](https://godly.design/sites/) — High-craft typography, custom `cubic-bezier` motion, and asymmetric grid proportions
- [Awwwards](https://www.awwwards.com) — Editorial serif/sans pairings, 1px hairline structural grids, and scroll choreography

**Guardrails Respected:** `DESIGN.md` & `src/tests/v5-visual-guards.test.mjs` (zero new npm packages; `backdrop-filter` only `var(--glass-1|2|3-filter)`; 8-item `infinite` animation whitelist; `.reader-page` paper red line; integer font weights `400/500/600/700`; `--lumen-*-ink` for strokes/borders; `--masthead-h` defined only in `workspace-nav.css`).

---

## 1. Layout Proportions, Grid Ratios & Whitespace Rhythms

| Pattern | Observed Craft (Sites 05–08) | Pagewise Mapping |
|---|---|---|
| **4pt / 8pt Fine Editorial Grid** | 4pt base rhythm for text-heavy/editorial layouts (finer line-height & vertical rhythm control without awkward gaps), paired with 12-col desktop / 8-col tablet / 4-col mobile grids. | Align `StudyHome`, `Notebook`, and `Landing` Bento gaps to `4px`/`8px` multiples (`16px` / `24px` / `32px`). |
| **1px Structural Hairline Grid** | `1px solid var(--line)` (`rgba(20,20,22,0.085)`) separating cells without outer box shadows; `border-top` + `border-right` architectural grid lines. | Replace nested bordered cards in `StudyHome` and `DailyDigest` with 1px hairline-divided rows/cells. |
| **Asymmetric Grid Spans** | Breaking uniform card grids via `grid-row: span 2` or `grid-column: span 2` on key focal items, keeping `aspect-ratio: 4 / 5` or `16 / 10` uniform on media/specimen frames. | `Landing` Bento & `StudyHome` recent-course shelf: 1 hero/active card spans 2 cols; secondary items stay compact. |
| **Generous Page Margins** | `padding: clamp(1.5rem, 4vw, 5rem)` on editorial canvases; `max-width: 1160px` container with `clamp(72px, 8vw, 112px)` section rhythm. | Keep `Landing` & `Login` breathing room; avoid edge-to-edge card crowding at `1440×900`. |

---

## 2. Typography Craft

- **Weight & Scale Contrast:** Oversized tight-tracked display headings (`clamp(2rem, 4vw, 4.5rem)`, `letter-spacing: -0.03em` to `-0.04em`, `line-height: 0.95–1.05`, `font-weight: 700` or `400`) paired with micro uppercase eyebrows (`0.75rem–0.85rem`, `letter-spacing: 0.1em`, `--muted`).
- **Editorial Serif + Sans + Mono Triad:**
  - `--font-sans` (`Inter` + `PingFang SC`) for UI controls & headlines (strictly integer weights `400/500/600/700`).
  - `--font-serif` (`Noto Serif SC` / `Source Serif 4`) for academic quotes, `.reader-page` excerpts, and pull-quotes (`line-height: 1.3–1.65`).
  - `--font-code` (`JetBrains Mono`) with `font-variant-numeric: tabular-nums lining-nums` for page indices, flashcard counters, timers, and `kbd` hints.
- **Metadata Discipline:** Replace pill-soup tags with `·`-separated inline metadata in `--muted` (`12px`, `tabular-nums`).

---

## 3. Concrete CSS & Motion Recipes

### Recipe 1: Editorial Exponential Ease-Out (Text/Card Reveal & Hover)
```css
/* Snappy, weightless deceleration observed on Awwwards / Godly */
--ease-editorial: cubic-bezier(0.16, 1, 0.3, 1);

.specimen-media img {
  transition: transform 0.6s var(--ease-editorial);
}
.specimen-card:hover .specimen-media img {
  transform: scale(1.03);
}
```
*Target:* `Landing` specimen thumbnails, `StudyHome` book covers (GPU `transform` only, zero shadow bounce).

### Recipe 2: Masked Line-Slide Reveal
```css
.reveal-mask {
  overflow: hidden;
}
.reveal-mask > * {
  transform: translateY(100%);
  transition: transform 0.8s cubic-bezier(0.16, 1, 0.3, 1);
}
.reveal-mask.is-in-view > * {
  transform: translateY(0);
}
```
*Target:* `Landing` Hero/Section H2s, `FlowStage` ceremony title (respects `prefers-reduced-motion: reduce` by resetting `transform: none`).

### Recipe 3: Single-Hairline Architectural Grid (Zero Nested Borders)
```css
.editorial-grid {
  display: grid;
  grid-template-columns: repeat(12, 1fr);
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}
.editorial-grid > * {
  border-right: 1px solid var(--line);
  padding: 24px 20px;
}
```
*Target:* `StudyHome` stats strip, `DailyDigest` summary metrics, `Landing` feature matrix.

### Recipe 4: Snappy Exit Transition (`AnimatePresence` / Modals)
```css
/* Prevents blank-frame lag on mode/tab switches */
--ease-exit: cubic-bezier(0.4, 0, 1, 1);
.panel-exit {
  transition: opacity 120ms var(--ease-exit), transform 120ms var(--ease-exit);
}
```
*Target:* `CommandPalette`, `Modals`, `FlowStage` / `Flashcards` state transitions.

### Recipe 5: Monochrome + Single-Accent Focus Discipline
```css
/* Neutral surface hierarchy; --accent (#1C54B2 / #5C92F5) ONLY for focus & active anchor */
.interactive-row:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
```
*Target:* `MarginPanel`, `Notebook`, `Graph`, `CommandPalette` list items.

---

## 4. Anti-AI-Slop Rules Observed

1. **No Pill Soup:** Static metadata (course name, page count, timestamp) uses plain `12px` `--muted` text separated by `·`, never rounded pill badges.
2. **No Generic 2×3 Icon-Box Grids:** Replace "icon + title + 1-line blurb" cards with real miniature UI specimens or interactive previews.
3. **No Decorative Glows or Double Borders:** Never stack `border: 1px solid` with `box-shadow: 0 0 0 1px`; static cards use `0` drop shadow and rely on `1px solid var(--line)` + surface value steps (`--desk < --surface < --paper < --elevated`).
4. **No Generic `ease` / `ease-in-out`:** Every intentional transition uses `cubic-bezier(0.16, 1, 0.3, 1)`, `--ease-out`, or `--ease-exit` (`110–140ms`).

---

## 5. Direct Actionable Upgrades by Pagewise Surface

- **Landing & Login:** Apply `clamp(42px, 5.2vw, 66px)` tight-tracked (`-0.04em`) H1 with masked `cubic-bezier(0.16, 1, 0.3, 1)` reveal; use 1px hairline Bento cells with `grid-column: span 2` focal specimen.
- **StudyHome & DailyDigest:** Convert nested stat/course cards into 1px hairline-divided architectural rows; enforce `tabular-nums` on all counts/timers and `·`-separated metadata.
- **Reader & MarginPanel:** Keep `.reader-page` 100% pure (zero extra filters/blurs); use `--font-serif` for原页摘录 and `--accent` strictly for active source anchors & focus rings.
- **FlowStage & Flashcards:** Use `120ms --ease-exit` on card/stage exits; pair `tabular-nums` progress counters with hairline dividers.
- **Notebook, Graph & CommandPalette:** Use `var(--glass-1|2|3-filter)` only on floating overlays (`CommandPalette`, `Modals`), never on inline lists; keep stroke/border accents on `--lumen-*-ink`.
