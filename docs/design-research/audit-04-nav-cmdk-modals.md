# Audit 04 — Masthead, CommandPalette & Dialogs

> **Scope**: `src/components/workspace-nav.css`, `src/components/CommandPalette.tsx`, `src/components/command-palette.css`, `src/components/PersonalApi.tsx`, `src/components/study-account.css`
> **Standard**: `DESIGN.md` (Editorial Swiss Atelier: Linear / Readwise Reader / Heptabase) + 6 hard guards in `src/tests/v5-visual-guards.test.mjs`
> **Constraints**: Zero new npm dependencies; `src/` untouched during audit; all recommendations preserve all 6 v5 visual guards.

---

## Executive Summary & Systemic Patterns

1. **Monochrome Primary → Cobalt Hover Jump (4 places)**: Neutral `--primary-fill` buttons (`#161618` / `#FAFAFA`) flash blue (`var(--accent-hover)`) on `:hover` across `workspace-nav.css`, `command-palette.css`, and `study-account.css`. Hover should stay monochrome (`color-mix(in srgb, var(--primary-fill) 86%, var(--paper))`).
2. **Stale/Missing Exit Motion**: `CommandPalette` exits with `--ease-out` instead of `--ease-exit` (and mobile sheet drops the slide-down exit), Avatar popover has zero exit animation, `ShortcutHelpDialog` has zero enter/exit motion, and `StudyAccount` unmounts abruptly before any exit curve can play.
3. **390px Touch Target & Alignment Drift**: Mobile avatar circle (`44px`) sits unevenly beside `36px` bar controls inside a `48px` masthead while `.bar-avatar-byok-dot` stays pinned at `top: 3px; right: 3px`. `CommandPalette` mobile close/empty buttons are `38px`. `StudyAccount` toolbar/auth buttons are missing from `@media (pointer: coarse)` `44px` rules.
4. **Raw Glyph Controls**: ASCII/typographic `×`, `✓`, `+`, and `?` glyphs are used instead of Lucide icons in `PersonalApi.tsx` and `study-account.css`, creating vertical centering jitter across PingFang SC / Inter / Segoe UI.
5. **Re-open State Bug**: `CommandPalette` does not clear `closingRef.current` / `closing` when `open` flips back to `true`, risking a stuck `data-closing="true"` (`pointer-events: none`) modal after rapid `Esc` → `⌘K`.

---

## 1. Masthead & Avatar Menu (`src/components/workspace-nav.css`)

- **P1 | `src/components/workspace-nav.css:202-204`** — Dead active border on Focus button: `.bar-control` sets `border: 0` (line 141), so `.bar-focus[aria-pressed="true"] { border-color: var(--lumen-cool-ink); }` renders nothing; the active focus state relies only on icon color.
  - **Fix**: Add `border: 1px solid var(--lumen-cool-ink); background: color-mix(in srgb, var(--lumen-cool-ink) 9%, transparent);` (uses `--lumen-cool-ink` to pass v5 guard 4) so active focus reads clearly in all 4 appearance modes.
- **P1 | `src/components/workspace-nav.css:243-249`** — BYOK status dot floats off-target on mobile and lacks cutout ring: `.bar-avatar-byok-dot` is positioned at `top: 3px; right: 3px` with no ring against the avatar edge, and when `summary` expands from `32px` to `44px` on mobile/coarse (`lines 491-493, 504-508`), the dot drifts into the outer corner of the hit box.
  - **Fix**: Add `box-shadow: 0 0 0 2px var(--paper);` and align mobile coordinates (`top: 7px; right: 7px;` when `summary` is `44px`) so the dot always hugs the avatar silhouette cleanly in light, dark, pure-white, and OLED-black.
- **P1 | `src/components/workspace-nav.css:481-510`** — Mobile 390px masthead vertical misalignment: On `<= 520px`, sibling `.bar-control` buttons are `36px` tall while `.bar-avatar-menu > summary` is `44px` tall inside a `48px` bar, leaving only `2px` vertical margin and breaking the horizontal optical midline.
  - **Fix**: Keep the rendered avatar disc at `32px–34px` centered inside a `44px × 44px` transparent tap box (or `padding: 5px; background-clip: content-box; width: 44px; height: 44px;`), keeping visual rhythm locked to `48px` with zero vertical cramp.
- **P1 | `src/components/workspace-nav.css:154-160, 326-329`** — Flat/legacy raised command trigger chrome: `.bar-command-trigger` uses legacy `--pw-hairline` / `--pw-control-rest` / `--pw-raised` with identical border and shadow in rest and hover states.
  - **Fix**: Normalize to DESIGN.md §2 & §4 tokens: rest `border: 1px solid var(--line); background: var(--surface); box-shadow: none;`, hover `border-color: var(--line-strong); background: var(--elevated);`.
- **P1 | `src/components/workspace-nav.css:251-278`** — Avatar popover lacks exit motion and crowds bilingual labels: `width: 224px` wraps/tightens English labels inside `.bar-avatar-popover`, closing snaps out in `0ms`, and `inset 0 1px 0 var(--edge-highlight)` stacks an extra bevel on `--glass-3-bg`.
  - **Fix**: Use `min-width: 236px; max-width: min(296px, calc(100vw - 24px)); padding: 5px; box-shadow: var(--shadow-3);` (keep `backdrop-filter: var(--glass-3-filter)` for v5 guard 1) and add a `data-closing="true"` exit animation (`120ms var(--ease-exit)` to `opacity: 0; transform: translateY(-4px) scale(0.98)`).
- **P1 | `src/components/workspace-nav.css:379, 464`** — Primary CTA monochrome-to-blue hover flash: `.flow-return-capsule__resume:hover` and `.review-list-drawer__sprint:hover` jump from `--primary-fill` (`#161618` / `#FAFAFA`) to `--accent-hover` (cobalt blue).
  - **Fix**: Replace with `background: color-mix(in srgb, var(--primary-fill) 86%, var(--paper));`.
- **P2 | `src/components/workspace-nav.css:76-94`** — `.bar-reader-reveal-zone` is only `18px` tall, which is too narrow to tap reliably on touch devices when the reading masthead auto-hides.
  - **Fix**: Expand hit area with a transparent `::after` (`inset: 0 -16px -14px;`) while keeping the visible pill compact.
- **P2 | `src/components/workspace-nav.css:180`** — Wordmark leaf hover `transform: rotate(-7deg) scale(1.06)` feels bouncy/playful rather than Swiss architectural restraint (DESIGN.md §5).
  - **Fix**: Tone down to `transform: scale(1.03);` (no rotation).
- **P2 | `src/components/workspace-nav.css:190-198`** — `.bar-kbd-hint` uses `font-size: 10.5px` (below the 11px readability floor) and lacks keycap lip depth.
  - **Fix**: Bump to `font: 500 11px/1 var(--font-code, monospace); height: 18px; box-shadow: 0 1px 0 var(--line);` matching `.cmd-kbd`.
- **P2 | `src/components/workspace-nav.css:349-400`** — Flow Return Capsule uses `border-radius: 999px` across outer capsule, resume CTA, and dismiss button (Pill Soup drift from DESIGN.md §4).
  - **Fix**: Use `border-radius: 10px` on `.flow-return-capsule` (`border: 1px solid var(--line); background: var(--paper);`) and `border-radius: 8px` on `.flow-return-capsule__resume` / `__dismiss`.
- **P2 | `src/components/workspace-nav.css:540-544`** — `.question-price button, .question-price a` use `min-height: 26px` (undersized touch target on mobile).
  - **Fix**: Raise to `min-height: 36px` under `@media (max-width: 767px), (pointer: coarse)`.

---

## 2. CommandPalette (`src/components/CommandPalette.tsx` & `src/components/command-palette.css`)

- **P1 | `src/components/CommandPalette.tsx:271-290`** — Rapid re-open stale-closing bug: `useEffect` on `[open]` resets `query` and `activeIndex`, but never clears `closeTimerRef.current`, `closingRef.current`, or `closing`. If a user hits `Esc` and immediately re-opens via `⌘K` (outside `controllerRef.toggle`), the dialog can stay frozen with `data-closing="true"` and `pointer-events: none`.
  - **Fix**: Inside `if (open)`, immediately clear `closeTimerRef.current`, set `closingRef.current = false; setClosing(false);`.
- **P1 | `src/components/command-palette.css:113-135, 353-358`** — Flat active highlight with no Linear/Raycast glide pill: `.cmd-item.is-active` toggles background per row (`140ms`), which flickers during rapid `ArrowDown` holds or pointer sweeps.
  - **Fix**: Render a single absolutely positioned `.cmd-active-pill` inside `.cmd-list` whose `transform: translateY(${top}px)` and `height: ${h}px` follow the active `.cmd-item` ref (`transition: transform 110ms var(--ease-out), height 110ms var(--ease-out); background: var(--wash-strong); border-radius: 6px; border: 1px solid var(--line); pointer-events: none;`), making `.cmd-item` background transparent. Disable transition under `prefers-reduced-motion`.
- **P1 | `src/components/command-palette.css:160-175`** — Flat `.cmd-kbd` keycap pills: `border: 1px solid var(--line-strong); background: var(--surface);` with no tactile bottom lip reads like generic gray tags.
  - **Fix**: Set `min-width: 22px; height: 22px; padding: 0 5px; box-shadow: 0 1px 0 var(--line-strong);` and brighten border/text when inside `.cmd-item.is-active` (`border-color: var(--control-line); color: var(--ink);`).
- **P1 | `src/components/command-palette.css:375-380`** — Wrong exit easing curve & missing mobile sheet slide-out: `dialog.cmd-dialog[open][data-closing="true"]` uses `130ms var(--ease-out)` with opacity-only fade on both desktop and mobile (violates DESIGN.md §5 `--ease-exit` rule).
  - **Fix**: Desktop (`>= 768px`): `animation: cmd-palette-out 120ms var(--ease-exit) both;` (`to { opacity: 0; transform: translateY(-4px) scale(0.985); }`). Mobile (`<= 767px`): `animation: cmd-sheet-out 130ms var(--ease-exit) both;` (`to { opacity: 0; transform: translateY(28px); }`).
- **P1 | `src/components/command-palette.css:359-363`** — Double stacked accent underline on search focus: `.cmd-input-row:focus-within` combines `border-bottom-color: var(--accent)` AND `box-shadow: inset 0 -1px 0 var(--accent)`, creating a harsh `2px` blue line inside a quiet glass dialog.
  - **Fix**: Drop `box-shadow` and use a single crisp `1px` line: `border-bottom-color: color-mix(in srgb, var(--accent) 55%, var(--line-strong));`.
- **P1 | `src/components/CommandPalette.tsx:962-975`** — Active row icon stays flat & query substring matches are unhighlighted: Icons render identically in rest/active states, and typed query tokens are invisible inside long titles/subtitles.
  - **Fix**: Style `.cmd-item > svg { color: var(--muted); flex: none; transition: color 120ms var(--ease-out); }` and `.cmd-item.is-active > svg { color: var(--accent-ink); }`. Add a lightweight dependency-free match highlighter wrapping matching substrings in `<mark className="cmd-match">` (`background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--ink); font-weight: 600; border-radius: 2px;`).
- **P1 | `src/components/command-palette.css:225`** — `.cmd-empty-btn.is-primary:hover` jumps from `--primary-fill` to cobalt `--accent-hover`.
  - **Fix**: Change to `background: color-mix(in srgb, var(--primary-fill) 86%, var(--paper));`.
- **P2 | `src/components/command-palette.css:15, 18-28`** — Hardcoded `box-shadow` RGB alpha instead of `var(--shadow-3)` token.
  - **Fix**: Replace with `box-shadow: var(--shadow-3);` for 100% consistency across light / dark / pure-white / OLED-black.
- **P2 | `src/components/command-palette.css:337-340, 421-425`** — Mobile close icon (`38px`) and `.cmd-empty-btn` (`38px`) fall under `44px` touch target.
  - **Fix**: Raise to `min-width: 44px; min-height: 44px;` inside `@media (max-width: 767px)`.
- **P2 | `src/components/command-palette.css:365`** — Unconditional top `mask-image` fades the first group header (`此刻最该做的 3 件事`) even when `scrollTop === 0`.
  - **Fix**: Gate top fade on `data-scrolled="true"` updated from `listRef` scroll event (always keep bottom fade when scrollable).
- **P2 | `src/components/CommandPalette.tsx:990-1035` & `src/components/command-palette.css:256-312`** — `ShortcutHelpDialog` has zero enter/exit motion and no mobile bottom-sheet layout at `<= 767px`.
  - **Fix**: Share `cmd-palette-in` / `cmd-sheet-in` and the bottom-sheet breakpoint rules with `.cmd-kbd-dialog`.
- **P2 | `src/components/CommandPalette.tsx:983`** — Footer always prints `⌘K / Ctrl+K` instead of OS-aware single shortcut.
  - **Fix**: Detect Apple platform on mount and display `⌘K` on macOS/iOS vs `Ctrl K` on Windows/Linux.

---

## 3. Provider & Model Source Modal (`src/components/PersonalApi.tsx`)

- **P1 | `src/components/PersonalApi.tsx:1006-1017, 1319, 1384, 1859`** — Raw text glyphs (`×`, `✓`, `+`) instead of crisp vector icons: Preset search clear (`line 1011`), modal close (`line 1859`), model chip toggle (`line 1319`), and probe result badges (`line 1384`) use raw characters that shift vertically across CJK/Latin fallback fonts.
  - **Fix**: Replace with Lucide `<X size={14} />` / `<X size={18} />`, `<Check size={13} />`, and `<Plus size={12} />` (already imported from `lucide-react` at lines 22-33).
- **P1 | `src/components/PersonalApi.tsx:1845-1859`** — Missing backdrop click-to-dismiss on `<dialog className="personal-dialog">`: Unlike `CommandPalette` and `StudyAccount`, clicking outside the modal does nothing. Also no visual feedback when `Escape` is blocked by `busy`.
  - **Fix**: Add `onClick={e => { if (e.target === e.currentTarget && !busy) close(); }}` (with bounding-rect check for nested `<select>` popups) and render a brief subtle status hint when `onCancel` prevents closing during an active request.
- **P1 | `src/components/PersonalApi.tsx:1932-1934`** — Unstyled text-only loading state (`正在读取此账户的配置…`): Opening the modal flashes a bare line of text, then snaps vertically when provider cards hydrate.
  - **Fix**: Render 2 placeholder skeleton rows matching `.vault-row-card` height (`~74px`, `background: var(--wash); border: 1px solid var(--line); border-radius: 10px;`) or an inline `<Loader2 />` / `pw-spin` indicator (whitelisted in v5 guard 2).
- **P1 | `src/components/PersonalApi.tsx:2010-2025`** — High action density on `.vault-row-card` at 390px mobile: Each card packs 4–5 controls inline (`启用`/`当前启用`, `主线路`/`备用 · N`/`设置备用`, `编辑`, `Trash2`), plus icon, title, 2 badges, meta, and `LatencyPill`.
  - **Fix**: Keep primary status (`当前启用` / `启用`) + `编辑` on the main row; give mobile `< 600px` a clean separated action footer row (`border-top: 1px solid var(--line); padding-top: 8px;`) so names and models never squash into single-character wraps.
- **P1 | `src/components/PersonalApi.tsx:149`** — Raw `<span aria-hidden="true">?</span>` inside `倍率明细` `<summary>`.
  - **Fix**: Replace with Lucide `<ChevronRight size={13} className="personal-advanced-chevron" aria-hidden="true" />` matching the disclosure grammar used at `line 1419`.
- **P2 | `src/components/PersonalApi.tsx:1919-1922`** — Persistent error banner above `tabpanel` with no dismiss or retry control when an `activateProfile` / `deleteProfile` action fails.
  - **Fix**: Pair the alert text with a compact dismiss `<button>` (`aria-label={t('关闭提示')}`) and keep `aria-live="polite"` / `role="alert"`.
- **P2 | `src/components/PersonalApi.tsx:293-301`** — Custom inline `<Eye />` SVG duplicates Lucide `Eye` / `EyeOff`, producing inconsistent stroke weight next to `Search`, `Pencil`, `Trash2`, and `ArrowLeft`.
  - **Fix**: Import `Eye` and `EyeOff` from `lucide-react` (`size={16}`).
- **P2 | `src/components/PersonalApi.tsx:2151-2167`** — `LatencyPill` uses pill framing for status metadata instead of quiet dot + text (DESIGN.md §0.3 anti-pill-soup).
  - **Fix**: Render as a subtle `6px` status dot (`--success` / `--warning` / `--error`) + `tabular-nums` label (`快 · 420ms`).
- **P2 | `src/components/PersonalApi.tsx:2358, 2365-2368`** — Unlocked `VaultSync` reveals raw `<code>{p.key}</code>` with no copy button, and renders destructive `删除云端备份` as an unstyled default button.
  - **Fix**: Add a Lucide `Copy` icon button next to the revealed key and style `删除云端备份` as a quiet `--error` ghost button that expands an explicit confirmation strip.
- **P2 | `src/components/PersonalApi.tsx:1505-1540`** — Verbose 2-line privacy copy pushes the primary submit button (`保存并使用`) down in tall edit forms.
  - **Fix**: Keep `.personal-footer` sticky at the bottom of `.personal-content` with a `1px solid var(--line)` top hairline and tighten the note to one scannable line.
- **P2 | `src/components/PersonalApi.tsx:1940`** — `添加供应商` button disables silently at `profiles.length >= 20`.
  - **Fix**: Add `title={profiles.length >= 20 ? t('最多保存 20 个供应商配置') : undefined}`.

---

## 4. Account & Credits Drawer (`src/components/study-account.css`)

- **P1 | `src/components/study-account.css:20-26`** — Missing drawer exit motion: `.study-account[open]` slides in smoothly (`translateX(20px)`, `220ms var(--ease-out)`), but closing unmounts `StudyAccount` immediately (`PersonalApi.tsx:2140`), cutting the drawer off in `0ms`.
  - **Fix**: Add a `data-closing="true"` state (`130ms var(--ease-exit)` translating to `translateX(20px)` + backdrop fade out) before calling `onClose()`.
- **P1 | `src/components/study-account.css:49-50, 189, 204-210`** — Incomplete `44px` touch target coverage on `@media (pointer: coarse)`: `.study-account__close`, `.study-account__footer button`, and `.study-account__pagination button` expand to `44px`, but `.study-account__toolbar button` (`32px`) and `.study-account__auth a / button` (`34px`) do not.
  - **Fix**: Add `.study-account__toolbar button` and `.study-account__auth :is(a, button)` to the `@media (pointer: coarse)` `min-height: 44px` rule.
- **P1 | `src/components/study-account.css:67, 213-215`** — Conflicting `.study-account__today` border rule + square inner progress bar cap: Line 67 defines bordered/washed `.study-account__today`, then line 213 resets it back to transparent/borderless. Meanwhile `.study-account__meter span` lacks `border-radius: inherit;`, producing a flat square end inside a rounded `4px` track.
  - **Fix**: Remove the dead border/background override on `.study-account__today`, add `border-radius: inherit;` to `.study-account__meter span`, and switch to `--lumen-aurora-ink` when progress hits `100%`.
- **P1 | `src/components/study-account.css:113-118`** — `.study-account__footer button:hover` flashes monochrome `--primary-fill` to blue `--accent-hover`.
  - **Fix**: Replace with `background: color-mix(in srgb, var(--primary-fill) 86%, var(--paper));`.
- **P1 | `src/components/study-account.css:122, 205`** — Duplicate `@media (prefers-reduced-motion: reduce)` blocks loaded with `!important`.
  - **Fix**: Consolidate into one clean block at the bottom of the file without `!important` (except where genuinely needed to beat inline transitions), ensuring drawer/backdrop/meter/disclosure all resolve to static state.
- **P2 | `src/components/study-account.css:35-38, 75`** — Display headings (`h2` at `19px`, `h3` at `18px`) lack negative tracking (`letter-spacing: -0.02em`), making headings feel slightly loose next to compact Swiss tables.
  - **Fix**: Add `letter-spacing: -0.02em;` on `.study-account__header h2` and `letter-spacing: -0.015em; font-weight: 600;` on `.study-account h3` (integer weight).
- **P2 | `src/components/study-account.css:39-44`** — `.study-account__close` styles a raw `×` glyph (`font: 22px/1 var(--font-sans)`).
  - **Fix**: Swap to Lucide `<X size={18} />` in `StudyAccount.tsx` and remove font-size sizing in CSS.
- **P2 | `src/components/study-account.css:125`** — Missing `lining-nums` on `.study-account__balance dd, .study-account__credit, .study-account__today strong, .study-account__ledger time`.
  - **Fix**: Use `font-variant-numeric: tabular-nums lining-nums;`.
- **P2 | `src/components/study-account.css:170-172`** — Disclosure chevron shifts off-axis when toggling (`rotate(45deg) translateY(-1px)` → `rotate(225deg) translateY(-1px)`).
  - **Fix**: Center with `transform-origin: center; transform: rotate(45deg);` → `rotate(-135deg);` (or swap to Lucide `ChevronRight` rotated `90deg`).
- **P2 | `src/components/study-account.css:187-191`** — `.study-account__auth` gives `"退出登录"` identical bordered-button weight as `"登录方式"` and `"积分管理"`.
  - **Fix**: Style the logout form button as a subtle ghost button with `--error` tint on hover.
- **P2 | `src/components/study-account.css:10`** — In OLED-black mode, `border-left: 1px solid var(--line)` provides weak drawer seam contrast against the dark backdrop.
  - **Fix**: Add `:root[data-background="black"] .study-account { border-left-color: var(--line-strong); }`.
- **P2 | `src/components/study-account.css:192-199`** — Dead CSS: `.study-account__appearance` and `.account-appearance-link` are unused in `src/components/StudyAccount.tsx` (verified lines 1–307).
  - **Fix**: Remove unused rules during implementation pass (confirm no external reference first).

---

## 5. V5 Visual Guards Compliance Check

| Guard | Status in Current Slice | Post-Fix Compliance |
|---|---|---|
| 1. Tokenized `backdrop-filter` (`var(--glass-1\|2\|3-filter)`) | Pass (`workspace-nav.css:264-265`, `command-palette.css:26-27`, `study-account.css:23-24`) | Preserved — no literal `blur(...)` introduced |
| 2. Infinite animation 8-item whitelist | Pass (`pw-light-rail` used in `PersonalApi.tsx:1400, 1953`) | Preserved — reuse `pw-spin` if adding spinner |
| 3. `.reader-page` paper red line | Pass (no reader-page rules in this slice) | Preserved |
| 4. `--lumen-*-ink` on all stroke/border/outline | Pass (`workspace-nav.css:203`, `study-account.css:67, 133`) | Preserved — explicit `--lumen-cool-ink` / `--lumen-aurora-ink` |
| 5. 5 focus anti-AFK telemetry class names | Pass (not touched in this slice) | Preserved |
| 6. `--masthead-h` owned solely by `workspace-nav.css` | Pass (`workspace-nav.css:4-5, 59, 476, 479, 488`) | Preserved |
