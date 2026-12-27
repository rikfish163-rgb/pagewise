# Slice 06: Primitives & Micro-CSS (`ui.aceternity.com`, `magicui.design`, `motion-primitives.com`, `uiverse.io`)

> **Filter applied**: Stripped out all gaudy neon/rainbow gradients, multi-layer glow halos, and decorative particles. Extracted **only** restrained border-beam/spotlight focus, crisp text-morph/sliding-pill primitives, and tactile button/input/toggle micro-CSS compatible with Pagewise's *Editorial Swiss Atelier* system (`DESIGN.md` + `v5-visual-guards.test.mjs`).

---

## 1. Layout Proportions, Hairlines & Geometry
- **Restrained Container Framing (Aceternity / Magic UI)**:
  - Use `1px solid var(--line)` as the default card/control boundary; reserve `1px solid var(--line-strong)` for active/focused states.
  - Avoid stacking `border` + `0 0 0 1px` shadow rings.
- **Segmented Control / Pill Geometry (Motion Primitives)**:
  - Outer track: `padding: 4px`, `border-radius: var(--radius-control)` (`6px–8px`) or `999px` only for compact pill groups; inner active indicator matches `inset: 0` with `border-radius: inherit`.
- **Toggle Track Proportions (Uiverse)**:
  - Compact 48×26px (or scaled 38×22px for dense toolbars) with `3px` inner gutter and `20px` (or `16px`) thumb.

## 2. Typography Craft
- **Layout-ID Text Morphing (Motion Primitives)**:
  - When morphing a label between trigger and popover/dialog (`layoutId`), keep `font-size`, `font-weight` (strictly `400/500/600/700`), and `letter-spacing` identical between source and target to prevent mid-flight text-wrap jitter.
  - Pair with `layout="position"` so text translates cleanly without scaling distortion.

## 3. Concrete CSS & Motion Recipes (Zero New npm Packages)

### Recipe 1: Restrained Border-Beam Focus (Magic UI / Aceternity)
- **Source**: Magic UI `BorderBeam` (`duration: 6s`, `borderWidth: 1`, `size: 50`) & Aceternity `MovingBorder`, stripped of `#ffaa40 -> #9c40ff` neon.
- **Pagewise Adaptation**: Use CSS `offset-path` / `conic-gradient` masked to `1px` border with `var(--accent)` (`#1C54B2` / `#5C92F5`) at `35%` opacity, triggered **only on `:focus-within` or active processing**, never idle infinite loops on static cards (respects the 8-item `infinite` whitelist).
```css
@keyframes pw-beam-trace {
  0% { offset-distance: 0%; }
  100% { offset-distance: 100%; }
}
/* Triggered on active/focus-within only, or mapped to existing pw-light-rail */
```

### Recipe 2: Tactile Sliding-Pill Spring (Motion Primitives `AnimatedBackground`)
- **Source**: Motion Primitives `layoutId="sliding-pill"` with `type: 'spring'`.
- **Pagewise Parameters**: `stiffness: 400–460`, `damping: 35–36`, `mass: 0.7` (matches `SPRING_SNAPPY` in `DESIGN.md`).
- **Exit Discipline**: Never inherit long-tail springs on unmount; use `--ease-exit: cubic-bezier(0.4, 0, 1, 1)` at `110ms–140ms`.

### Recipe 3: Accessible Minimalist Toggle Switch (Uiverse)
- **Source**: Uiverse pure-CSS toggle with hidden native `<input type="checkbox">` (`opacity: 0; width: 0; height: 0`).
- **CSS**:
```css
.pw-toggle-track {
  background: var(--line-strong);
  transition: background-color 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}
.pw-toggle-thumb {
  background: var(--elevated);
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
  transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}
.pw-toggle-input:checked + .pw-toggle-track { background: var(--primary-fill); }
.pw-toggle-input:checked + .pw-toggle-track .pw-toggle-thumb { transform: translateX(22px); }
.pw-toggle-input:focus-visible + .pw-toggle-track { outline: 2px solid var(--accent); outline-offset: 2px; }
```

### Recipe 4: Subtle Spotlight / Radial Focus (Aceternity `Spotlight`)
- **Source**: Aceternity cursor-tracking radial spotlight, stripped of dramatic dark-mode cone glow.
- **Pagewise Adaptation**: 1-layer radial gradient (`radial-gradient(240px circle at var(--x) var(--y), rgba(28,84,178,0.06), transparent 70%)`) on **CommandPalette** or **Landing** hero showcase only—never on `.reader-page` or dense list items.

### Recipe 5: Tactile Button & Input Micro-Press (Uiverse / Motion Primitives)
- **Press**: `transform: scale(0.98)` on `:active` with `transition: transform 90ms cubic-bezier(0.4, 0, 1, 1)`.
- **Input Focus**: Single `border-color: var(--accent)` transition (`150ms cubic-bezier(0.22, 1, 0.36, 1)`) without outer shadow-ring stacking.

## 4. Anti-AI-Slop Rules Observed
- **No Neon/Rainbow Borders**: Reject default `#ffaa40` / `#9c40ff` border beams and multi-stop aurora gradients.
- **No Idle Infinite Loops**: Static cards must not run continuous border-beam or spotlight animations.
- **No Pill Soup**: Keep `999px` radius strictly for toggles/dots; use `6px–8px` (`--radius-control`) for segmented tabs and buttons.
- **Reduced Motion**: Zero out transforms and durations under `@media (prefers-reduced-motion: reduce)`.

## 5. Direct Actionable Upgrades for Pagewise Surfaces
| Surface | Upgrade | Guard Compliance |
|---|---|---|
| **CommandPalette / Modals** | Apply `layoutId` text/container morph (`stiffness: 400, damping: 35`) + `120ms` `--ease-exit` on close; subtle `6%` `--accent` radial hover on active command row. | Uses `var(--glass-2-filter)` only; zero new npm packages. |
| **FlowStage / Flashcards** | Use `SPRING_SNAPPY` (`460/36`) sliding pill for mode/filter tabs; `scale(0.98)` `90ms` tactile press on `1–4` rating keys. | Integer weights `400/500/600`; no `infinite` animation. |
| **MarginPanel / Notebook** | Replace raw checkboxes with Uiverse-style accessible CSS toggle (`cubic-bezier(0.4, 0, 0.2, 1)`, `var(--primary-fill)`). | Preserves `nb-editor`, `composer`, `hl-inspector`; `.reader-page` untouched. |
| **Landing / Login** | Single-pass `pw-beam-trace` on primary CTA `:focus-within` using `var(--accent)` hairline. | Zero neon; respects 8-item `infinite` whitelist. |
