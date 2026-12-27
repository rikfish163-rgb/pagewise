# Design Research: Slice 08 — Glass Optics, Lightweight Timeline Physics & Zero-Bloat Refraction

**Sites studied:** `glass.samasante.com`, `animejs.com`, `threejs.org`, `shadertoy.com` (Fresnel/specular optics)  
**Target:** Pagewise (`DESIGN.md` Editorial Swiss Atelier + `src/tests/v5-visual-guards.test.mjs`)

---

## 1. Layout Proportions & Chrome Discipline
- **`threejs.org` docs shell:** Fixed `--header-height: 48px` (matches Pagewise `--masthead-h: 48px`), `--panel-width: 300px`, `--panel-padding: 16px`, `1px solid var(--border-color)` (`#E8E8E8` light / `#444` dark). Zero WebGL on the navigation shell; heavy canvases are isolated or lazy-loaded (`loading="lazy"`).
- **`glass.samasante.com`:** Uses `scroll-padding-top: 70px`, `scroll-behavior: smooth`, and keyboard-only focus rings (`:focus-visible { outline: 2px solid #4c9aff; outline-offset: 2px }` + `.mac-glass-control:has(:focus-visible)` for clipped native inputs).

## 2. Typography & Weight Contrast
- **`threejs.org`:** `Roboto Mono` strictly at integer weights `400` and `500` (`15px` base / `25px` line-height, `18px/24px` H1), `-webkit-font-smoothing: antialiased`.
- **Pagewise alignment:** Keep integer weights `400 / 500 / 600 / 700` only; use `tabular-nums` for `Graph` node counts, `Flashcards` progress, and `DailyDigest` timers.

## 3. Concrete Pure-CSS & SVG Recipes (Zero New Dependencies)

### Recipe A: Fresnel Specular Inner-Rim Highlight (Floating Overlays Only)
Inspired by `glass.samasante.com` & Shadertoy Schlick Fresnel (`f0 = 0.04` straight-on, bright at grazing rim):
```css
/* Apply ONLY to floating CommandPalette, Modals, and floating MarginPanel popovers.
   NEVER apply to .reader-page or static inline cards. */
.pw-glass-rim {
  backdrop-filter: var(--glass-2-filter);
  -webkit-backdrop-filter: var(--glass-2-filter);
  border: 1px solid var(--line-strong);
  box-shadow:
    inset 0 1px 0 0 rgba(255, 255, 255, 0.22),
    inset 1px 0 0 0 rgba(255, 255, 255, 0.08),
    var(--shadow-2);
}
[data-theme="dark"] .pw-glass-rim {
  box-shadow:
    inset 0 1px 0 0 rgba(255, 255, 255, 0.12),
    inset 1px 0 0 0 rgba(255, 255, 255, 0.05),
    var(--shadow-2);
}
```

### Recipe B: Directional Corner Sheen (Subtle Ambient Refraction)
Simulates grazing light without WebGL or `filter: url()` SVG displacement:
```css
.pw-glass-sheen {
  background-image: linear-gradient(
    135deg,
    rgba(255, 255, 255, 0.14) 0%,
    rgba(255, 255, 255, 0.03) 32%,
    transparent 60%
  );
}
```

### Recipe C: Lightweight SVG Path-Draw Timeline (Anime.js v4 Pattern in Pure CSS)
Replaces heavy JS timeline engines for `Graph` edges, `FlowStage` checkmarks, and `DailyDigest` rings:
```css
.pw-svg-draw {
  stroke-dasharray: var(--path-len, 120);
  stroke-dashoffset: var(--path-len, 120);
  transition: stroke-dashoffset 420ms cubic-bezier(0.22, 1, 0.36, 1);
}
.pw-svg-draw[data-active="true"] {
  stroke-dashoffset: 0;
}
```

### Recipe D: Staggered Entrance Choreography (`createTimeline` `-=400` Overlap Equivalent)
```css
.pw-stagger-item {
  opacity: 0;
  transform: translateY(6px);
  transition:
    opacity 240ms cubic-bezier(0.22, 1, 0.36, 1) calc(var(--i, 0) * 35ms),
    transform 240ms cubic-bezier(0.22, 1, 0.36, 1) calc(var(--i, 0) * 35ms);
}
.pw-stagger-item[data-visible="true"] {
  opacity: 1;
  transform: translateY(0);
}
```

### Recipe E: Tactile Press & `:has(:focus-visible)` Ring
```css
.pw-tactile:active {
  transform: scale(0.985);
  transition-duration: 90ms;
}
.pw-control-wrap:has(:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
```

## 4. Anti-AI-Slop Rules Observed
1. **No full-surface glass tinting:** Keep center opacity clean; restrict specular brightness to the `1px` top/left grazing rim.
2. **No WebGL/canvas bloat on chrome:** `threejs.org` keeps its docs shell 100% static HTML/CSS; Pagewise must never add Three.js/Anime.js npm packages for UI micro-interactions.
3. **No infinite shimmer loops:** All sheen/draw transitions are state-driven (`data-active`, `:hover`, `:focus-visible`), respecting the 8-item `infinite` whitelist.

## 5. Direct Pagewise Surface Mapping
- **CommandPalette / Modals:** Apply Recipe A (`var(--glass-2-filter)` + `inset 0 1px 0` specular rim) + Recipe B corner sheen.
- **Reader / MarginPanel:** Keep `.reader-page` 100% free of `filter`/`backdrop-filter`/`mix-blend-mode`; apply Recipe A only to floating selection popovers.
- **Graph / FlowStage / DailyDigest:** Use Recipe C (`stroke-dashoffset`) for edge/ring reveals and Recipe D (`--i * 35ms`) for card/node staggers.
- **Reduced Motion:** Under `@media (prefers-reduced-motion: reduce)`, zero out `transition-duration` and `transform` on `.pw-svg-draw` and `.pw-stagger-item`.
