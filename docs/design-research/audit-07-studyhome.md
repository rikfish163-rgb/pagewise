# Audit 07 — `StudyHome` & `GrowthConstellationHero` Polish Spec

**Scope:**
- [`src/components/StudyHome.tsx`](file:///home/dianrobot/yebian/reader/.sites-checkout/src/components/StudyHome.tsx) (1,922 lines)
- [`src/components/study-home.css`](file:///home/dianrobot/yebian/reader/.sites-checkout/src/components/study-home.css) (2,375 lines)
- [`src/components/GrowthConstellationHero.tsx`](file:///home/dianrobot/yebian/reader/.sites-checkout/src/components/GrowthConstellationHero.tsx) (427 lines)
- Related styling inspected for completeness: [`src/components/daily-digest.css`](file:///home/dianrobot/yebian/reader/.sites-checkout/src/components/daily-digest.css) (lines 1–430), [`src/components/LumenRing.tsx`](file:///home/dianrobot/yebian/reader/.sites-checkout/src/components/LumenRing.tsx), [`src/components/lumen-ring.css`](file:///home/dianrobot/yebian/reader/.sites-checkout/src/components/lumen-ring.css), [`src/components/SpringPill.tsx`](file:///home/dianrobot/yebian/reader/.sites-checkout/src/components/SpringPill.tsx)

**Baseline Compliance (`DESIGN.md` & `src/tests/v5-visual-guards.test.mjs`):**
All 6 hard invariants currently pass in the inspected files:
1. `backdrop-filter` strictly uses `var(--glass-1-filter)` / `var(--glass-2-filter)` (`study-home.css:275-276`, `1318-1319`).
2. Zero unwhitelisted `infinite` animations (`LumenRing` uses `lumen-breathe`; `GrowthConstellationHero` uses one-shot `520ms` `digest-constellation-draw`).
3. `.reader-page` / highlight layers untouched.
4. All `stroke` / `border` / `outline` declarations use `--lumen-*-ink` (`study-home.css:730, 742, 803, 996`; `daily-digest.css:209, 214, 218`).
5. Focus anti-AFK probe classes untouched.
6. `--masthead-h` not assigned outside `workspace-nav.css`.

Every recommendation below preserves all 6 invariants, uses integer font weights (`400 / 500 / 600 / 700`), and adheres to the 4-tier geometry scale (`4px / 6px / 10px / 12px`).

---

## P0 — High-Impact Craft & Layout Fixes

### 1. Budget Switcher Overflow in `.sh-ring-dock` (ZH & EN)
- **Where:** `StudyHome.tsx:1171-1189` and `study-home.css:474, 488-515`
- **Problem:** `.sh-ring-dock` is `min-width: 196px` (`164px` when `data-compact="true"` at `study-home.css:452`), yet `.sh-views` renders three full-sentence buttons: `'最多 3 分钟'` / `'最多 10 分钟'` / `'最多 25 分钟'` (EN: `'Up to 3 minutes'` / `'Up to 10 minutes'` / `'Up to 25 minutes'`). In EN, `.sh-views` is ~310px wide, blowing past the 196px dock width and distorting the left column of `.sh-atelier-hero-grid` on 1440px desktop.
- **Fix:**
  - Shorten visible button labels in `StudyHome.tsx:1175-1177` to concise tabular tokens: `3 分钟` / `10 分钟` / `25 分钟` (EN: `3 min` / `10 min` / `25 min`), keeping the full phrasing in `aria-label` (`t('最多 {0} 分钟', { 0: mins })`).
  - Add `white-space: nowrap` and `padding: 2px 8px` on `.sh-views button` so the segmented control stays ~152px wide and sits cleanly inside both `196px` and `164px` docks.

### 2. Mobile 390px: `LumenRing` Sublabel Spill & Overflow Menu Left-Edge Clipping
- **Where:** `study-home.css:2216-2222` (ring sublabel) and `study-home.css:782-828, 1205-1208` (overflow menu)
- **Problem A (Ring Sublabel Spill):** On `max-width: 767px`, `.sh-ring-dock .lumen-ring` shrinks to `56px × 56px` (`study-home.css:2209-2212`), but `.lumen-ring[data-size="108"] .lumen-ring__sublabel` (`study-home.css:2216-2222`) sets `display: block; max-width: 92px; font-size: 9px;`. A `92px` label inside a `56px` ring overflows the ring stroke horizontally.
- **Problem B (Overflow Menu Clipping):** On `390px` mobile, `.sh-today-item-actions` (`study-home.css:1205`) places `<details className="sh-item-overflow">` immediately after `.sh-weakness-drill` on the left, while `.sh-item-overflow-menu` (`study-home.css:818-827`) has `right: 0; min-width: 148px;`. Opening the menu on mobile extends ~118px to the left of the button, clipping past the left edge of the `.sh-weakness-banner` / viewport.
- **Fix:**
  - At `@media (max-width: 767px)`, hide `.sh-ring-dock .lumen-ring__sublabel` (`display: none`) inside the `56px` ring (keeping only the crisp `15px` center label like `3m` / `✓`), and render `ringSublabel` as the first item in `.sh-ring-links` or alongside `.sh-scope-tag`.
  - Set `margin-left: auto` on `.sh-item-overflow` inside `.sh-today-item-actions` (so the `...` button anchors to the right edge of the row and `right: 0` opens cleanly inward on both 1440px and 390px), or set `left: 0; right: auto;` at `@media (max-width: 767px)`.

### 3. `GrowthConstellationHero` Mobile 390px Unreadability & Label/Tag Collisions
- **Where:** `GrowthConstellationHero.tsx:108-115, 352-356, 396-402` and `daily-digest.css:281-285, 326-380`
- **Problem A (Microscopic Labels on 390px):** The SVG uses `viewBox="0 0 560 204"` (`GrowthConstellationHero.tsx:39-40`). Inside `.digest-dialog` on a 390px screen (~338px content width), the SVG scales to `0.60x`, shrinking `10.5px` `.digest-star-label` (`daily-digest.css:328`) to **6.3px** and `11.5px` `.digest-guiding-label` (`daily-digest.css:352`) to **6.9px**. Touch hit targets (`.digest-star-hit`, `r={Math.max(13, star.r + 8)}`) shrink to ~15.6px diameter.
- **Problem B (Course Label Overlap):** For 5 courses (`GrowthConstellationHero.tsx:108-113`), horizontal spacing is `82.4px`, while `10`-char labels (`slice(0, 10) + '…'`) span ~105px, causing adjacent course labels to collide and lower satellite stars (`orbitRadius: 48`) to sit on top of labels.
- **Problem C (Floating Tag Overlap):** `.digest-star-tag` (`daily-digest.css:362-378`) is `position: absolute; left: 12px; bottom: 10px;` over the SVG, obscuring bottom-left stars when active.
- **Fix:**
  - Move `.digest-star-tag` out of `.digest-constellation-stage` into a dedicated `min-height: 30px` status slot in `.digest-constellation-footer` (above or beside the legend) so inspecting a star never covers the astrolabe.
  - Stagger alternating course label vertical offsets (`idx % 2 === 0 ? star.r + 15 : -(star.r + 10)`) or truncate course labels to 7 chars (`slice(0, 7) + '…'`) when `courseList.length >= 4`.
  - On `@media (max-width: 680px)`, bump `.digest-star-label` to `13px` and `.digest-guiding-label` to `14px` in SVG coordinates (rendering at ~8–9px+, or abbreviate to `slice(0, 5) + '…'`), and increase `.digest-star-hit` minimum radius to `18` so scaled touch targets approach ~22–24px+.

### 4. Compact Hero Proportions & Duplicate "Continue Reading" CTA
- **Where:** `StudyHome.tsx:1141, 1154, 1380-1404, 1770-1774` and `study-home.css:445-465`
- **Problem A:** `LumenRing` stays `size={108}` (`StudyHome.tsx:1154`) even when `compactHero === true` (`todayPlan.items.length === 0`). On desktop, the 108px ring + budget bar + links forces `.sh-ring-dock` to ~170px tall next to a 52px `.sh-today-caught-up` block, creating awkward vertical dead air.
- **Problem B:** When `lumenState === 'cold_start_probe'` with `todayPlan.items.length === 0` and `recent` exists, `StudyHome.tsx:1770-1774` stacks `weaknessBanner` (which renders a primary `"继续阅读"` / `"Open lecture to start reading"` button for `readingDoc` at `1394-1400`) directly above `resumeCard` (which renders `"继续学习"` + `"继续阅读"` for the exact same `recent` doc).
- **Fix:**
  - Pass `size={compactHero ? 88 : 108}` to `<LumenRing />` (`StudyHome.tsx:1154`) and set `.sh-weakness-banner[data-compact="true"] .sh-ring-dock { min-width: 156px; gap: 8px; padding-right: 18px; }`.
  - When `resumeCard` is rendered for `readingDoc` and `todayPlan.items.length === 0` (non-caught-up, 0 due flashcards), suppress the duplicate primary button inside `.sh-today-caught-up` (`StudyHome.tsx:1393-1401`) and update the copy to guide the user into the *next* step: `"在讲义旁提问或划选重点后，系统会自动为你生成复习队列。"` / `"Ask questions or highlight passages in the lecture to build your review queue."`

---

## P1 — Editorial Rhythm, Tactility & Theme Polish

### 5. Remove Decorative `PointerSpotlight` from `StudyResumeCard` & Fix Wrapped Bullet
- **Where:** `StudyHome.tsx:417-441` and `study-home.css:891-936`
- **Problem:** `StudyResumeCard` renders `<PointerSpotlight />` (`StudyHome.tsx:420`), which `DESIGN.md` §5 explicitly lists under items to remove (*"剔除：…列表项满屏 `PointerSpotlight`"*). Additionally, when a document title wraps in `.sh-resume-body`, `.sh-resume-date::before { content: "·"; }` (`study-home.css:932-936`) dangles at the start of the wrapped line. Also `page` in `StudyHome.tsx:428` lacks an `undefined` guard (`t('上次读到第 {0} 页', { 0: page })`).
- **Fix:**
  - Remove `<PointerSpotlight />` from `StudyResumeCard` (`StudyHome.tsx:420`) and the unused `.sh-resume > :not(.spotlight-layer)` rule (`study-home.css:908-911`).
  - Guard `page`: `[showCourse && doc.course, page ? t('上次读到第 {0} 页', { 0: page }) : null].filter(Boolean).join(' · ')`.
  - Restructure `.sh-resume-body` as a 2-row flex/grid (`sh-resume-label` + `sh-resume-date` on a clean metadata line or `h2` clamped to 1 line with `text-overflow: ellipsis` on desktop) so the `·` separator never dangles on a wrapped line.

### 6. `LumenRing` Hover Tactility & Surface-Switch Stability
- **Where:** `StudyHome.tsx:1153-1169, 1761-1775` and `study-home.css:479-485`
- **Problem A:** `.sh-ring-dock .lumen-ring:hover` (`study-home.css:482-485`) explicitly zeroes out hover feedback (`transform: none; box-shadow: none;`), making the interactive `<m.button>` feel unresponsive on pointer hover.
- **Problem B:** `weaknessBanner` is rendered inside `<m.div key={surface}>` (`StudyHome.tsx:1762-1774`), so switching between `'library'` and `'review'` unmounts and remounts `LumenRing` with `layoutId="lumen-ring-hero"`, triggering an unintended layout jump.
- **Fix:**
  - Add a crisp, restrained hover response on `.sh-ring-dock button.lumen-ring:hover:not(:active)`: subtle inner wash (`background: var(--wash)`) and `1.015` scale on `.lumen-ring__arc` (gated behind `@media (prefers-reduced-motion: no-preference)`).
  - Hoist `weaknessBanner` above `<m.div key={surface}>` when `docs.length > 0` (or drop `layoutId="lumen-ring-hero"` if it only lives inside `StudyHome`), eliminating surface-switch layout jitter.

### 7. Light / Dark / White / OLED Theme Contrast & Hover Visibility
- **Where:** `study-home.css:187-191, 869-876, 1111-1116` and `GrowthConstellationHero.tsx:363-392`
- **Problem A (White & OLED Hover Blindness):** `.sh-material-grid .sh-material-row:is(:hover, :focus-within)` (`study-home.css:1111-1116`) sets `background: var(--surface)`. On `[data-background="white"]` and `[data-background="black"]` themes, `--surface` and `--paper` are identical or near-identical, making desktop card hover invisible.
- **Problem B (Sidebar Active Pill on White/OLED):** `.sh-sidebar .sh-nav-pill` (`study-home.css:187-191`) uses `border: 1px solid var(--line)` (`0.085` alpha), which is too faint on pure white/black backgrounds.
- **Problem C (Caught-Up Heading Contrast):** `.sh-caught-up-badge` (`study-home.css:869-876`) applies `color: var(--lumen-aurora-ink)` to both the icon and the `16px` `<strong>` heading, reducing heading contrast compared to `var(--ink)` (`DESIGN.md` §2 requires ≥ 12:1 for primary headings).
- **Fix:**
  - Change `.sh-material-grid .sh-material-row:is(:hover, :focus-within)` to `background: var(--wash); border-color: var(--line-strong);` (matching mobile).
  - Change `.sh-sidebar .sh-nav-pill` border to `var(--line-strong)` (and `background: var(--elevated)`).
  - Keep `color: var(--lumen-aurora-ink)` on `.sh-caught-up-badge svg` only, and set `.sh-caught-up-badge strong { color: var(--ink); }`.

### 8. Document Shelf Metadata Elegance, Pin Visibility & Gap Dot Polish
- **Where:** `StudyHome.tsx:86-88, 1805-1848` and `study-home.css:1139-1141, 1252-1273`
- **Problem:**
  - `doc.pinned` sorts documents to the top (`StudyHome.tsx:582`), yet there is **no visual indicator** on pinned document cards.
  - `dateLabel(doc.visited, locale)` (`StudyHome.tsx:86-88`) renders `'尚未阅读'` even when `docPage` is present (`第 4 页 · 尚未阅读` is contradictory), and adds visual clutter on fresh uploads.
  - `.sh-material-grid .sh-document > svg` (`StudyHome.tsx:1839`) is hidden via `display: none` (`study-home.css:1140`), leaving dead DOM.
  - `.sh-doc-gap-dot` (`6px × 6px` at `top: 21px; right: 40px;`) has only a `26px × 26px` hit area (`inset: -10px`) and is excluded from `min-height: 44px` on `pointer: coarse` (`study-home.css:2306`).
- **Fix:**
  - Render a quiet `Pin` icon or `"置顶"` / `"Pinned"` metadata token in `.sh-document-meta` when `doc.pinned` is true.
  - Suppress `dateLabel` when `!doc.visited && docPage` (or show `"未读"` / `"Unread"` only when neither `doc.visited` nor `docPage` exists).
  - Remove the hidden `<ChevronRight size={15} />` from `.sh-document` (`StudyHome.tsx:1839`).
  - Expand `.sh-doc-gap-dot::after` hit area to `inset: -13px` (`32px × 32px` desktop, `inset: -19px` on `pointer: coarse` for `44px × 44px` touch target).

---

## P2 — Empty/Cold-Start Warmth, Keyboard Ergonomics & Micro-Motion

### 9. Empty State (`0 docs`) & Caught-Up Discovery
- **Where:** `StudyHome.tsx:1367-1378, 1735-1759` and `study-home.css:980-1064, 2335-2337`
- **Problem:**
  - `.sh-review-guide-steps` (`StudyHome.tsx:1752-1758`) is nested *inside* `.sh-onboarding-dropzone` (`border: 1.5px dashed`), making the dropzone look like a dense form rather than a calm drag target.
  - On `390px` mobile, `.sh-example-card` squeezes thumbnail + `"打开示例讲义"` + `"不再提示"` (`StudyHome.tsx:1744`); in EN (`"Open sample lecture"` + `"Dismiss"`), the dismiss button crowds the caption.
  - When `lumenState === 'all_caught_up'`, `StudyHome.tsx:1203` hides the `"今日成长"` link in `.sh-ring-links`, leaving only the `✓` ring as an implicit trigger for `GrowthConstellationHero`.
  - In `GrowthConstellationHero.tsx:375-392`, the empty-state SVG repeats `"今天还没有学习记录"` right above `.digest-astrolabe-hint` (`"今天还没有学习记录，打开讲义或完成一次复习即可点亮记录"`).
- **Fix:**
  - Move `.sh-review-guide-steps` outside `.sh-onboarding-dropzone` (still inside `.sh-intake.is-empty`) with `padding-top: 14px; border-top: 1px solid var(--line);`.
  - Add `white-space: nowrap` to `.sh-example-dismiss` and render a compact `X` icon on `max-width: 540px` (preserving `aria-label={t('不再提示示例讲义')}`).
  - Add a secondary `"查看今日成长"` / `"Today's growth"` button in `.sh-weakness-actions` when `lumenState === 'all_caught_up' && onOpenDigest`.
  - In `GrowthConstellationHero.tsx:375-380`, keep the SVG guiding-star label concise (`t('今日启明星')` / `'Morning Star'`) so `.digest-astrolabe-hint` carries the full sentence without duplication.

### 10. Keyboard Ergonomics for `<details>` Menus & Dead `data-stagger` Cleanup
- **Where:** `StudyHome.tsx:1303, 1702, 1808, 1840` and `study-home.css:1098-1120`
- **Problem:**
  - Three native `<details>` menus (`sh-item-overflow`, `sh-project-menu` in sidebar, `sh-project-menu` in doc grid) lack `Escape`-to-close + focus restoration to `<summary>`, and stay open when clicking elsewhere in `.study-home`.
  - `data-stagger={docIndex < 6 ? docIndex : undefined}` (`StudyHome.tsx:1808`) has no matching CSS rule in `study-home.css`.
- **Fix:**
  - Add a shared `onKeyDown` helper on those `<details>` elements: on `Escape`, close the `<details>` and call `.querySelector('summary')?.focus()`, plus a lightweight document pointerdown listener when any menu is open.
  - Either remove the unused `data-stagger` attribute (`StudyHome.tsx:1808`) or add a subtle one-shot `140ms` opacity/translateY entrance under `@media (prefers-reduced-motion: no-preference)` with `animation-delay: calc(attr(...) * 25ms)` (or explicit `[data-stagger="0".."5"]` selectors — never `infinite`).
