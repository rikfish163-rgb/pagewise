# Sites 04: Navigation, Footer & CTA Craft Brief

> **Sources studied (live HTML/CSS + search verification):**
> - [The Component Gallery](https://component.gallery) — Cross-system component ergonomics (60 components, 91+ design systems)
> - [Navbar Gallery](https://navbar.gallery) — 48px hairline navbars, scroll morph, view transitions
> - [Footer Design](https://footer.design) — Typographic & architectural dark/grid footers
> - [CTA Gallery](https://cta.gallery) — High-contrast single-focus conversion blocks

---

## 1. Layout Proportions, Grid Ratios & Hairline Rhythms

- **1px Subgrid Hairlines (`component.gallery`)**: Uses `grid-cols-subgrid` with `gap-px` (`1px`) over a contrasting background surface so borders never double up (`border: 1px` collision eliminated).
- **48px Compact App Navbar (`navbar.gallery`)**: SaaS/workspace navbars lock to `48px` height (`py-2` on 4px/8px grid) with 3-zone anatomy: Left brand anchor, Center-left primary links (`gap: 24px`), Right utility + single high-contrast CTA.
- **Architectural Multi-Column Footer (`footer.design`)**: 4–7 column CSS Grid (`1fr` index columns + `2fr` brand/newsletter lead), separated by `1px solid rgba(255,255,255,0.1)` hairlines. Avoids generic 3-column symmetry.
- **Inverse High-Contrast CTA Block (`cta.gallery`)**: Breaks page flow by inverting surface polarity (light page -> `#161618` dark block, or dark page -> `#FCFBF9` paper block) with generous `clamp(64px, 7vw, 96px)` vertical padding and a single focal action.

---

## 2. Typography Craft

- **Weight & Contrast**: Integer weights only (`400 / 500 / 600 / 700`). Headings use tight negative tracking (`-0.03em` to `-0.04em`), while micro-labels/column headers in footers use uppercase `11.5px–12px` with expanded tracking (`+0.05em`) and `tabular-nums`.
- **Dimmed Dark-Mode Hierarchy (`footer.design`)**: Never pure `#FFFFFF` on `#000000` for body/secondary links. Primary links use `#F5F5F3` (`--ink`), secondary links use `#9A9AA6` (`--muted`), preventing halation.
- **Outcome-Driven Microcopy (`cta.gallery`)**: Primary CTA labels state the concrete outcome + friction-reducing subtext (`12px`, `--muted`) directly below, rather than generic "Get Started".

---

## 3. Concrete CSS & Motion Recipes

1. **Hairline Scroll-Morph Navbar (`navbar.gallery`)**:
   - Base: `height: var(--masthead-h)` (`48px`), `border-bottom: 1px solid transparent`, `transition: background-color 180ms cubic-bezier(0.22, 0.61, 0.36, 1), border-color 180ms cubic-bezier(0.22, 0.61, 0.36, 1)`.
   - Scrolled (`[data-scrolled="true"]`): `background: var(--glass-2-bg)`, `backdrop-filter: var(--glass-2-filter)`, `border-bottom-color: var(--line)`.
   - `view-transition-name: hdr` keeps the navbar pinned across route transitions.
2. **1px Subgrid Cell Matrix (`component.gallery`)**:
   - Parent: `display: grid; gap: 1px; background: var(--line);`
   - Children: `background: var(--paper);` — eliminates double-border seams and `0 0 0 1px` shadow hacks.
3. **Tactile Press & Focus-Visible (`navbar.gallery` / `cta.gallery`)**:
   - Hover: `transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), background-color 140ms ease;`
   - Active press: `transform: scale(0.98);` (no hover bounce/translateY).
   - Focus: `outline: 2px solid var(--accent); outline-offset: 2px;`
4. **Architectural Footer Wordmark & Status Anchor (`footer.design`)**:
   - Oversized brand wordmark or tight 2-line editorial colophon at bottom, paired with `tabular-nums` version/status metadata (`6px` dot + `·` separator, zero pill wrappers).
5. **Single-Focus Inverse CTA (`cta.gallery`)**:
   - One primary `--primary-fill` button; any secondary action demoted to a plain text link (`--ink-secondary`), preserving 100% visual gravity on the primary action.

---

## 4. Anti-AI-Slop Rules Observed

- **No Pill Soup**: Static metadata, keyboard shortcuts, and footer tags use `·` separators and `tabular-nums` typography—never rounded pill badges.
- **No Double Borders**: Never stack `border: 1px solid` with `box-shadow: 0 0 0 1px`.
- **No Hover Bounce**: Top-tier navbars and CTAs never `translateY(-2px)` on hover; they use subtle surface/ink shifts and `scale(0.98)` on `:active`.
- **No Equal-Weight Dual CTAs**: Never place two filled buttons side-by-side in a CTA block.

---

## 5. Direct Actionable Upgrades for Pagewise Surfaces

| Pagewise Surface | Concrete Upgrade | Invariant Check |
|---|---|---|
| **Landing / Navbar** | Enforce `48px` (`--masthead-h`) hairline scroll-morph using `var(--glass-2-filter)` + `border-bottom: 1px solid var(--line)` on scroll; `view-transition-name: hdr`. | `--masthead-h` defined only in `workspace-nav.css`; `backdrop-filter` uses `var(--glass-2-filter)`. |
| **Landing / Footer** | Replace generic footer with 5-column architectural grid (`1px` `--line` dividers, `#F5F5F3`/`#9A9AA6` dark hierarchy, `tabular-nums` colophon). | Integer weights `400/500/600/700` only; no pill soup. |
| **Landing / Bottom CTA** | Convert bottom CTA to an inverse high-contrast block (`--primary-fill` single action + muted friction-reducing subtext, zero secondary filled button). | Uses semantic tokens only; no raw hex overrides. |
| **StudyHome / Bento** | Use `gap: 1px; background: var(--line)` subgrid technique for stat/course matrices to eliminate double-border seams. | Zero `0 0 0 1px` shadow + border stacking. |
| **Reader / MarginPanel** | Keep `.reader-page` 100% filter-free; apply `140ms cubic-bezier(0.22, 1, 0.36, 1)` tactile `scale(0.98)` press on toolbar actions. | `.reader-page` red line intact; no new npm packages. |
