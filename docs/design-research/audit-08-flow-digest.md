# Audit 08 — FlowStage, Flashcards & DailyDigest Polish Spec

**Scope:**
- [`src/components/FlowStage.tsx`](file:///home/dianrobot/yebian/reader/.sites-checkout/src/components/FlowStage.tsx) & [`src/components/flow-stage.css`](file:///home/dianrobot/yebian/reader/.sites-checkout/src/components/flow-stage.css)
- [`src/components/FlashcardSession.tsx`](file:///home/dianrobot/yebian/reader/.sites-checkout/src/components/FlashcardSession.tsx) & [`src/components/flashcards.css`](file:///home/dianrobot/yebian/reader/.sites-checkout/src/components/flashcards.css)
- [`src/components/DailyDigestModal.tsx`](file:///home/dianrobot/yebian/reader/.sites-checkout/src/components/DailyDigestModal.tsx) & [`src/components/daily-digest.css`](file:///home/dianrobot/yebian/reader/.sites-checkout/src/components/daily-digest.css)

**Guardrails Verified:** All recommendations comply with [`DESIGN.md`](file:///home/dianrobot/yebian/reader/.sites-checkout/DESIGN.md) and the 6 invariants in [`v5-visual-guards.test.mjs`](file:///home/dianrobot/yebian/reader/.sites-checkout/src/tests/v5-visual-guards.test.mjs) (tokenized `--glass-*-filter`, zero new `infinite` animations, `--lumen-*-ink` on all strokes/borders/outlines, integer font weights `400/500/600/700`, and Light/Dark/White/OLED token parity).

---

## Executive Summary (Top 6 Highest-Impact Items)

| # | Priority | Area | Issue | Target |
|---|---|---|---|---|
| 1 | **P0** | `FlowStage` | Missing top progress hairline + Escape closes modal instead of open `.fs-escape-menu` + no focus handoff on card flip/advance | `FlowStage.tsx:428-475, 535-605`, `flow-stage.css:93-101` |
| 2 | **P0** | `FlashcardSession` | Grid-stacked `.fc-face-back` stretches `.fc-face-front` height before flip; horizontal swipe lacks live drag feedback; `1-4` keys lack tactile press state | `FlashcardSession.tsx:577-582, 710-825`, `flashcards.css:318-357` |
| 3 | **P0** | `DailyDigestModal` | Hardcoded `#111626` raw hex in Dark Mode astrolabe breaks warm obsidian `--paper` (`#131316`) surface ladder | `daily-digest.css:433-443` |
| 4 | **P1** | `DailyDigestModal` | 390px mobile header wraps onto 2 rows (44px buttons + `复制 Markdown` + title > 370px) | `daily-digest.css:48-100, 960-994` |
| 5 | **P1** | `FlowStage` | `1`/`3` visible keycaps skip `2`/`4` despite active `1-4` keybindings; completion `onClose` vs `Enter` (`onComplete`) mismatch; 4-col ceremony metrics cramp at 390px | `FlowStage.tsx:435-439, 465-475, 662, 776-791`, `flow-stage.css:680-700, 756-841` |
| 6 | **P1** | `FlashcardSession` | 5-tab `.fc-filter-group` overflows at 390px with no scroll-edge cue; `.fc-inline-clear` stays 26px tall on touchscreens; raw `⋯` text in `fc-mode-menu` | `FlashcardSession.tsx:660`, `flashcards.css:128-145, 868, 1055-1095` |

---

## 1. FlowStage (`FlowStage.tsx` & `flow-stage.css`)

### P0 — Progress Hairline, Escape-Menu Precedence & Keyboard Focus Handoff
1. **Add top progress hairline (`FlowStage.tsx:535-626`, `flow-stage.css:93-101`):**
   - `DESIGN.md` §5 mandates a progress hairline; currently only `LumenRing` (`36px`) communicates progress.
   - Add a `2px` hairline track pinned to the bottom of `.fs-topbar` (or top of `.flow-stage`): `height: 2px; background: var(--line);` with inner fill `background: var(--accent-ink); transform: scaleX(${progressFraction}); transform-origin: left; transition: transform 240ms var(--ease-out)`. Respect `prefers-reduced-motion: reduce` (`transition: none`).
2. **Fix `Escape` key closing the entire stage while `.fs-escape-menu` is open (`FlowStage.tsx:428-432, 602`):**
   - Currently `Escape` unconditionally calls `onClose()`, even when `<details ref={menuRef} className="fs-escape-menu">` is expanded.
   - Fix: In `onKeyDown`, check `if (menuRef.current?.open)` first — close `menuRef.current.open = false`, restore focus to `menuRef.current.querySelector('summary')`, and `return`.
3. **Add keyboard focus handoff & tactile press feedback (`FlowStage.tsx:332-399, 444-476`):**
   - Pressing `Space`/`Enter` to reveal or `1-4` to rate leaves focus on the unmounted button (falling back to `document.body`). Mirror `FlashcardSession.tsx`'s `pendingFocusRef` pattern to move focus to `.fs-tier-btn.is-not-yet` on reveal, `.fs-reveal-btn` on remediation/next card, and `.fs-primary-btn` on completion.
   - Add a brief (`110ms`) `.is-kbd-pressed` state (matching `:active { transform: scale(0.985) }`) when triggered via `Space`, `Enter`, or `1-4` so keyboard users feel physical actuation.

### P1 — Keycap Clarity, Completion Ceremony & 390px Ergonomics
4. **Reconcile `1-4` keybindings with `1` / `3` visible buttons (`FlowStage.tsx:465-475, 776-791`):**
   - UI shows only two buttons (`还没稳` `[1]` and `拿下了` `[3]`), while `onKeyDown` silently binds `2` (`hard`) and `4` (`easy`). Skipping `2` on visible `<kbd>` badges (`1`, `3`) looks like a missing button.
   - Either map 2-tier display to `1` / `2` (while keeping `3`/`4` as aliases if needed, or exposing a subtle 4-tier toggle matching `FlashcardSession`), or add `aria-keyshortcuts` consistently.
5. **Unify completion `Enter` vs click action (`FlowStage.tsx:435-439, 662`):**
   - `Enter` on completion calls `onComplete()`, while clicking `合上书` (`.fs-primary-btn`) calls `onClose()`. Align both to `onComplete` (or invoke `onComplete()` then `onClose()`), so keyboard and pointer users trigger identical completion side effects.
6. **Tune exit motion & 390px ceremony/card layout (`FlowStage.tsx:485-487`, `flow-stage.css:148-159, 680-700, 756-841`):**
   - Tighten `exitTransition` from `0.16s, ease: EASE_GALLERY` to `0.12s, ease: [0.4, 0, 1, 1]` (`--ease-exit` per `DESIGN.md` §5) so `AnimatePresence mode="popLayout"` never lingers on card advance.
   - Fix nested radius on `.fs-budget-btn` (`flow-stage.css:159`): outer `.fs-budget-pills` is `6px` (`padding: 2px`), so inner `.fs-budget-btn` should be `4px` for concentric geometry.
   - Add `:focus-visible` outlines (`outline: 2px solid var(--accent-ink); outline-offset: 2px`) to `.fs-budget-btn`, `.fs-source-btn`, `.fs-reveal-btn`, `.fs-tier-btn`, `.fs-primary-btn`, `.fs-secondary-btn` (currently only `.fs-icon-btn:focus-visible` exists at `flow-stage.css:204`).
   - At `@media (max-width: 480px)`: collapse `.fs-ceremony-metrics[data-columns='4']` from `repeat(4, 1fr)` to `repeat(2, 1fr)` with a `1px solid var(--line)` row divider, and set `.fs-ceremony-metrics strong` to `clamp(17px, 4.5vw, 20px)` so `不到 1 分钟` / `Skipped` never wrap or collide at 390px.

---

## 2. FlashcardSession (`FlashcardSession.tsx` & `flashcards.css`)

### P0 — 3D Flip Height Coupling, Swipe Drag Physics & Keyboard Tactile State
1. **Decouple front/back height in 3D flip (`flashcards.css:330-357`):**
   - `.fc-face-front` and `.fc-face-back` share `grid-area: 1 / 1`, so a tall `.fc-face-back` (`max-height: min(480px, 55dvh)`) forces `.fc-face-front` to stretch to the back face's height *before* flipping, creating dead vertical whitespace on short questions.
   - Fix: When `data-revealed="false"`, constrain `.fc-face-back` with `max-height: 290px; overflow: hidden;` (or `height: 0; min-height: 0; padding-block: 0; overflow: hidden;` when `inert` and not mid-flip, or measure/animate container height smoothly) so the front card sits at its natural content height.
2. **Add live horizontal drag feedback on swipe (`FlashcardSession.tsx:713-730`, `flashcards.css:324-327`):**
   - Currently `.fc-perspective.is-dragging` only shows a faint outline and snaps abruptly on `pointerup` (`dx >= 64`).
   - Track `dragX` clamped to `[-48px, 48px]` (or subtle `rotateZ(dx * 0.04deg)`) via CSS custom property `--fc-drag-x` during `onPointerMove`, resetting on `pointerup`/`pointercancel` (disabled under `prefers-reduced-motion: reduce`).
3. **Keyboard tactile feedback for `1-4` rating (`FlashcardSession.tsx:577-581`, `flashcards.css:547-568`):**
   - Trigger a brief (`90ms`) `.is-kbd-pressed` class on the matching `.fc-rate-btn[data-rating]` before committing `rateCard(grade)` so `1-4` keypresses match mouse `:active` (`scale(0.985)`).

### P1 — 390px Filter Overflow, Touch Targets & Visual Consistency
4. **Add horizontal scroll-edge fade to `.fc-filter-group` at 390px (`flashcards.css:128-145, 1068-1079`):**
   - 5 filter tabs overflow `390px` horizontally with `scrollbar-width: none` and no visual cue that more tabs exist off-screen.
   - Apply `mask-image: linear-gradient(to right, black calc(100% - 20px), transparent 100%)` on `.fc-filter-group` at `@media (max-width: 640px)` (or when scrollable) so users see the overflow affordance.
5. **Fix `<44px` touch target on `.fc-inline-clear` & replace raw `⋯` glyph (`FlashcardSession.tsx:660`, `flashcards.css:868, 1055`):**
   - Add `.fc-inline-clear` to the `@media (max-width: 767px), (pointer: coarse)` `min-height: 44px` rule (`flashcards.css:1055`).
   - Replace raw `⋯` text in `FlashcardSession.tsx:660` with `<MoreHorizontal size={16} aria-hidden="true" />` (matching `FlowStage.tsx:603`) for crisp icon alignment across OS fonts.
6. **Card elevation hygiene (`flashcards.css:341-357, 650`):**
   - Remove resting `box-shadow` from `.fc-face-front`, `.fc-face-back`, and `.fc-summary` (keeping `1px solid var(--line)` and `--paper` over `--surface` per `DESIGN.md` §4), or reserve shadow strictly for hover/drag states. Keep `--line-strong` + `box-shadow: none` in OLED Black mode.

---

## 3. DailyDigestModal (`DailyDigestModal.tsx` & `daily-digest.css`)

### P0 — Raw Hex Violation in Dark Mode Astrolabe
1. **Replace hardcoded `#111626` with semantic tokens (`daily-digest.css:433-443`):**
   - Lines 433–443 set `background: #111626` and `stroke: #111626` on `.digest-constellation`, `.digest-constellation-stage`, and `.digest-star-core` in dark mode.
   - This violates `DESIGN.md` §2 (4-tier surface ladder: `--desk < --surface < --paper < --elevated`) and `daily-digest.css` line 4 (`zero raw hexes`), creating a cold navy patch inside the warm obsidian `#131316` (`--paper`) dialog.
   - Fix: Use `var(--surface)` or `var(--desk)` for `.digest-constellation-stage` and `var(--surface)` / `var(--desk)` for `.digest-star-core` stroke, ensuring seamless integration across Light, Dark, White, and OLED Black themes.

### P1 — 390px Header Wrapping, Editorial Hierarchy & EN Localization
2. **Prevent `.digest-header` 2-row wrapping at 390px (`daily-digest.css:48-100, 960-994`):**
   - At `<= 680px`, `.digest-dialog` is `min(640px, 95vw)` (`370.5px` at `390px` viewport), and all buttons expand to `min-width: 44px; min-height: 44px`. Together, `今日成长 2026-12-27` + `复制 Markdown` + 3 icon buttons exceed `370px` and wrap `.digest-header-actions` onto a second row.
   - Fix: At `@media (max-width: 480px)`, hide the `<span>` label inside `.digest-copy-btn` (keep `aria-label={t('复制 Markdown')}` + `title` and `Copy` icon at `44×44px`) and keep `.digest-header` `flex-wrap: nowrap`.
3. **De-box `.digest-course-chips` & sharpen `.digest-item-link` typography (`daily-digest.css:506-527, 597-645`):**
   - `.digest-course-chips` renders bordered `6px` boxes directly between the 4 bordered `.digest-metrics` boxes and `.digest-tomorrow-card`. Replace with un-boxed `·`-separated inline metadata (`font-size: 12.5px; color: var(--muted)`) per `DESIGN.md` §0.
   - Give `.digest-item-link strong` explicit `font: 600 14.5px/1.45 var(--font-sans)` (with `12.5px` for `small` and `.digest-item-source`) to establish clear visual hierarchy over the detail and page-link lines.
   - Add `:focus-visible` ring (`outline: 2px solid var(--accent-ink); outline-offset: 2px`) to `.digest-dialog button` and `.digest-item-link`.
   - Align `.digest-dialog button:active:not(:disabled)` (`daily-digest.css:106`) from `scale(0.97)` to `scale(0.985)` to match `FlowStage` and `FlashcardSession`.
4. **Localize raw Chinese error/status strings for EN mode (`DailyDigestModal.tsx:61, 159, 179, 184, 187, 222, 224`):**
   - Strings like `'无法获取日报'`, `'日报读取失败，请重试'`, `'已生成本地邮件文件 (.eml)。'`, `'日报设置已保存'`, `'保存或发送失败'`, `'已复制 Markdown，含原页链接'`, and `'无法复制，请允许浏览器访问剪贴板后重试'` are hardcoded in ZH. Ensure all have EN dictionary entries or `locale === 'en'` fallbacks so EN users never see untranslated Chinese banners.
