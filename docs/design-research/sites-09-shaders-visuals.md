# Sites 09 — Shaders, Optical Depth & Bespoke Editorial SVG/3D Spot Illustrations

**Studied Sites:**
- **The Book of Shaders** (`https://thebookofshaders.com`) — GLSL shaping functions (`smoothstep`, `step`), distance fields, specular/rim falloff math.
- **Three.js Journey** (`https://threejs-journey.com`) — Custom directional/ambient/point lighting math, Fresnel/normal dot-product shading, refractive glass & HTML/CSS layering.
- **Kitbitz** (`https://kitbitz.art`) — CC0 hand-drawn vector kits with unified light direction, consistent shadow tokens, and modular SVG composition.
- **3dicons** (`https://3dicons.co`) — CC0 clay/matte 3D icon system, 3-angle orthographic/isometric consistency, soft studio lighting without harsh neon.

---

## 1. Layout Proportions, Grid & Visual Hierarchy

- **3D/Shader Canvas Layering (Three.js Journey):** Full-bleed background/stage uses `position: fixed; inset: 0; pointer-events: none` behind HTML/CSS UI, keeping interactive controls on crisp 2D planes.
- **Spot Illustration Framing (Kitbitz / 3dicons):** Empty states and cold-start illustrations sit centered in a `120px–160px` (`w-32 h-32` to `w-40 h-40`) bounding box with `24px–32px` breathing room above the `16px` title (`font-weight: 600`) and `13px–14px` muted subtitle.
- **Unified Light Direction:** All SVG/3D-shaded spot illustrations share a single top-left key light (`-45deg` / `x1="0%" y1="0%" x2="100%" y2="100%"`) and soft bottom-right cast shadow, matching Pagewise's `--shadow-1`/`--shadow-2` elevation direction.

---

## 2. Typography & Editorial Craft

- **Integer Weights Only:** `400` (body/captions), `500` (UI labels), `600` (empty-state headings, `letter-spacing: -0.02em`), `700` (hero/milestone numbers).
- **Tabular Numerals:** Milestone counters, study streaks, and shader/coordinate readouts use `font-variant-numeric: tabular-nums lining-nums` with `--font-code`.
- **No Text Inside Illustrations:** Keep spot SVGs purely visual; place all copy in semantic HTML below the SVG so dark mode, i18n, and screen readers work natively.

---

## 3. Concrete CSS & Motion Recipes (Zero New Packages)

### Recipe 1: Hermite `smoothstep` CSS Easing & Falloff (`thebookofshaders.com`)
GLSL `smoothstep(0, 1, t) = t²(3 - 2t)` has zero derivative at both endpoints (`t=0` and `t=1`). Approximate it in CSS for calm, non-bouncing optical transitions:
```css
:root {
  --ease-smoothstep: cubic-bezier(0.45, 0.05, 0.55, 0.95);
  --ease-out-cubic: cubic-bezier(0.22, 1, 0.36, 1);
}
```
Use `--ease-smoothstep` for opacity/illumination fades (e.g., `180ms var(--ease-smoothstep)`) and `--ease-out-cubic` for spatial slides.

### Recipe 2: Optical Rim-Light & Specular Border (`threejs-journey.com`)
Simulate Fresnel rim lighting on floating glass panels (CommandPalette, Modals, FlowStage) without extra DOM wrappers:
```css
.pw-optical-surface {
  backdrop-filter: var(--glass-2-filter);
  border: 1px solid var(--line-strong);
  box-shadow:
    inset 0 1px 0 0 rgba(255, 255, 255, 0.14),
    var(--shadow-2);
}
```
*(In dark mode, `rgba(255, 255, 255, 0.08)` top-edge specular highlight; never stack `0 0 0 1px` with `border: 1px solid`.)*

### Recipe 3: Inline Clay/Editorial 3D-Shaded Spot SVG (`3dicons.co` + `kitbitz.art`)
Craft lightweight (`< 2KB`) inline SVGs for empty states (Notebook, Graph, Flashcards, StudyHome cold-start) using 3-stop linear gradients + `feDropShadow` or layered `<ellipse>` ground shadows—zero external PNG/CDN downloads:
```html
<svg width="128" height="128" viewBox="0 0 128 128" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="pw-clay-paper" x1="16" y1="12" x2="112" y2="116" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="var(--elevated)" />
      <stop offset="100%" stop-color="var(--desk)" />
    </linearGradient>
    <linearGradient id="pw-clay-accent" x1="32" y1="24" x2="96" y2="104" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="var(--lumen-cool-ink)" stop-opacity="0.28" />
      <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.12" />
    </linearGradient>
  </defs>
  <!-- Grounded soft contact shadow -->
  <ellipse cx="64" cy="108" rx="34" ry="6" fill="var(--ink)" fill-opacity="0.06" />
  <!-- Editorial card/page silhouette -->
  <rect x="28" y="20" width="72" height="84" rx="10" fill="url(#pw-clay-paper)" stroke="var(--line-strong)" stroke-width="1.25" />
  <rect x="38" y="34" width="52" height="10" rx="4" fill="url(#pw-clay-accent)" />
</svg>
```
Because it references CSS custom properties (`var(--elevated)`, `var(--desk)`, `var(--line-strong)`), it adapts automatically across all 4 Pagewise themes.

### Recipe 4: Distance-Field Radial Focus Halo (`thebookofshaders.com`)
Simulate a soft GPU distance-field spotlight behind cold-start/milestone cards using a single CSS `radial-gradient` (zero canvas/WebGL overhead):
```css
.pw-milestone-stage {
  background-image: radial-gradient(
    240px circle at 50% 32%,
    color-mix(in srgb, var(--accent) 8%, transparent),
    transparent 70%
  );
}
```

### Recipe 5: Tactile Press & Reduced-Motion Guard
```css
.pw-spot-action {
  transition: transform 140ms var(--ease-out-cubic), background-color 140ms var(--ease-smoothstep);
}
.pw-spot-action:active {
  transform: scale(0.98);
}
@media (prefers-reduced-motion: reduce) {
  .pw-spot-action { transition: none; }
  .pw-spot-action:active { transform: none; }
}
```

---

## 4. Anti-AI-Slop Rules Observed

1. **No Rainbow/Aurora Blobs:** `thebookofshaders.com` and `3dicons.co` clay styles prove that monochrome/2-tone lighting with accurate value contrast looks far more premium than 4-color neon gradients.
2. **No Infinite Floating Bobbing:** Avoid `infinite` keyframe bobbing on empty-state illustrations (respects Pagewise's 8-item infinite animation whitelist and keeps reading calm).
3. **No Heavy WebGL on Content Surfaces:** Never mount a Three.js canvas behind `.reader-page` or `MarginPanel`; reserve optical depth for CSS `var(--glass-2-filter)` and inline SVG gradients.

---

## 5. Pagewise Surface Mapping

| Surface | Upgrade |
|---|---|
| **StudyHome / Notebook / Graph (Empty States)** | Replace generic Lucide-only placeholders with Recipe 3 inline 3D-shaded editorial SVGs (`128×128`) + Recipe 4 radial halo. |
| **FlowStage / Flashcards (Milestones)** | Apply Recipe 1 (`--ease-smoothstep`) for card illumination/reveal and Recipe 4 radial focus behind completion metrics. |
| **CommandPalette / Modals** | Apply Recipe 2 (`inset 0 1px 0` specular top border + `var(--glass-2-filter)`) for crisp optical depth. |
| **Landing / Login** | Use Recipe 3 modular SVG specimens with unified `-45deg` top-left key light instead of external paid illustrations. |
