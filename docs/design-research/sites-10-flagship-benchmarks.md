# Slice 10: Flagship Benchmarks (Linear, Readwise Reader, Heptabase, Raycast, Craft + v0/Lovable/Cursor/Claude Code)

> **Scope**: Real product UI craft extracted from `linear.app`, `readwise.io/read`, `heptabase.com`, `raycast.com`, `craft.do`, plus AI-native interface patterns from `v0`, `Lovable`, `Cursor`, and `Claude Code`.
> **Focus**: CommandPalette polish, spatial note-graph ergonomics, side-by-side AI margin UX, and calm review sanctuaries.
> **Guardrails**: Zero new npm packages; `backdrop-filter` only `var(--glass-1|2|3-filter)`; `infinite` animations strictly within the 8-item whitelist; `.reader-page` paper red line; integer font weights `400/500/600/700`; `--masthead-h` defined only in `workspace-nav.css`.

---

## 1. Layout Proportions, Grids & Hairline Rhythms

- **Linear (`linear.app`)**:
  - **1px Hairline Structure**: Separates dense lists, sidebars, and headers with `1px solid var(--line)` (`rgba(20,20,22,0.085)` light / `rgba(255,255,255,0.085)` dark) rather than heavy drop shadows.
  - **Single-Baseline Chrome**: Top toolbars stay locked to `44px–48px` with zero vertical stair-stepping.
- **Raycast (`raycast.com`)**:
  - **Gravitational Search Core**: Command palette input is scaled up (`48px–54px` height, `15px–16px` font) relative to compact `36px–40px` result rows, anchoring visual focus immediately.
  - **Contextual Action Bar (`⌘K` Footer)**: Secondary actions sit in a `36px` bottom bar (`1px solid var(--line)` top border) with keycap hints (`↵`, `⌘K`, `Esc`) instead of cluttering every row with action buttons.
- **Readwise Reader (`readwise.io/read`)**:
  - **Paper-First Proportions**: Reading column max-width `64ch–72ch` with generous outer margins; when wide enough, notes/tags dynamically dock into the right margin adjacent to the anchor paragraph.
  - **Collapsible Sidebars (`[` / `]`)**: Chrome recedes completely on demand so content owns 100% of the viewport.
- **Heptabase (`heptabase.com`)**:
  - **Atomic Card + Spatial Canvas**: Reusable atomic cards (`min-width: 240px`, `max-width: 340px`, `10px–12px` radius) grouped inside colored/hairline sections on an infinite canvas, paired with a distraction-free Focus Mode.
- **Craft (`craft.do`)**:
  - **Editorial Document Rhythm**: Generous vertical breathing room between blocks (`12px–16px`), clean nested card-pages, and soft pastel/paper surfaces that prevent visual fatigue during long sessions.

---

## 2. Typography Craft

- **Weight & Tracking Discipline**:
  - **Integer Weights Only**: `400` (body), `500` (UI labels/buttons), `600` (section/card titles), `700` (hero display).
  - **Dark Mode Optical Tracking**: Raycast uses slight positive tracking (`+0.01em` to `+0.02em`) with `font-weight: 500` on dark surfaces to prevent halation/bleeding, while Linear uses tight negative tracking (`-0.025em` to `-0.04em`) on large display headings.
- **Editorial + Mono Pairing**:
  - **Craft / Readwise**: Serif (`--font-serif`) reserved for editorial quotes, document excerpts, and calm review prompts; Sans (`--font-sans`) for chrome.
  - **Linear / Raycast / Cursor**: `JetBrains Mono` (`--font-code`) with `font-variant-numeric: tabular-nums lining-nums` for page indices, shortcut `kbd` caps, diff line numbers, and review counters.

---

## 3. Concrete CSS & Motion Recipes

1. **Raycast-Grade Keycap & Opacity Hover (`CommandPalette`)**:
   - Transition row hover via background wash + opacity (`transition: background-color 110ms var(--ease-out), opacity 110ms var(--ease-out)`) instead of harsh color swaps.
   - Physical `kbd` keycaps: `border-radius: 4px; padding: 2px 5px; font-family: var(--font-code); font-size: 11px; border: 1px solid var(--line-strong); box-shadow: inset 0 -1px 0 var(--line-strong);`.
2. **Fast-Exit / Snappy-Enter Modal & Palette Choreography**:
   - Enter: `cubic-bezier(0.22, 1, 0.36, 1)` (`160ms–180ms`, `scale(0.98) -> scale(1)` + `opacity: 0 -> 1`).
   - Exit: `cubic-bezier(0.4, 0, 1, 1)` (`110ms–130ms`)—never use long-tail springs on `exit` so `AnimatePresence mode="wait"` never stalls.
3. **Liquid Glass Floating Chrome (Non-Paper Only)**:
   - Apply `backdrop-filter: var(--glass-2-filter); -webkit-backdrop-filter: var(--glass-2-filter);` with a `1px solid var(--line-strong)` optical rim and subtle top specular highlight (`inset 0 1px 0 rgba(255,255,255,0.08)` in dark mode) strictly on floating palettes/modals—never on `.reader-page`.
4. **Cursor / Claude Code Side-by-Side AI Margin UX**:
   - **Streaming + Source Anchoring**: Stream AI responses into the right margin (`MarginPanel`) with inline clickable source badges (`p.14`, `§2.1`) that scroll-highlight the corresponding `.reader-page` block; show explicit `Accept / Insert to Note / Dismiss` actions rather than auto-mutating user notes.
5. **Tactile Press Micro-State**:
   - `:active { transform: scale(0.985); transition: transform 60ms var(--ease-out); }` on primary buttons, flashcard rating keys (`1–4`), and command rows.

---

## 4. Anti-AI-Slop Rules Observed

- **No Pill Soup**: Linear, Raycast, and Readwise render static metadata (timestamps, page counts, tags) with plain typography + `·` separators, reserving bordered pills strictly for interactive filters or `kbd` caps.
- **No Double Borders**: Never stack `border: 1px solid` with `box-shadow: 0 0 0 1px`.
- **No Decorative Hover Bounce**: Static list rows and toolbar icons never `translateY(-2px)` or emit colored glow shadows on hover.
- **No Generic 2×3 Icon Grids**: Heptabase and Linear embed real, legible micro-UI specimens (live cards, keyboard-navigable lists, diff blocks) instead of placeholder icon+title+blurb boxes.

---

## 5. Direct Actionable Upgrades Mapped to Pagewise Surfaces

| Pagewise Surface | Benchmark Source | Concrete Upgrade (Respecting `DESIGN.md` & Visual Guards) |
|---|---|---|
| **`CommandPalette`** | Raycast + Linear | Scale search input to `48px` with `15px` font; add a `36px` bottom action bar (`↵ Open`, `⌘K Actions`, `Esc Close`) with physical `4px`-radius `kbd` caps; use `110ms` opacity/wash hover and `120ms --ease-exit` close. |
| **`MarginPanel` & `Reader`** | Readwise Reader + Cursor | Dock AI Q&A and margin notes beside the active `.reader-page` paragraph without touching `.reader-page` filters; render clickable `tabular-nums` page/section anchors (`p.12`) and explicit `Save to Notebook` / `Dismiss` actions. |
| **`Graph`** | Heptabase | Keep atomic knowledge cards at `10px–12px` radius with `1px solid var(--line-strong)` and `--lumen-*-ink` edges; add a Focus Mode toggle that dims non-adjacent nodes via `opacity` rather than heavy blur. |
| **`FlowStage` & `Flashcards`** | Readwise Daily Review + Craft | Treat as a calm review sanctuary: `64ch` max-width prompt, `tabular-nums` progress hairline (`2px`), keyboard `1–4` tactile press feedback (`scale(0.985)`), and zero decorative particles. |
| **`DailyDigest` & `Notebook`** | Craft + Claude Code | Pair `--font-serif` for quoted excerpts with `--font-sans` chrome; replace pill-heavy metadata with `·`-separated `12px` `--muted` text; use `1px solid var(--line)` dividers. |
| **`Modals` & `StudyHome`** | Linear + v0 | Use `var(--glass-2-filter)` only on modal backdrops/shells, `14px–18px` window radius, and single-owner `1px solid var(--line-strong)` borders. |
