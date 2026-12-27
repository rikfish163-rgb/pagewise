# Slice 01 Design Research: Scroll Choreography, DESIGN.md Tokens & Prompt-Grade UI Blocks

**Sites Studied**:
- `https://scrolltide.co` (HTML/CSS inspected)
- `https://designmd.ai` (HTML/CSS inspected)
- `https://kage.design` (HTML/CSS inspected)
- `https://vibeprompts.dev` (Cloudflare-gated; inspected via `search_web` without bypassing challenge)

---

## 1. Layout Proportions, Grid & Rhythm

- **Container & Section Cadence**:
  - `designmd.ai` & `kage.design` use Tailwind `max-w-7xl` / `1160px–1280px` centered containers with generous vertical section breathing room (`clamp(64px, 7vw, 112px)`).
  - `vibeprompts.dev` organizes interfaces into discrete, prompt-grade structural blocks: **Hero**, **Bento Grid**, **Auth Flow**, **Stats/Analytics**, **Pricing/Comparison**, **FAQ**, **Nav**, and **CTA**—each with a single primary focal point per viewport.
- **Zen / Focus Mode Persistence (`kage.design`)**:
  - `kage.design` implements a `data-zen` attribute on `<html>` persisted in `localStorage` (`phx:zen`) alongside theme state, stripping chrome for pure content inspection.
- **Hairline & Radius Discipline**:
  - `designmd.ai` standardizes on `0.5rem` (`8px`, `--radius-lg`), `1rem` (`16px`, `--radius-2xl`), and `1.5rem` (`24px`, `--radius-3xl`) with `1px` structural borders rather than heavy drop shadows.

---

## 2. Typography Craft

- **Three-Voice Font Pairing**:
  - `scrolltide.co`: `Bricolage Grotesque` (display) + `Inter` (UI/body) + `Space Mono` (code/metadata).
  - `designmd.ai`: `General Sans` (display) + `DM Sans` (body) + `JetBrains Mono` (code/tokens).
  - `kage.design`: `Atkinson Hyperlegible Next` (high-legibility UI) + `PT Serif` (editorial) + `Geist` / `Geist Pixel` (technical accent).
- **Pagewise Alignment**:
  - Matches Pagewise's existing `--font-sans` / `--font-serif` / `--font-code` (`JetBrains Mono`) triad. Enforce **integer weights `400 / 500 / 600 / 700` only** and `font-variant-numeric: tabular-nums lining-nums` on all counters, page numbers, and shortcut badges.

---

## 3. Concrete CSS & Motion Recipes

1. **Expo-Out Panel & Drawer Entrance (`designmd.ai`)**:
   - Curve: `cubic-bezier(0.16, 1, 0.3, 1)` (fast initial velocity, long smooth settle) for slide-over panels, command palettes, and modals.
2. **Astro-Style View Swap (`designmd.ai`)**:
   - `180ms cubic-bezier(0.76, 0, 0.24, 1)` cross-fade/swap for route or mode transitions—snappy enough to feel instant without jarring cuts.
3. **Tactile Spring Overshoot (`kage.design`)**:
   - Curve: `cubic-bezier(0.34, 1.4, 0.64, 1)` (or `1.56` for micro-toggles/switches) at `160ms–220ms` for interactive pills, checkboxes, and action chips; pair with `cubic-bezier(0.4, 0, 1, 1)` (`110ms–140ms`) for exits.
4. **Snappy Quint-Out Hover/Focus (`kage.design`)**:
   - Curve: `cubic-bezier(0.23, 1, 0.32, 1)` for card border/surface transitions and button press recovery.
5. **Pre-Paint Theme & Zen Boot (`designmd.ai` / `kage.design`)**:
   - Inline `<head>` script reads `localStorage` before first paint to set `data-theme` / `data-zen` on `<html>`, eliminating FOUC on theme/focus mode switches.

---

## 4. Anti-AI-Slop Rules Observed

- **Single-File Token Truth (`designmd.ai`)**: Never invent ad-hoc hex colors, arbitrary radii, or magic spacing numbers; bind every surface/border/text to semantic tokens.
- **Zero Decorative Chrome**: `designmd.ai` and `kage.design` rely on typography scale, `1px` hairlines, and whitespace—no aurora gradients, no glowing neon borders, no floating decorative particles.
- **Modular Block Clarity (`vibeprompts.dev`)**: Each UI section serves one clear job (e.g., Auth, Bento, Stats) without nested card-in-card boxes or pill-soup metadata.

---

## 5. Direct Actionable Upgrades for Pagewise

All upgrades respect `DESIGN.md` and `src/tests/v5-visual-guards.test.mjs` (zero new npm packages, `backdrop-filter` only `var(--glass-1|2|3-filter)`, integer weights `400/500/600/700`, `.reader-page` untouched):

1. **CommandPalette & Modals**: Apply `180ms cubic-bezier(0.16, 1, 0.3, 1)` entrance and `120ms cubic-bezier(0.4, 0, 1, 1)` exit; use `var(--glass-2-filter)` only on floating overlays.
2. **Landing & Login**: Adopt `vibeprompts.dev`-style single-focus block cadence (Hero -> 12-col Bento -> Live Specimen -> CTA) with `1px solid var(--line)` hairlines and `clamp(72px, 8vw, 112px)` section rhythm.
3. **Reader & MarginPanel**: Mirror `kage.design`'s `data-zen` pattern for distraction-free reading toggle, keeping `.reader-page` free of any `filter`/`backdrop-filter`/`mix-blend-mode`.
4. **Flashcards & FlowStage**: Use `cubic-bezier(0.34, 1.4, 0.64, 1)` (`180ms`) for tactile rating/flip feedback and `tabular-nums` on card counters and timers.
5. **StudyHome & Notebook**: Replace any nested card borders with `1px solid var(--line)` + surface step (`--surface` -> `--paper` -> `--elevated`) and `cubic-bezier(0.23, 1, 0.32, 1)` hover transitions.
