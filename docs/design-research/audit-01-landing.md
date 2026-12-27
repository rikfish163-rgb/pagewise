# Audit 01 — Landing Page (`LandingPage.tsx` & `landing-page.module.css`)

**Auditor**: `audit-s-1` (Ruthless Product & Visual Craft Auditor)  
**Scope**: `src/components/LandingPage.tsx` (1614 lines), `src/components/landing-page.module.css` (3057 lines)  
**Benchmark Standard**: `DESIGN.md` (Editorial Swiss Atelier: Linear / Readwise Reader / Heptabase) + 40-site craft standard  
**Target Viewports**: Desktop 1440×900 (Light Stone / Pure White / Dark Ink / Pure OLED), Tablet 780–980px, Mobile 390×844  
**Constraint Check**: Zero new npm dependencies; `src/` untouched; 100% compliance with all 6 `src/tests/v5-visual-guards.test.mjs` invariants.

---

## Hard Invariant Baseline Check

| # | Guard (`v5-visual-guards.test.mjs`) | Current Status | Notes for Fixes |
|---|---|---|---|
| 1 | `backdrop-filter` tokenized to `var(--glass-1\|2\|3-filter)` | PASS | `landing-page.module.css:66-67` uses `var(--glass-1-filter)`. No literal blur or `@supports` added. |
| 2 | CSS `infinite` restricted to 8-item whitelist | PASS | Only `landing-haze-drift` is used (`:412, :422, :431`). Framer Motion `repeat: Infinity` flagged below for culling. |
| 3 | `.reader-page` red line | PASS | Not applicable on landing page. |
| 4 | `stroke`/`border`/`outline` use `--lumen-*-ink` | PASS | All fixes below strictly use `--lumen-*-ink` for lines, borders, and strokes. |
| 5 | Focus telemetry class names (`composer`, etc.) | PASS | `composer` preserved at `LandingPage.tsx:991`. |
| 6 | `--masthead-h` centralized in `workspace-nav.css` | PASS | No `--masthead-h` assignment in `landing-page.module.css`. |

---

## P1 — High-Impact Polish, Motion, Parity & Mobile Defects

### P1-01 | Eliminate perpetual Framer Motion bobbing & dot pulsing in Hero
- **Location**: `src/components/LandingPage.tsx:504-508`, `src/components/LandingPage.tsx:644-647`
- **What feels unpolished / static / janky**: The 7 waveform `<m.circle>` dots pulse continuously (`repeat: Infinity, duration: 2.4`), and `.heroReviewBadge` floats endlessly up/down (`y: [0, -5, 0], repeat: Infinity, duration: 4.4`). It bypasses the CSS infinite-animation spirit, violates `DESIGN.md §5` ("剔除……无目的悬停弹跳"), creates a moving click target on a CTA button, and reads as generic SaaS template flair.
- **Exact fix**:
  1. Replace the `repeat: Infinity` on `<m.circle>` (`LandingPage.tsx:504-508`) with a single crisp mount stagger:
     `initial={allowMotion && !reduced ? { opacity: 0, scale: 0.6 } : false}` / `animate={{ opacity: 1, scale: 1 }}` / `transition={{ duration: 0.28, delay: 0.25 + idx * 0.05, ease: EASE_GALLERY }}`.
  2. Remove `animate`/`transition` `repeat: Infinity` from `.heroReviewBadge` (`LandingPage.tsx:644-647`). Give it a crisp static hover elevation in CSS (`transition: transform 180ms var(--ease), border-color 180ms var(--ease);` + `:hover { transform: translateY(-2px); border-color: var(--lumen-aurora-ink); }` + `:active { transform: scale(0.985); }`).

### P1-02 | Calibrate Hero 3D tilt angle & decouple hover tracking from CSS transition lag
- **Location**: `src/components/LandingPage.tsx:177-199`, `src/components/landing-page.module.css:541-565`
- **What feels unpolished / static / janky**: `handleTheaterMove` applies up to `±9deg` X (`* 18`) and `±10deg` Y (`* 20`) directly on every `pointermove` without `rAF` throttling, while `.heroTheaterWindow` permanently applies `transition: transform 220ms var(--ease)`. That makes the window rubber-band awkwardly behind fast cursor sweeps instead of tracking with optical precision.
- **Exact fix**:
  1. Throttle `handleTheaterMove` with `requestAnimationFrame` (matching `heroRef` at `LandingPage.tsx:241-260`), dial tilt down to restrained gallery angles (`-(ny - 0.5) * 13` deg X, `(nx - 0.5) * 15` deg Y, i.e. ±6.5°/±7.5°).
  2. Toggle `node.dataset.tilting = 'true'` on `pointerenter`/`pointermove` and `'false'` on `pointerleave`. In CSS, set `transition: transform 60ms linear` while `[data-tilting="true"]` and `transition: transform 320ms var(--ease)` on leave so tilt tracks crisply and settles softly.
  3. Add `transform-style: preserve-3d;` on `.heroTheaterWindow` and reset `--sheen-x: 50%; --sheen-y: 50%;` on leave.

### P1-03 | Add `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard navigation & roving `tabIndex` to all tablists/radiogroups
- **Location**: `src/components/LandingPage.tsx:427-446` (Hero 3-mode tablist), `LandingPage.tsx:1362-1384` (Bento 5 model switcher), `LandingPage.tsx:1417-1438` (Bento 6 surface radiogroup)
- **What feels unpolished / static / janky**: All three widgets expose ARIA `role="tablist"` / `role="radiogroup"`, yet ignore arrow keys and let every inactive tab stay in the Tab order. Linear-grade keyboard feel requires immediate arrow-key traversal with focus transfer.
- **Exact fix**:
  1. Add a tiny local helper inside `LandingPage.tsx` (zero deps):
     ```ts
     function handleRovingKeyDown<T extends string>(
       e: React.KeyboardEvent,
       items: readonly T[],
       current: T,
       onSelect: (next: T) => void,
     ) {
       const idx = items.indexOf(current);
       if (idx < 0) return;
       let nextIdx = idx;
       if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIdx = (idx + 1) % items.length;
       else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIdx = (idx - 1 + items.length) % items.length;
       else if (e.key === 'Home') nextIdx = 0;
       else if (e.key === 'End') nextIdx = items.length - 1;
       else return;
       e.preventDefault();
       onSelect(items[nextIdx]);
       const buttons = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"],[role="radio"]');
       buttons?.[nextIdx]?.focus();
     }
     ```
  2. Set `tabIndex={selected ? 0 : -1}` and `onKeyDown={...}` on each tab/radio button, and pair `aria-controls` / `role="tabpanel"` on the Hero specimen body and Bento 5 status box.

### P1-04 | Fix exit curve (`120ms --ease-exit`) on `AnimatePresence mode="wait"` swaps
- **Location**: `src/components/LandingPage.tsx:167-169`, `src/components/LandingPage.tsx:464`, `LandingPage.tsx:941`
- **What feels unpolished / static / janky**: `fastSwapTransition` applies `EASE_GALLERY` (`cubic-bezier(0.22, 1, 0.36, 1)`) at `160ms` to **both** enter and exit in the Hero specimen switcher. In `#preview`, the explanation `exit` omits an accelerating exit curve and its enter uses `SPRING_SNAPPY` on `y: 6`. This violates `DESIGN.md §5` (`--ease-exit: cubic-bezier(0.4, 0, 1, 1)`, `110ms–140ms`).
- **Exact fix**:
  1. Define `const EASE_EXIT = [0.4, 0, 1, 1] as const;` in `LandingPage.tsx`.
  2. Use `exit={reduced ? { opacity: 0 } : { opacity: 0, y: -3, transition: { duration: 0.12, ease: EASE_EXIT } }}` on both the Hero specimen `<m.div>` (`:464`, `:530`, `:590`) and the `#preview` explanation `<m.div>` (`:941`).
  3. Switch the `#preview` explanation enter transition from `SPRING_SNAPPY` to `{ duration: 0.18, ease: EASE_GALLERY }` to eliminate slight bounce on rapid prompt clicks.

### P1-05 | Fix `#preview` flashcard front-face vertical stretch & conditional rating jump
- **Location**: `src/components/LandingPage.tsx:969-1035`, `src/components/landing-page.module.css:1566-1595`
- **What feels unpolished / static / janky**: `.demoFlipInner` stacks both faces via `grid-area: 1 / 1`. The longer back face (answer paragraph + rating row + conditional `.demoRatingNote` schedule track) stretches the front face to its full height even pre-flip, leaving awkward empty space below the question and causing a jarring vertical jump when the user clicks "还没稳"/"拿下了".
- **Exact fix**:
  1. Give `.demoFlipFace` a crisp card border (`border: 1px solid var(--line);`) so the card reads as tactile solid paper inside `--surface`.
  2. Set `display: flex; flex-direction: column; justify-content: space-between; min-height: 152px;` on `.demoFlipFace` and add subtle meta index (`Q / 01` on front, `A / P.01` on back) to balance both faces visually.
  3. Wrap `.demoRatingNote` in `AnimatePresence` with `initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.14, ease: EASE_GALLERY }}` so the schedule bar reveals smoothly instead of snapping in.

### P1-06 | Restore Dark / Pure-Black OLED parity for hardcoded light surfaces in `#preview` & Hero
- **Location**: `src/components/landing-page.module.css:674-682` (`.heroMiniPaper`), `:1195-1266` (`.cropSelection`, `.cropToolbar`), `:1295-1345` (`.theoremButton`, `.demoNoteToast`), `:2089-2100` (`.bentoCropPaper`)
- **What feels unpolished / static / janky**: Hardcoded `#ffffff`, `#f8f9fb`, `#f4f7fc`, `#fafaf9`, and `#ecfdf5` / `#146348` glare harshly inside Dark Ink (`#0d0d0f`) and Pure OLED (`#000000`) modes. In particular, `.demoNoteToast` renders as a bright mint-green pill on black.
- **Exact fix**:
  1. Replace `.demoNoteToast` colors with semantic tokens:
     `background: color-mix(in srgb, var(--lumen-aurora) 14%, var(--paper)); color: var(--lumen-aurora-ink); border: 1px solid color-mix(in srgb, var(--lumen-aurora-ink) 32%, var(--line));`.
  2. Add `:global([data-theme="dark"])` overrides toning down simulated paper sheets from harsh `#ffffff` to warm matte reading paper (`background: #1a1a1f; color: #ececef; border-color: var(--line-strong);`) for `.heroMiniPaper`, `.bentoCropPaper`, `.cropSelection`, `.cropToolbar`, and `.theoremButton`, or bind them cleanly to `--paper` / `--elevated` while keeping `.previewPage` gently dimmed (`filter: brightness(0.92)` is forbidden only on `.reader-page`, or even better pure color tokens). Using pure semantic CSS custom properties keeps zero filters and crisp contrast ≥ 7:1.

### P1-07 | Fix Bento 2 interactive graph node overlap, truncation & SVG line drift on Mobile 390px / Tablet
- **Location**: `src/components/LandingPage.tsx:1169-1215`, `src/components/landing-page.module.css:2185-2258`, `:2978-3005`
- **What feels unpolished / static / janky**: `.bentoGraphNode` uses absolute percentages (`left: 25% / 76%, top: 27%`) while the SVG `viewBox="0 0 280 132"` has fixed aspect scaling. At 390px or 2-column tablet (~360px wide), English labels (`"Fourier spectrum"`, `"Anti-aliasing filter"`) collide or truncate to `"Fourier s..."` and `"Anti-alia..."`, and the SVG line endpoints detach from the button centers.
- **Exact fix**:
  1. Match the CSS node percentage coordinates strictly to the SVG line coordinates:
     - `graphNodeLeft`: `left: 22.85%; top: 27.27%;` (`64/280`, `36/132`)
     - `graphNodeCenter`: `left: 50%; top: 66.67%;` (`140/280`, `88/132`)
     - `graphNodeRight`: `left: 77.85%; top: 27.27%;` (`218/280`, `36/132`)
  2. Set `preserveAspectRatio="none"` on `.bentoGraphSvg` OR add clean `width: 100%; height: 100%;` with matching percentages so edges always terminate dead-center on every node regardless of card width.
  3. On `@media (max-width: 480px)`, allow `.bentoGraphNode` to wrap cleanly onto 2 compact lines (`white-space: normal; text-align: center; line-height: 1.2; max-width: 44%; padding: 5px 7px;`) instead of ellipsizing mid-word.

### P1-08 | Raise mobile coarse-pointer tap targets to ≥ 44px & prevent `.cropToolbar` clipping at 390px
- **Location**: `src/components/landing-page.module.css:173-178`, `:623`, `:1252-1285`, `:1538`, `:1602`, `:1720`, `:2515`, `:2623`
- **What feels unpolished / static / janky**: Only `.navLink` and `.navCta` get bumped to `min-height: 44px` on mobile coarse pointers. Interactive specimen buttons — `.heroModeTab` (`30px`), `.cropToolbarBtn` (`~22px`), `.demoFlipBtn` (`~26px`), `.demoRatingBtn` (`~26px`), `.composerSend` (`30×30px`), `.bentoSegBtn` (`32px`), and `.bentoSwatchBtn` (`~28px`) — are hard to tap accurately on 390px touch screens. Additionally `.cropToolbar` (`width: max-content; max-width: calc(100% + 12px)`) can crowd the dashed crop handles on 390px in English.
- **Exact fix**:
  1. Add a shared `@media (pointer: coarse)` block raising `.heroModeTab`, `.demoFlipBtn`, `.demoRatingBtn`, `.bentoSegBtn`, `.bentoSwatchBtn`, `.cropToolbarBtn` to `min-height: 40px–44px` (with `min-width: 40px` on `.composerSend`).
  2. On `@media (max-width: 440px)`, convert `.cropToolbar` to `position: relative; left: 0; transform: none; margin: 10px auto -6px; justify-content: center; flex-wrap: wrap; max-width: 100%;` so it never overflows or covers crop corner handles.

### P1-09 | Fix missing focus ring on demo `.composer` input & empty-submit affordance
- **Location**: `src/components/LandingPage.tsx:991-1017`, `src/components/landing-page.module.css:1708-1735`
- **What feels unpolished / static / janky**: `.composerInput:focus { outline: none; }` suppresses the native focus ring, while parent `.composer` has no `:focus-within` highlight — keyboard users have zero visible focus indicator when typing! Also clicking the send button with an empty input fails silently with no disabled state.
- **Exact fix**:
  1. Add `.composer:focus-within { border-color: var(--lumen-cool-ink); box-shadow: 0 0 0 3px color-mix(in srgb, var(--lumen-cool-ink) 14%, transparent); transition: border-color 140ms var(--ease), box-shadow 140ms var(--ease); }`.
  2. Add `disabled={!customQuestion.trim()}` on `.composerSend` (`LandingPage.tsx:1012`) and style `.composerSend:disabled { opacity: 0.4; cursor: default; pointer-events: none; }`.

### P1-10 | Scope `font-variant-numeric: tabular-nums` away from running prose
- **Location**: `src/components/landing-page.module.css:19`
- **What feels unpolished / static / janky**: `.shell` sets `font-variant-numeric: tabular-nums lining-nums;` globally on all text including body copy and paragraphs. In Inter, tabular numerals create uneven kerning inside prose sentences (e.g. `"30 秒"`, `"page 1"`). `DESIGN.md §3` scopes `tabular-nums` strictly to indices, formulas, shortcuts, and counters.
- **Exact fix**: Remove `font-variant-numeric: tabular-nums lining-nums;` from `.shell` and apply it solely to `.monoNum`, `.eyebrowIndex`, `.heroTheaterIndex`, `.sectionIndex`, `.stepNumeral`, `.bentoMicroTag`, `.bentoCiteChip`, and `.bentoModelRoute`.

### P1-11 | Give Footer anchor links unique Bento IDs & clean up Footer watermark bleed
- **Location**: `src/components/LandingPage.tsx:1110-1460`, `:1524-1565`, `src/components/landing-page.module.css:2810-2828`
- **What feels unpolished / static / janky**: All four links under "产品能力" in the footer point identically to `#features`, giving dead-feeling repetition. In `.footerWatermark`, `transform: translateY(10%)` with `line-height: 0.84` clips inconsistently between 390px and 1440px.
- **Exact fix**:
  1. Add `id="feature-crop"`, `id="feature-graph"`, `id="feature-notes"`, `id="feature-themes"` with `scroll-margin-top: 76px;` to the corresponding `<m.article>` Bento cards and point each footer link to its exact specimen.
  2. Tune `.footerWatermark` to `font-size: clamp(48px, 15.2vw, 210px); line-height: 0.78; transform: none; padding-top: 18px; letter-spacing: -0.055em;` for a razor-sharp architectural bleed across 390px and 1440px.

### P1-12 | Resolve duplicate `01` numbering between Hero eyebrow and `#preview` section header
- **Location**: `src/components/LandingPage.tsx:379`, `src/components/LandingPage.tsx:665`
- **What feels unpolished / static / janky**: Both the Hero eyebrow (`01 · 原文旁追问与无感记忆`) and the first section below it (`01 / 交互式阅读工作区`) display `01`, breaking the editorial Swiss indexing sequence.
- **Exact fix**: Replace Hero eyebrow index `01` with `00` (or remove the numeral and lead with a 6px optical dot `var(--lumen-cool-ink)` + `原文旁追问与无感记忆`), keeping `01 / 02 / 03 / 04` strictly monotonic across page bands.

---

## P2 — Micro-Craft, Layering Hygiene & Bilingual Polish

### P2-01 | Eliminate nested double borders inside `#preview` margin (`DESIGN.md §4`)
- **Location**: `src/components/landing-page.module.css:1405-1415` (`.conceptLensRail`), `:1505-1515` (`.demoFlashcard`)
- **What feels unpolished**: Inside `.previewCard` (border 1), `.conceptLensRail` (border 2) wraps `.conceptLensPill` (border 3), and `.demoFlashcard` (border 2) wraps `.demoFlipBtn`/`.demoRatingNote` (border 3) — exceeding the 1-layer nested border cap.
- **Exact fix**: Remove `border: 1px solid` from `.conceptLensRail` and `.demoFlashcard`; rely on surface value step (`background: var(--surface)`) so only the active pill / interactive face carries a crisp hairline.

### P2-02 | Replace playful `-5deg` brand logo hover rotation with Swiss precision
- **Location**: `src/components/landing-page.module.css:118-122`
- **What feels unpolished**: `.brand:hover .brandMark { transform: rotate(-5deg); }` feels slightly toy-like against the architectural Swiss masthead.
- **Exact fix**: Change to `transform: scale(1.03); border-color: var(--ink-secondary);`.

### P2-03 | Rotate `<RotateCw />` icon synchronously on flashcard flip
- **Location**: `src/components/LandingPage.tsx:976-983`, `src/components/landing-page.module.css:1538-1555`
- **What feels unpolished**: The flip button's `<RotateCw size={12} />` icon stays static when toggling between prompt and answer.
- **Exact fix**: Add `.demoFlipBtn svg { transition: transform 280ms var(--ease); }` and `.demoFlipBtn[aria-pressed="true"] svg { transform: rotate(180deg); }`.

### P2-04 | Equalize workflow 3-column inner padding so SVG diagrams render identical widths
- **Location**: `src/components/landing-page.module.css:1870-1890`
- **What feels unpolished**: `.stepCard:first-child { padding-left: 0; }` and `:last-child { padding-right: 0; }` make columns 1 and 3 ~28px wider inside than column 2, slightly distorting diagram scale parity.
- **Exact fix**: Use uniform `padding: clamp(22px, 2.8vw, 32px) clamp(16px, 2.2vw, 24px);` across all 3 columns (resetting to `padding-inline: 0` below `780px`).

### P2-05 | Prevent mid-token Fourier formula wrap in Bento 1
- **Location**: `src/components/landing-page.module.css:2125-2132`
- **What feels unpolished**: `.bentoFormulaDisplay` uses `overflow-wrap: anywhere`, breaking `X(j(ω − kωs))` awkwardly across lines on narrow tablet/mobile cards.
- **Exact fix**: Use `font-size: clamp(10.5px, 2.8vw, 12px); white-space: nowrap; overflow-x: auto;` with `scrollbar-width: none;`.

### P2-06 | Add hover affordance cue on `.heroTheaterSurface`
- **Location**: `src/components/LandingPage.tsx:454-460`, `src/components/landing-page.module.css:640-650`
- **What feels unpolished**: The entire Hero miniature workspace is a clickable `<button>` that scrolls to `#preview`, but nothing visually hints it is clickable on hover/focus-visible (users rely solely on reading the tiny badge subtitle).
- **Exact fix**: Add a subtle bottom-right micro hint (`体验互动工作区 →` / `Try live demo →`) fading from `opacity: 0` to `opacity: 1` on `.heroTheaterSurface:is(:hover, :focus-visible)`.

### P2-07 | Gate Hero background `<video>` on `saveData` & give `.scrollProgress` optical accent tint
- **Location**: `src/components/LandingPage.tsx:311-315`, `src/components/landing-page.module.css:71-82`
- **What feels unpolished**: Hero video mounts even when `navigator.connection?.saveData === true` on metered mobile networks. The 1.5px `.scrollProgress` hairline uses plain `var(--ink)` at `0.75` opacity, reading like a slightly thick header border rather than an optical reading rail.
- **Exact fix**: Check `!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData` before mounting `<video>`, and color `.scrollProgress` with `color-mix(in srgb, var(--lumen-cool-ink) 72%, var(--ink))`.

### P2-08 | Add safe-area insets for fixed Header & Footer on notched iOS 390px viewports
- **Location**: `src/components/landing-page.module.css:54-60` (`.header`), `:2745-2755` (`.footer`)
- **What feels unpolished**: Edge-to-edge fixed header and bottom footer ignore `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` on mobile Safari / PWA standalones.
- **Exact fix**: Add `padding-top: env(safe-area-inset-top, 0px);` on `.header` and `padding-bottom: env(safe-area-inset-bottom, 0px);` on `.footer`.

### P2-09 | Reserve compact space or float `.demoNoteToast` to stop `.previewPage` height jump
- **Location**: `src/components/LandingPage.tsx:915-922`, `src/components/landing-page.module.css:1335-1345`
- **What feels unpolished**: Toggling "存入笔记" inserts `.demoNoteToast` above `.sheetFooter`, bumping the simulated paper page height abruptly.
- **Exact fix**: Render `.demoNoteToast` inside a compact reserved `min-height: 28px` status slot or replace the inline banner with a clean transition (`AnimatePresence`) fading smoothly inside `.sheetFooter`.

### P2-10 | Review `AmbientDustCanvas` in Closing Band for strict `DESIGN.md §5` restraint
- **Location**: `src/components/LandingPage.tsx:1487`, `src/components/landing-page.module.css:2715-2730`
- **What feels unpolished**: Even though `AmbientDustCanvas` is monochrome and disabled on white/OLED, `DESIGN.md §5` explicitly favors culling particle backgrounds in favor of crisp optical structure. Leaving a 28-particle `rAF` canvas running in the closing CTA band adds idle CPU/GPU wakeups with low visual payoff.
- **Exact fix**: Consider replacing `<AmbientDustCanvas seed={42} count={28} />` with a static CSS optical dot/hairline grid echoing `.heroOpticalGrid` (zero JS, zero `rAF`, crisp across all 4 surfaces).

### P2-11 | Strengthen `.header` visual grounding on pure-white / pure-black OLED when `scrollY <= 24`
- **Location**: `src/components/landing-page.module.css:54-67`, `:370-377`
- **What feels unpolished**: Because `[data-background="white"]` and `[data-background="black"]` hide `.heroStill`, `.heroVideo`, `.heroLumenHaze`, and `.heroOpticalGrid`, the transparent header at `scrollY = 0` floats with zero hairline separation over bare flat canvas.
- **Exact fix**: Add `:global(:is([data-background="white"], [data-background="black"])) .header { border-bottom-color: var(--line); background: var(--paper); }` so the Swiss masthead always maintains crisp architectural framing.

### P2-12 | Refine `.featureCard` resting-to-hover tactility & header divider spacing at 390px
- **Location**: `src/components/landing-page.module.css:2020-2030`, `:2950-2968`
- **What feels unpolished**: On desktop, `.featureCard:hover` barely shifts (`--line` -> `--line-strong`). On 390px, `.headerInner` has tight `gap: 6px` between brand, `LanguageSwitcher`, and Login/Register.
- **Exact fix**: Add subtle `background-color` lift (`var(--elevated)` on dark / micro shadow `0 1px 2px rgb(0 0 0 / 0.04)` — single-border safe, no `0 0 0 1px`) on `.featureCard:hover`, and hide `LanguageSwitcher` label chrome / trim `.nav` horizontal padding slightly inside `@media (max-width: 400px)` so all controls breathe cleanly at 390px.
