# Design Research: Slice 07 — SmoothUI, Shadcnblocks, Kinetics, MicroKit

> **Sources studied**: `smoothui.dev`, `shadcnblocks.com`, `kinetics.colorion.co`, `microkit.co`
> **Target**: Pagewise (`DESIGN.md` + `src/tests/v5-visual-guards.test.mjs` compliant; ZERO new npm packages)

---

## 1. Layout Proportions & Responsive Block Grids

- **Hero Split Proportions (`shadcnblocks.com`)**:
  - Desktop 12-column split: `grid-cols-1 lg:grid-cols-12 lg:items-center gap-8 py-12`
  - Text column: `lg:col-span-6` or `lg:col-span-7`; Visual/Product stage: `lg:col-span-6` or `lg:col-span-5`.
- **Asymmetrical Bento Grid (`shadcnblocks.com`)**:
  - Track system: `grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-4`
  - Featured hero tile: `md:col-span-2 lg:col-span-2 row-span-2`
  - Standard tile: `col-span-1 row-span-1`
  - Wide closing/integration tile: `md:col-span-3 lg:col-span-2`
- **Pricing / Plan Comparison (`shadcnblocks.com`)**:
  - 3-tier `grid-cols-1 md:grid-cols-3 items-stretch gap-8` (4-tier `lg:grid-cols-4`).
  - Featured tier: `lg:-translate-y-2` with `flex flex-col justify-between` inside every card so CTAs pin cleanly to the bottom regardless of copy length.
- **Mobile-First Collapsing**: Always default to `grid-cols-1` below `md` (`768px`) to prevent horizontal overflow on `390px` viewports.

---

## 2. Typography & Accessibility Craft

- **Tab & Disclosure Semantics (`smoothui.dev`)**:
  - Tabs: Full WAI-ARIA (`role="tablist"`, `role="tab"`, `role="tabpanel"`), Left/Right arrow-key navigation, and `useReducedMotion` fallback that swaps positional tracking for instant state switch.
  - Accordions: `Enter`/`Space` keyboard toggling, `aria-expanded`, `aria-controls`, and CSS-variable-driven height (`--accordion-panel-height`) paired with opacity crossfade.
- **Integer Weights Only**: Keep all UI/editorial weights strictly `400 / 500 / 600 / 700` per `DESIGN.md` §3.

---

## 3. Concrete CSS & Motion Recipes

### Recipe 1: Strict Duration Budgets & Explicit Easing Curves (`smoothui.dev`)
Never use generic `"easeInOut"`. Enforce three strict timing tiers:
```css
:root {
  /* Micro-interactions (hover, focus, press): 100–200ms */
  --dur-micro: 140ms;
  /* Standard transitions (tabs, dropdowns, disclosures): 200–300ms */
  --dur-std: 240ms;
  /* Complex / page-level entrances: 300–400ms */
  --dur-complex: 340ms;

  --ease-entrance: cubic-bezier(0.23, 1, 0.32, 1); /* or (0.22, 1, 0.36, 1) */
  --ease-same-layer: cubic-bezier(0.645, 0.045, 0.355, 1);
  --ease-overshoot: cubic-bezier(0.34, 1.56, 0.64, 1);
}
```

### Recipe 2: Zero-Dependency CSS `linear()` Spring Curve (`kinetics.colorion.co`)
Precompute a damped spring curve into native CSS `transition-timing-function: linear(...)` so buttons, toggles, and drawers get physical spring deceleration with **zero runtime JS** and **zero new npm packages**:
```css
/* Damped spring (stiffness ~460, damping ~36) approximated via linear() */
.pw-spring-css {
  transition: transform 320ms linear(
    0, 0.009, 0.035 2.1%, 0.141 4.4%, 0.723 12.9%, 0.938 16.7%,
    1.017, 1.077, 1.121, 1.149 24.3%, 1.159, 1.163, 1.161, 1.154 29.9%,
    1.129 32.8%, 1.051 39.6%, 1.017 43.1%, 0.991, 0.977 51%,
    0.974 53.8%, 0.975 57.1%, 0.997 69.8%, 1.003 76.9%, 1.004 83.8%, 1
  );
}
@media (prefers-reduced-motion: reduce) {
  .pw-spring-css { transition: none; }
}
```

### Recipe 3: Snappy Popover / Pill Spring (`smoothui.dev`)
For Motion-powered shared `layoutId` pills (`SpringPill`) and popovers:
```ts
export const SPRING_SNAPPY = { stiffness: 500, damping: 30 }; // fast settle, minimal bounce
```
Use `layoutId` across `underline`, `pill`, and `segment` tab variants.

### Recipe 4: Tactile Hover / Active / Toggle Micro-States (`microkit.co`)
```css
.pw-tactile {
  transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1),
              background-color 140ms ease;
}
.pw-tactile:hover {
  transform: scale(1.02);
}
.pw-tactile:active {
  transform: scale(0.97);
}
```
- **Hold-to-Delete / Destructive Confirm (`microkit.co`)**: Use a CSS `clip-path` or `scaleX` progress fill over `800ms linear` on `:active` / pointerdown instead of a modal confirmation for low-friction, reversible-feeling safety.

### Recipe 5: Smooth Accordion / Disclosure Choreography (`smoothui.dev`)
```css
.pw-accordion-panel {
  overflow: hidden;
  max-height: var(--accordion-panel-height, 0px);
  opacity: 0;
  transition: max-height 240ms cubic-bezier(0.23, 1, 0.32, 1),
              opacity 200ms ease;
}
.pw-accordion-panel[data-state="open"] {
  opacity: 1;
}
```

---

## 4. Anti-AI-Slop Rules Observed

1. **No Sluggish `"easeInOut"` Defaults**: All 4 libraries explicitly ban generic CSS `ease-in-out` on entrances; entrances must use fast-out deceleration (`cubic-bezier(0.23, 1, 0.32, 1)`).
2. **No Uncapped Infinite Animations**: Micro-interactions are strictly trigger-bound (`hover`, `active`, `focus`, `data-state="open"`), never idle looping.
3. **No Heavy Runtime Bloat**: Kinetics and MicroKit prove Apple-grade spring feel can ship as copy-paste CSS `linear()` + Tailwind without adding external animation libraries.
4. **No Uniform 2×3 Icon Cards**: Shadcnblocks Bento grids vary `col-span` and `row-span` (`2×2` featured + `1×1` supporting) to create real visual hierarchy.

---

## 5. Direct Actionable Upgrades Mapped to Pagewise Surfaces

| Pagewise Surface | Concrete Upgrade | Guard / Token Compliance |
|---|---|---|
| **Landing** | Apply `shadcnblocks.com` 12-col Hero split (`lg:col-span-6` / `lg:col-span-6`) + asymmetrical Bento (`md:col-span-2 row-span-2` featured specimen) with `items-stretch` & `justify-between`. | Integer weights `400/500/600/700`; `max-width: 1160px`. |
| **MarginPanel / Notebook** | Upgrade collapsible sections & outline disclosures to `--accordion-panel-height` + `240ms cubic-bezier(0.23, 1, 0.32, 1)` opacity crossfade. | Zero `filter`/`backdrop-filter` on `.reader-page`. |
| **StudyHome / Flashcards / FlowStage** | Replace generic transitions on action buttons & rating keys (`1–4`) with `.pw-tactile` (`140ms`, `scale(0.97)` on `:active`) and `linear()` spring (`320ms`). | Zero new npm packages; `prefers-reduced-motion` safe. |
| **CommandPalette / Modals** | Use `SPRING_SNAPPY` (`stiffness: 500, damping: 30`) for `SpringPill` tab switches + `var(--glass-2-filter)` on floating surface only. | `backdrop-filter` strictly `var(--glass-1|2|3-filter)`. |
| **Notebook / Graph (Destructive Actions)** | Adopt `microkit.co` hold-to-delete `scaleX` progress bar on secondary delete actions to reduce modal fatigue. | No infinite CSS animations added. |
