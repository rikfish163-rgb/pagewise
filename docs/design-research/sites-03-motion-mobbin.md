# Design Research — Slice 03: Kinetic Narrative, Study-App Flows & Tasteful Hover States

> Sources: `landing.love`, `land-book.com`, `hoverstat.es`, and real study/reading/flashcard flows (`Readwise Reader`, `RemNote`, `Anki`, `Quizlet` patterns).
> All recipes strictly comply with `DESIGN.md` & `src/tests/v5-visual-guards.test.mjs` (zero new npm packages, `var(--glass-1|2|3-filter)` only, 8-item infinite animation whitelist, `.reader-page` paper red line, integer font weights `400/500/600/700`).

---

## 1. Layout Proportions, Grid & Whitespace

- **Hero 100svh & "Peek" Affordance (`landing.love`)**:
  - Use `min-height: 100svh` (Small Viewport Height) on mobile/desktop so browser chrome shifts never clip the primary CTA.
  - Asymmetric split (`60/40` or `70/30` via CSS Grid `grid-template-rows: 1fr auto`) with a **10%–15% next-section peek** at the bottom edge of the fold—gives immediate scroll affordance without a bouncing arrow.
- **Header & Whitespace Ratios (`land-book.com`)**:
  - Sticky frosted header (`56px–72px` on marketing; Pagewise workspace locked at `--masthead-h: 48px` in `workspace-nav.css`).
  - Generous hero top padding (`clamp(80px, 10vw, 128px)`) and tight copy measure (`max-width: 768px–840px` for hero/editorial copy) to keep eye-tracking effortless.
- **Hairline & Divider Rhythm**:
  - Separate sections with `1px solid var(--line)` and generous vertical rhythm (`clamp(72px, 8vw, 112px)` on Landing) instead of heavy box shadows or nested card borders.

---

## 2. Typography Craft

- **Editorial Serif + Geometric Sans Pairing (`land-book.com`)**:
  - Pair `--font-serif` (for editorial hero display / academic quotes) with `--font-sans` (Inter + CJK) for UI/body.
  - Hero H1: `clamp(42px, 5.2vw, 66px)`, `line-height: 1.04`, `letter-spacing: -0.04em`, `font-weight: 700`.
  - Body/UI: `14px–16px`, `line-height: 1.55–1.65`, `font-weight: 400` / `500`.
- **Tabular Numerals & Metadata**:
  - All counters, page indices, and timers use `font-variant-numeric: tabular-nums lining-nums` with `--font-code` (`11.5px–12px`, `--muted`) and `·` separators (zero pill soup).

---

## 3. Concrete CSS & Motion Recipes

### Recipe A: Kinetic Scroll-Out & Staggered Entry (`landing.love`)
- **Curves**:
  - Heavy momentum enter: `cubic-bezier(0.16, 1, 0.3, 1)` (fast start, long luxurious deceleration).
  - Weighty exit: `cubic-bezier(0.7, 0, 0.84, 0)` (accelerates cleanly out).
  - Tactile snap: `cubic-bezier(0.34, 1.56, 0.64, 1)` (subtle overshoot for badges/pills).
- **Compositor-Only Rule**: Animate only `transform` and `opacity` (never `width`/`height`/`top`/`left`). Gate everything under `@media (prefers-reduced-motion: reduce) { animation: none !important; transition: none !important; }`.

### Recipe B: Tasteful `clip-path` Underline Sweep (`hoverstat.es`)
- Replaces generic `translateY(-2px)` hover bounce or `width` transitions:
```css
.pw-editorial-link {
  position: relative;
  text-decoration: none;
}
.pw-editorial-link::after {
  content: "";
  position: absolute;
  left: 0;
  bottom: -2px;
  width: 100%;
  height: 1.5px;
  background-color: var(--accent);
  clip-path: polygon(0 0, 0 0, 0 100%, 0 100%);
  transition: clip-path 0.32s cubic-bezier(0.16, 1, 0.3, 1);
}
.pw-editorial-link:hover::after,
.pw-editorial-link:focus-visible::after {
  clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%);
}
```

### Recipe C: Weighted 3D Flashcard Flip (`Quizlet` / `Anki` / `FlowStage`)
- Use `perspective: 1200px` on the card wrapper and `cubic-bezier(0.175, 0.885, 0.32, 1.275)` (`360ms`) on `transform: rotateY(180deg)` with `backface-visibility: hidden`.
- Pair `1–4` keyboard ratings with an immediate, non-blocking `120ms` `--lumen-*-ink` border pulse (`--ease-exit: cubic-bezier(0.4, 0, 1, 1)`).

### Recipe D: Inline Highlight-to-Action Morph (`Readwise Reader` / `RemNote`)
- When selecting text in `Reader`, show a lightweight floating toolbar using `var(--glass-2-filter)` (never on `.reader-page` itself).
- Clicking "Ask / Make Card" morphs the toolbar *inline* into a compact input/preview instead of opening a full-screen modal, preserving reading context.

---

## 4. Anti-AI-Slop Rules Observed

1. **No uniform hover bounce**: `hoverstat.es` and `landing.love` avoid `translateY(-2px)` + glow on every card; hover states reveal *information* (underline sweep, subtle border contrast `--line` -> `--line-strong`, or metadata reveal).
2. **No pill soup**: `land-book.com` top SaaS pages use `·`-separated muted metadata instead of wrapping every tag in rounded pills.
3. **No modal interruptions mid-flow**: `Readwise Reader` and `RemNote` keep capture/card-creation inline at the point of focus.
4. **No layout-thrashing animations**: Zero `width`/`height` transitions; `prefers-reduced-motion` always respected.

---

## 5. Direct Actionable Upgrades for Pagewise

- **Landing**: Add a 10%–15% next-section peek on `100svh` hero; use `cubic-bezier(0.16, 1, 0.3, 1)` staggered entry for eyebrow -> H1 -> subcopy -> CTA; apply `clip-path` underline sweep on editorial links.
- **Reader & MarginPanel**: Keep `.reader-page` pure (zero filters); use `var(--glass-2-filter)` on the floating selection toolbar and morph it inline for quick MarginPanel/Flashcard capture.
- **FlowStage & Flashcards**: Use `perspective: 1200px` + `cubic-bezier(0.175, 0.885, 0.32, 1.275)` for 3D card flip; add `120ms` `--lumen-*-ink` border pulse on `1–4` key press; keep `AnimatePresence` exit at `110ms–140ms` (`--ease-exit`).
- **Notebook & CommandPalette**: Use `1px solid var(--line)` hairlines and `·`-separated metadata; `tabular-nums` on all counts/shortcuts.
