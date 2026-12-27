# Design Research — Slice 05: Hero Staging, Comparison Cards & Accessible Primitives

**Sites Studied (Live Fetch + Pattern Extraction):**
1. **Supahero** (`https://supahero.io`) — Above-the-fold hero staging, sticky frosted header (`h-14`), inline visual-text headline lockup.
2. **Pricing Pages** (`https://pricingpages.design`) — Good-Better-Best tier cards, anchored spotlight tier, quantitative comparison matrices.
3. **21st.dev** (`https://21st.dev`) — Modern React/Tailwind polish, Bento grids, keyboard-first `cmdk` palettes, subtle surface depth.
4. **shadcn/ui** (`https://ui.shadcn.com`) — Accessible Radix/Base UI primitives, CSS-variable token architecture, integer weight & focus-ring discipline.

---

## 1. Layout Proportions, Grid Ratios & Hairline Rhythms

- **Sticky Header & Baseline Alignment (`supahero.io`, `ui.shadcn.com`):**
  - `supahero.io` uses a `56px` (`h-14`) sticky header with `bg-white/80 backdrop-blur-md border-b border-[#e0e0e0]` and `max-w-7xl mx-auto` container.
  - `ui.shadcn.com` sets `--header-height: calc(var(--spacing)*14)` (`56px`) on mobile and `lg:[--header-height:calc(var(--spacing)*16)]` (`64px`) on desktop.
  - **Pagewise Alignment:** Keep `--masthead-h: 48px` (solely in `workspace-nav.css`) and align Reader/MarginPanel toolbars to `44px`. Use `1px solid var(--line)` hairlines instead of heavy shadows.
- **Above-the-Fold Hero Staging (`supahero.io`):**
  - `max-w-5xl mx-auto px-4 sm:px-6 pt-16 pb-12` (`64px` top, `48px` bottom) keeps the primary H1, micro-CTA, and product preview frame cleanly above the fold on `1440×900` without vertical bloat.
  - Product preview frames use a `16:9` aspect ratio (`aspect-[16/9]`) with a subtle `1px` outer border and `4px` inner padding (`p-1`) to separate the chrome bar from the viewport.
- **Comparison & Tier Cards (`pricingpages.design`):**
  - **Rule of Three:** 3 self-serve tiers max, with the middle/recommended tier anchored via a `1px` `--line-strong` border + `--elevated` surface lift (no neon glow).
  - **Scannable Feature Cap:** 5–8 core items per card; quantitative values (e.g., `"500 cards/day"`, `"3 min / 10 min"`) replace generic all-checkmark rows.

---

## 2. Typography Craft

- **Display Scale & Tracking (`supahero.io`):**
  - Hero H1: `text-4xl sm:text-5xl lg:text-[60px] font-bold tracking-tight leading-[1.1]` (`-0.025em` to `-0.04em` tracking, `1.04–1.1` line-height).
  - Inline icon/badge lockup: `inline-block w-[1.4em] align-middle` inside the H1 for editorial rhythm without breaking line height.
- **Integer Font Weights (`DESIGN.md` & `ui.shadcn.com`):**
  - Strictly `400 / 500 / 600 / 700` across all UI controls, headings, and metadata. Zero fractional weights (`450`, `550`, `620`).
- **Tabular Numerals (`pricingpages.design`, `21st.dev`):**
  - Apply `font-variant-numeric: tabular-nums lining-nums` on all pricing numbers, page counters, flashcard counts, and keyboard shortcut badges.

---

## 3. Concrete CSS & Motion Recipes (Pagewise-Compliant)

All recipes below obey `src/tests/v5-visual-guards.test.mjs`: zero new npm packages, `backdrop-filter` only via `var(--glass-1|2|3-filter)`, no un-whitelisted `infinite` animations, and integer font weights.

### Recipe A: Hairline Frosted Header (`supahero.io` -> `Landing`, `StudyHome`)
```css
.pw-sticky-bar {
  position: sticky;
  top: 0;
  z-index: 40;
  background: var(--paper);
  backdrop-filter: var(--glass-1-filter);
  -webkit-backdrop-filter: var(--glass-1-filter);
  border-bottom: 1px solid var(--line);
  transition: border-color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
```

### Recipe B: Tactile Control Press & Focus Ring (`ui.shadcn.com` -> `CommandPalette`, `Modals`, `FlowStage`)
```css
.pw-control {
  border-radius: var(--radius-control, 8px);
  border: 1px solid var(--line-strong);
  background: var(--elevated);
  font-weight: 500;
  transition: background-color 140ms cubic-bezier(0.22, 1, 0.36, 1),
              border-color 140ms cubic-bezier(0.22, 1, 0.36, 1),
              transform 110ms cubic-bezier(0.22, 1, 0.36, 1);
}
.pw-control:active:not(:disabled) {
  transform: scale(0.98);
}
.pw-control:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
```

### Recipe C: Anchored Tier / Mode Card (`pricingpages.design` -> `StudyHome`, `FlowStage`, `DailyDigest`)
```css
.pw-tier-card {
  background: var(--paper);
  border: 1px solid var(--line);
  border-radius: var(--radius-card, 12px);
  padding: 20px;
}
.pw-tier-card[data-featured="true"] {
  background: var(--elevated);
  border-color: var(--line-strong);
}
```

### Recipe D: Segmented Toggle / Billing Switch (`pricingpages.design` + `21st.dev` -> `Notebook`, `Flashcards`)
```css
.pw-segmented {
  display: inline-flex;
  padding: 3px;
  gap: 2px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-control, 8px);
}
.pw-segmented-item[aria-selected="true"] {
  background: var(--elevated);
  color: var(--ink);
  font-weight: 600;
  border-radius: calc(var(--radius-control, 8px) - 2px);
}
```

### Recipe E: Fast Exit Transition (`DESIGN.md` §5 -> `Modals`, `CommandPalette`, `FlowStage`)
```css
.pw-panel-exit {
  transition: opacity 120ms cubic-bezier(0.4, 0, 1, 1),
              transform 120ms cubic-bezier(0.4, 0, 1, 1);
}
@media (prefers-reduced-motion: reduce) {
  .pw-control, .pw-sticky-bar, .pw-panel-exit {
    transition: none;
    transform: none;
  }
}
```

---

## 4. Anti-AI-Slop Rules Observed

1. **No Rainbow Gradient Text or Neon Glows:** Top-tier libraries (`ui.shadcn.com`, `supahero.io` header) rely on high-contrast ink (`#141416` / `#F5F5F3`) and `1px` hairlines—never multi-stop gradient text or glowing box-shadows.
2. **No Pill Soup:** Static metadata uses plain typography with `·` separators and `tabular-nums`, reserving `999px` pills strictly for interactive toggles or status dots.
3. **No Double-Bordered Cards:** Never combine `border: 1px solid` with `box-shadow: 0 0 0 1px ...` on the same element.
4. **Accessible Primitives First:** Modals, dropdowns, and command palettes must trap focus, support `Escape` to close, and expose `aria-selected` / `aria-expanded` states (`ui.shadcn.com` pattern).

---

## 5. Direct Pagewise Surface Upgrades

- **Landing & Login:** Use `pt-16 pb-12` hero staging with a `16:9` product preview frame (`1px solid var(--line-strong)`), keeping CTA + preview above the fold on `1440×900`.
- **StudyHome & FlowStage:** Replace generic feature cards with 3-tier/mode cards (`3 min` / `10 min` / `Deep`) using quantitative metadata (`tabular-nums`) and `data-featured="true"` surface elevation.
- **CommandPalette & Modals:** Enforce `120ms --ease-exit` on close, `2px solid var(--accent)` `focus-visible` rings, and `scale(0.98)` tactile press feedback.
- **Reader & MarginPanel:** Keep `.reader-page` completely free of `backdrop-filter` or `filter`; apply `var(--glass-1-filter)` only to floating overlays/popovers.
