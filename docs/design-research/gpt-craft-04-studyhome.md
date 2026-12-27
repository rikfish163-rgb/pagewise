# StudyHome editorial polish blueprint

**GPT-Craft-Spec-04 · 2026-12-27 · implementation handoff**

## Direction

The home should read in three beats: **what to do now → where I left off → what’s on the shelf**. Use one high-contrast action per state, a single ruled review surface, and a document index where the first page or file silhouette provides the texture. Treat the ring as an instrument that reports state. Treat the empty-state drawing as a diagram of the first action.

| Reference | Apply to Pagewise | Leave out |
|---|---|---|
| Minimal Gallery | Align headline, rules, and shelf copy to one editorial grid. Use a single generous margin around the briefing and compact spacing within rows. | Portfolio-scale typography and empty feature panels. |
| Mobbin | Keep mobile scope visible, use one native project sheet, reserve stable count and action columns, and check overflow with the keyboard and touch. | Product skin, navigation patterns owned by the workspace masthead, and gesture-only actions. |
| Readwise Reader | Lead with the next reading or review action, then expose exact page, course, and provenance as quiet type. | A filter-heavy inbox or a duplicate navigation stack. |
| SmoothUI and Kinetics | Reuse `SpringPill` for shared selection, use a fast opacity exit for removed review rows, and keep the action feedback local to the control. | Entrance choreography on routine project changes, hover springs on cards, or imported components. |
| Kitbitz and 3D Icons | Give a small paper object volume with a folded edge and one offset face. Draw it from original SVG geometry. | Asset-pack graphics, plastic highlights, orbiting shapes, and generated decoration. |

Reference index and product benchmarks: [DESIGN_RESOURCES.md](../DESIGN_RESOURCES.md) · [DESIGN.md](../../DESIGN.md) · [workspace visual contract](../../src/DESIGN.md).

## State audit and target composition

Line anchors refer to the inspected working tree. This is a source audit and implementation spec. The proposed visuals have no rendered baseline comparison or post-change screenshots.

| State / source anchor | Remaining friction | Target at normal text size |
|---|---|---|
| One topic, [StudyHome.tsx L1064–1074, L1165–1336](../../src/components/StudyHome.tsx#L1064) | `data-compact` covers zero topics only. One topic inherits the full queue scaffold, repeats estimated minutes and Start/Drill as competing actions, and leaves the dock column tall. | One surfaced topic with an 18/24 title, a single estimate, an unboxed reason and evidence, a filled session Start, and quiet scoped Drill/Overflow. Preserve all actions when evidence expands. |
| Two or three priority items, [StudyHome.tsx L1187–1329](../../src/components/StudyHome.tsx#L1187), [CSS L629–969](../../src/components/study-home.css#L629) | Header, topic, course and duration share baselines that collapse irregularly on wrap. Negative row margins pull rules out of alignment. The full-row hover implies a click, identical nested-outline controls flatten rank, and the menu grows left from an early overflow trigger. | Set the top item at 17/23 semibold, the remainder at 15/21 semibold, keep duration in a right rail, and let actual DOM order express priority. Keep one Start in the footer and align all menus to the trailing inner edge. |
| Retain-only, [StudyHome.tsx L1361–1382](../../src/components/StudyHome.tsx#L1361) | Uses the completion wrapper, repeats the layers icon, and can repeat the estimated session around the ring. | One title, due count and short active-recall line. Show one filled Start. Retain the same cool ring and the same route. |
| Cold start, [StudyHome.tsx L1033–1059, L1383–1404](../../src/components/StudyHome.tsx#L1033) | Full dashed ring and generic Sparkles/read copy feel like an indeterminate task. The compact copy treats reading and executable probes alike, while the ring can start a different action. | For reading-only, center `阅读 / Read`, show the actual `readingDoc` title and existing checkpoint if present, and open it from both controls. If an executable cold probe exists, title, button and ring all refer to that session and use the existing `launchFlow()` path. |
| Empty library / empty project / empty review, [StudyHome.tsx L1458–1479, L1621–1675](../../src/components/StudyHome.tsx#L1458) | A narrow centered dropzone places the whole stack at equal weight. The fenced sample tile competes with import. Circular badges inflate the guide. Empty review repeats the entry story across up to four button boxes. | Left-align the upload brief, place the drafting spot in the desktop trailing column, and put the real sample in a ruled row. Keep the guide for first use and empty review. In a scoped empty project, surface project import with only then-applicable help. |
| Caught up, [StudyHome.tsx L1338–1360](../../src/components/StudyHome.tsx#L1338) | Check and all-aurora badge repeat the same signal. The digest exists only through the ring despite a visible re-test button. | A still aurora ring with check, an ink heading, and a visible quiet `今日成长` action when available. Keep `再自测 3 分钟` secondary and let Resume be the natural continuation below. |
| Offline and loading, [StudyHome.tsx L873–900, L1143–1165](../../src/components/StudyHome.tsx#L873) | Two offline indicators can disagree because the dock uses `lumenState` and the header uses `queue?.offline`. Loading repeats its copy in two places. A blank neutral ring can still announce Start, and the generic read line hides the offline distinction. | Put one loading/offline message in the briefing heading. Show only verified local due counts in offline status. Pair offline readiness with a clear read/local review action and a neutral track. Treat loading as a static status, with the existing visible shelf and Resume still usable. |
| Long lists and review subviews, [StudyHome.tsx L1421–1569](../../src/components/StudyHome.tsx#L1421) | Priority band capsules, bordered source chips and repeated card frames weigh more than the question. Empty review, an open explanation and its notes can crowd the same column. | Real question on a ruled row, small source index, plain band text, and one source margin for expanded material. Keep the FlashcardSession component and existing view ownership. |
| 390px, [CSS L2190–2344](../../src/components/study-home.css#L2190) | Two header controls squeeze long course names. A 56px ring still contains a localized 9px caption. Full budget copy sits beside it. Shelf gaps are 6px controls with wider invisible hit areas that can overlap the menu. | Two-row header, one-line 56px ring center, budget on its own full-width line when present, and physically distinct 44px touch targets. Keep the first topic and its action in the first viewport for reference-length content. |
| Light/Dark and white/black, [CSS L54–88, L1185–1190](../../src/components/study-home.css#L54), [lumen-ring.css L23–45, L86–136](../../src/components/lumen-ring.css#L23) | Fixed ambient gradients are unrelated to state. A dark filter changes the sample's paper. The ring breathes the entire SVG, including scaffold and ticks if added naively. | Use `--surface` for the sidebar, `--paper` for content, `--elevated` for open controls. Keep the sample artwork color-native and let one stable ring arc carry state color. Preserve white/OLED tonal separation through the existing line tokens. |

## 1 · Briefing layout and readable queue

**TSX · `StudyHome.tsx` L1033–1409.** Derive from the same render data and retain the `sh-weakness-banner` class, `data-hub="today"`, `data-lumen-state`, and `data-caught-up`. Keep the existing `aria-label` on the outer section and use real `h2` headings inside. Prefer this small render derivation to a parallel state machine:

```tsx
const shownItems = lumenState === 'loading' ? [] : todayPlan.items.slice(0, 3);
const visibleMinutes = shownItems.reduce(
  (sum, item) => sum + Math.max(1, Math.round(item.estimatedMinutes || 2)),
  0,
);
const remainingItems = todayPlan.remainingCount + todayPlan.items.length - shownItems.length;
const heroLayout = shownItems.length > 1 ? 'queue' : shownItems.length === 1 ? 'single' : 'status';
```

- Apply `data-layout={heroLayout}` to the section. Replace the former compact-only spacing rules with layouts below. Use the rendered count and `visibleMinutes` in the queue heading and `remainingItems` in its footer. Expose the headline minute total for 2+ items and the duration beside the one topic for a single item. Keep the heading text, first-level DOM order, priority rules, study plan builders, 3/10/25-minute controls, and existing callback arguments. Task count and session step count retain their respective labels. Move the sort/mastery sentence under the multi-item heading, where it can wrap once independently of the counts. For a single topic, keep mastery as quiet metadata only when the data supplies it. Use `Clock` only next to a number that benefits from a time cue.
- Replace `.sh-today-item-top`’s flex line with a two-column headline and duration grid. Put `.sh-today-course` in a distinct metadata line under the title only when scope is all courses. Keep the dot at the title baseline, in warm/cool/dashed-cool according to `taskKind`. Use `h3` for the topic. Set `overflow-wrap:anywhere` on the topic, course, reason, root-cause text, and source badges. Compute `reason = sanitizeHumanSummary(...)` once per rendered item and omit the paragraph when empty. Use a 58ch reading measure for reason and 64ch for root cause without line clamping. Use a 1px warm-ink leading rule for the root cause and a neutral 1px rule for evidence. Keep source buttons underlined and give each its own line when the provenance wraps. No new data state is needed.
- Keep `.sh-weakness-drill` as a quiet text control with an arrow or the existing target glyph and a `--wash` state. Use `.sh-today-item-actions` as the positioned anchor, with a trailing summary in a separate hit area. Place `.sh-item-overflow-menu` below it, `inset-inline-end:0`, `inline-size:max-content`, `min-inline-size:164px`, `max-inline-size:min(248px, 100%)`. Allow wrapping for translated labels. Keep the raised item stacking when open and test the last row with the next surface below it. Restore focus to its summary after closing for Evidence; put the `aria-expanded` state and `aria-controls` relationship on the evidence action, keep a stable `useId()` prefix plus encoded item key, and open the existing region in document order. For successful feedback that removes the focused row, return focus to the next available row action, or the surviving briefing action if there is no row. Keep the live receipt outside the per-state branches so it can survive the last row being removed, and keep an error visible in the briefing when the library surface is active.
- Use the supplied estimate for `ringDisplayMinutes` and the cap only on the segmented budget control. Visually show compact `3 / 10 / 25` minute labels including a localized unit, with the original full `Up to … minutes` / `最多 … 分钟` labels as each button’s `aria-label`. This retains the full text in SSR. Keep the existing `<SpringPill>` as the first child of the pressed button and the 3 keys unchanged. Align the left dock scope, list and digest links as a plain type group. Separate adjacent metadata with spacing or a middle dot only within a single wrapped unit. Keep scope visible with the project picker providing a full name. Use `min-inline-size:0` and wrap the longest course name on two desktop lines when needed.
- For loading render one `role="status"` heading, omit the duplicate dock note, and render the ring without `onActivate` while the state is loading. For offline render one flat `离线模式 / Offline` signal in the briefing with existing local-read/local-card wording. If the local plan has due cards, use its current launcher and label; otherwise direct the action to `readingDoc` via the existing reading route and keep the offline ring noninteractive. The copy reports cache capability in general and makes no claim that a specific file is cached. Preserve locally derived topic/evidence rows, with their existing row actions and one offline status above them. Keep any local-queue failure visible where status already appears. Use existing translation keys where possible, filling new labels through the existing bilingual message path.
- Give caught-up one real ink `h2` and the check in the ring. Add `今日成长` as the first quiet action, wired to `onOpenDigest` when present, and retain `再自测 3 分钟`. Retain the old Ring fallback for consumers without `onOpenDigest` and label that action accordingly. Cold-start with no executable plan opens `readingDoc` from the ring and visible CTA, with `checkpoints.get(readingDoc.id)` following the current cold-start route. In the executable cold-start branch use the real estimate and `launchFlow()`. Keep retain-only visually distinct via the due count and cool ring, without borrowing the completion check.

**CSS · replace existing desktop/mobile declarations in their owner blocks.** Values below are the intended end state, with selector specificity preserved when merging.

```css
.study-home { scroll-padding-block: 64px 72px; }
.study-home .sh-main { --sh-top: 28px; }
.study-home .sh-header { align-items: end; margin-block-end: 20px; }
.study-home .sh-bento-hero { gap: 12px; margin-block-end: 28px; }
.study-home .sh-weakness-banner { padding: 20px 24px; border: 1px solid var(--line); }
.study-home .sh-weakness-banner[data-layout="single"],
.study-home .sh-weakness-banner[data-layout="status"] { padding-block: 16px; }
.study-home .sh-atelier-hero-grid { grid-template-columns: 164px minmax(0, 1fr); gap: 20px; }
.study-home .sh-ring-dock { min-inline-size: 0; padding-inline-end: 16px; gap: 8px; border-inline-end: 1px solid var(--line); }
.study-home .sh-today-hub { gap: 10px; min-inline-size: 0; }
.study-home .sh-today-heading { font-size: 20px; font-weight: 600; line-height: 1.25; letter-spacing: -.025em; }
.study-home .sh-today-list { border-block: 1px solid var(--line); }
.study-home .sh-today-item { grid-template-columns: 8px minmax(0, 1fr); gap: 10px; padding: 10px 0; margin: 0; border: 0; }
.study-home .sh-today-item + .sh-today-item { border-block-start: 1px solid var(--line); }
.study-home .sh-item-dot { margin-block-start: 8px; }
.study-home .sh-today-item-body { gap: 4px; }
.study-home .sh-today-item-top { display: grid; grid-template-columns: minmax(0, 1fr) max-content; align-items: baseline; gap: 6px 10px; }
.study-home .sh-today-item-top h3 { font-size: 15px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.study-home .sh-today-item:first-child h3 { font-size: 17px; }
.study-home [data-layout="single"] .sh-today-item:first-child h3 { font-size: 18px; line-height: 1.33; }
.study-home .sh-today-course { font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
.study-home .sh-today-item-min { margin: 0; padding: 0; font: 400 11.5px/1.4 var(--font-code); }
.study-home .sh-today-item-actions { position: relative; justify-content: space-between; margin: 2px 0 0; }
.study-home .sh-item-overflow { position: static; }
.study-home .sh-today-footer { gap: 8px 12px; padding: 0; }
```

Delete the old row hover fill and pseudo-separators `.sh-today-course::before`, `.sh-weakness-kicker small::before` where the new metadata line owns spacing. Maintain `--wash`/`--line-strong` hover states for actual controls. Use a 36px desktop session CTA and a 32px overflow target. Put caption and links into a `.sh-ring-context` wrapper and keep the budget sibling. On desktop keep ring, context and budget on successive lines. The following mobile strip fits the 358px main content width at 390px. Under coarse input use the same 44px target minimum even above 767px. Source and evidence expansion may lengthen a row naturally.

```css
@media (max-width: 767px) {
  .study-home .sh-main { padding: 16px 16px 32px; }
  .study-home .sh-weakness-banner[data-layout] { padding: 14px; }
  .study-home .sh-atelier-hero-grid { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .study-home .sh-ring-dock {
    display: grid;
    grid-template-columns: 56px minmax(0, 1fr);
    gap: 6px 12px;
    min-inline-size: 0;
    padding: 0 0 10px;
    border-inline-end: 0;
    border-block-end: 1px solid var(--line);
  }
  .study-home .sh-ring-dock .lumen-ring { grid-row: auto; inline-size: 56px; block-size: 56px; }
  .study-home .sh-ring-dock .sh-ring-links { justify-content: start; }
  .study-home .sh-ring-dock .sh-views { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); justify-self: stretch; }
  .study-home .sh-ring-dock .sh-views button { min-block-size: 44px; }
}
@media (max-width: 767px), (pointer: coarse) {
  .study-home :is(.sh-today-start, .sh-weakness-drill, .sh-today-inline-link, .sh-item-overflow > summary) { min-block-size: 44px; }
  .study-home .sh-item-overflow > summary { inline-size: 44px; }
}
```

## 2 · LumenRing optics and motion budget

**TSX · `LumenRing.tsx` L19–151 and `StudyHome.tsx` L1039–1094.** Add `optics?: 'study-home'` and supply it only from StudyHome. Use `data-optics={optics}` on both interactive and image roots, preserving `data-state`, `data-size`, `layoutId="lumen-ring-hero"`, mask IDs and the 108/88/36/20 API. Generate optics only when `optics === 'study-home' && size === 108`; both 108px callers otherwise retain their existing SVG geometry.

- For the opt-in geometry use a `3.5` active stroke, `radius = 44.5`, `center = 54`, and a `5 4` cold dash. Draw a `1.25` neutral track in loading, `1.75` in offline; use a `1.25` track behind active arcs. Give the solid arc a round cap, the cold arc a butt cap, and retain the mask so the cold dashes reveal along the existing sweep. Keep `--lumen-circ` coupled to the chosen radius and keep the mask stroke wider than the arc. At exactly zero hide the arc explicitly on the opt-in Ring with `data-arc-zero={arcFraction === 0 ? '' : undefined}` to avoid a round-cap speck. For active mastery use `todayPlan.overallMasteryPct / 100` and leave clamping to `LumenRing`; reserve the closed circle for completion or a 100% value and the full dashed circle for cold-start. Remove the nominal 35% fill and the 18% minimum. A state-colored top tick can still distinguish repair or retain at zero. Never format a percentage in the ring’s minutes label.
- Draw four cardinal ticks from radii `49` to `51`, with `48.5 → 51.5` at 12 o’clock. Compute points with `cos/sin` or use the four straight segments `M54 2.5v3`, `M103 54h2`, `M54 103v2`, `M3 54h2`. Assign the top tick `.lumen-ring__tick--datum` and the other three `.lumen-ring__tick`; mark their SVG group decorative. Use `stroke:var(--line-strong)` on secondary ticks and `stroke:var(--lumen-ring-stroke)` on the datum for active states. Give only the ticks `vectorEffect="non-scaling-stroke"` at `1px`. On mobile hide the three secondary ticks to avoid four points crowding the 56px diameter. Neutral ticks can all use `--line-strong`; offline’s solid moon-ink track provides the status shape. All text uses ink tokens. Use a 22px semibold monospace estimate with `tabular-nums lining-nums`, but a sans reading label and check. Keep the desktop caption at 11.5px and omit it from the mobile ring visually; place it in an adjacent `.sh-ring-caption` instead. Use 16px for the mobile center. Set the accessible action name from the actual action, with the time included when it describes a session. Avoid an unlabeled or focusable ring with no action.

```css
.lumen-ring[data-optics="study-home"] { isolation: isolate; }
.lumen-ring[data-optics="study-home"] .lumen-ring__svg { position: relative; z-index: 1; }
.lumen-ring[data-optics="study-home"] .lumen-ring__center { z-index: 2; }
.lumen-ring[data-optics="study-home"] .lumen-ring__tick { stroke: var(--line-strong); }
.lumen-ring[data-optics="study-home"] .lumen-ring__tick--datum { stroke: var(--lumen-ring-stroke); }
.lumen-ring[data-optics="study-home"][data-arc-zero] .lumen-ring__arc { visibility: hidden; }
.lumen-ring[data-optics="study-home"]:is([data-state="offline"], [data-state="loading"]) .lumen-ring__track {
  stroke: var(--lumen-moon-ink);
}
.lumen-ring[data-optics="study-home"].lumen-ring--glow::before {
  inset: 0;
  z-index: 0;
  background: radial-gradient(circle closest-side, transparent 73%,
    color-mix(in srgb, var(--lumen-ring-glow) var(--sh-ring-bloom, 12%), transparent) 84%, transparent 100%);
}
.lumen-ring[data-optics="study-home"].lumen-ring--breathe .lumen-ring__svg { animation: none; opacity: 1; }
@media (prefers-reduced-motion: no-preference) {
  :root[data-background="paper"][data-background-motion="on"]
  .lumen-ring[data-optics="study-home"].lumen-ring--breathe::before {
    animation: lumen-breathe 4.8s ease-in-out infinite;
  }
}
```

- Use desktop bloom `12%` on light paper, `10%` on dark paper, `8%` on white and `16%` on black with no existing opacity multiplier on the opt-in variant. This glow is a localized fill. Suppress it for neutral, completion, and quiet at the new opt-in boolean branch. Keep the arc static at full contrast during breathing; only the annulus opacity changes. Under reduced motion, give an eligible annulus fixed `.8` opacity and no transitions. Keep the visible keyboard ring on `var(--ring)` for this variant. Preserve the current `--lumen-arc` property transition when the workbench is animated: remove the `.sh-ring-dock .lumen-ring` override at L514–516 and avoid resetting it from layout CSS.
- Calculate the home Ring `quiet` from `!active || focusActive || mobileProjects || backgroundPaused || resolved.motion === 'off'`. Preserve the Appearance-controlled `PaperLeaves` path by deriving `leavesEligible = active && activeProject === null && surface === 'library' && docs.length > 0 && !ringQuiet && resolved.background === 'paper' && lumenBreathes(lumenState)` from the existing props and the predicate in `lib/lumen-state.ts`. Pass it as `active` to `PaperLeaves` and expose it as a presence attribute `data-home-leaves` on `.study-home`. At `@media (min-width: 1024px)`, matching the canvas’s existing gate, use `:root[data-background="paper"][data-background-motion="on"] .study-home[data-home-leaves] .lumen-ring[data-optics="study-home"].lumen-ring--breathe::before { animation: none; }`. The wide all-project library can still show the existing leaf effect while the ring stays still, and scoped or narrow eligible home views breathe in the ring alone. No continuous layer runs for the four static states. Keep `.sh-lumen-haze` in the DOM for the existing guard and set its background to `none` on StudyHome, concentrating light in the ring. Set `transition:none` on the home variant under `:root[data-background-motion="off"]` as well as the existing OS-reduce override, and gate visual hover transforms on app motion-on and OS no-preference.
- Retain `SpringPill` only for focused selection transitions. For queue items keep `AnimatePresence initial={false} mode="popLayout"` and stable `course::topicKey`; when motion is allowed use a 4px entrance over `160ms var(--ease-out)` and a `120ms` opacity-only exit with cubic Bézier `[0.4, 0, 1, 1]`. Keep the existing position layout spring for the surviving rows. If motion is disabled or reduced, use `initial={false}`, `layout={false}` and `duration:0` for those rows, and skip the existing surface and review-mode entrance offsets as well. Do not chain the exit and reflow. No new continuous animation name or canvas is needed.

## 3 · Continuation and document shelf

**Resume · `StudyHome.tsx` L443–468; CSS L1007–1104.** The label, file and inline date currently compete for a single flex baseline, and `overflow:hidden` clips ink near the perimeter. Keep the `StudyResumeCard` export, the existing `PointerSpotlight` layer for the SSR contract, and the two prewarm entry points. Use the two columns `minmax(0,1fr) max-content`, gap `12px`, padding `12px 14px`, 10px radius. Use a two-line title/caption group: `继续学习` at 11.5px muted, title 15px/1.4 semibold, then the existing page/course metadata at 12px. Stack label then title and metadata inside `.sh-resume-body` with `gap:2px`. Omit the checkpoint fragment when `page == null`. At 390px keep the CTA on the right at 44px min-height, permit its localized label to wrap, and leave title and checkpoint in the first column. Replace the current pseudo-prefix dot with the separator already supplied by TSX. Keep the button secondary, using `--elevated/--line-strong`; move its existing arrow 2px only for fine pointer hover or keyboard focus with motion allowed. Clip the spotlight on its own layer via `border-radius: inherit` and `overflow:clip`, so the host can leave its focus outline visible. Preserve `onOpenDoc(recent)` here, since Workspace uses the undefined page argument for its checkpoint restoration mode.

**Document index · `StudyHome.tsx` L1831–1907; CSS L1221–1525.** Replace the card shells with two columnar indices on wide screens, one shared top rule and one bottom rule per row. Keep `sh-material-grid`, `sh-material-row`, `data-stagger`, sort pill, show-all, pin state and open/move/pin/delete handlers. `sh-material-row` receives `data-has-gap={hasGap ? '' : undefined}`. Use semantic `ul` and `li` with `role="list"` if needed to preserve native list announcement when CSS removes bullets. All fetch/prewarm timings stay on the reader-open button. Apply these measurable changes:

| Current detail | TSX/CSS replacement |
|---|---|
| Small 13px section label and mobile sort toolbar forced onto two rows at every width ≤540px | Use 16px semibold ink for the section heading. One flex line with heading and control at standard 390px. Allow wrapping when their intrinsic widths require it. Keep the 6px segmented switch and visible accessible names. |
| Every row duplicates a 12px border and fixed right padding, even when there is no gap action | Make each index column a `minmax(0, 1fr)`, 16px gap between columns, zero row gap. Use one column ≤1050px. A shelf with a single item spans or has one row width up to 560px, aligning with the left content edge. Each row uses grid columns for the open action and the trailing action group. |
| Tall generic gray text stack and 8px uppercase file label cover part of the page | Introduce a file silhouette at `38 × 48` desktop / `34 × 44` mobile. PDF: 1px `--line-strong` contour, three short neutral text rules and a shallow 4px corner fold. PPTX: `38 × 30` / `34 × 28`, one content well and a 2px offset stack edge. Use two geometric faces via pseudo-elements, without invented content. Move `doc.kind.toUpperCase()` into 11.5px monospace metadata, and keep the thumbnail itself `aria-hidden`. |
| Any filename containing `采样与混叠` gets the sample artwork, cropped to a tall thumbnail and dark-filtered | Tie the image to `doc.id === 'sample'` in this pass, with the real sample still shown in onboarding. A persisted timestamped/UUID document has no trustworthy cover identity field in `StudyDoc`, so use its file silhouette. For the real sample use a `42 × 31` horizontal frame, `object-fit:contain`, and an opaque paper surround with a 1px rule. Remove both dark brightness/contrast filters from the shelf and onboarding sample. Do not fetch, infer, or rasterize arbitrary covers in StudyHome. |
| Opening, gap and More have overlapping hit geometry especially at 390px | Use sibling controls in DOM order Open → gap when present → More. Give the gap button its own 32px desktop / 44px mobile slot, drawing a centered 6px warm ink mark with `::before`. Use a 44px mobile More summary. Remove the absolute hit-box pseudo-element and all old `top/right` rules. Include the doc title in the gap action’s localized accessible name. |
| Cover is static and the whole card looks clickable under unrelated menu hover | The open button alone drives an internal paper-edge shift and title underline. Do not animate the row envelope. Use 1px offset/opacity changes in the cover, `140ms var(--ease-out)`, and a 120ms color change. Show the same state on `:focus-visible`. On coarse or reduced mode use the static underline/edge contrast change. On open or focus the menu stays visible without borrowing the open button’s hover. |
| Long filename fills two lines, followed by metadata the user can no longer see | Keep two-line clamping on the visual title only, plain 600 weight at `14px/1.4`, and full text in the actual button with the existing `title`. In metadata, use an ellipsizable course on the first line on small screens and a second inline text string `PDF · p. 12 · Dec 27` with localized page/date values. Hide the duplicate course in scoped views. Retain `尚未阅读` when there is no date and a real `<time dateTime={...}>` only for valid date values, with separator ownership in the same inline string/span. |

```css
.study-home .sh-material-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 16px; border-block-start: 1px solid var(--line); }
.study-home .sh-material-grid .sh-material-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; border: 0; border-block-end: 1px solid var(--line); border-radius: 0; background: transparent; }
.study-home .sh-material-row:only-child { grid-column: 1 / -1; max-inline-size: 560px; }
.study-home .sh-material-grid .sh-document { align-items: center; padding: 10px 6px 10px 0; gap: 10px; }
.study-home .sh-document-copy { min-inline-size: 0; gap: 3px; }
.study-home .sh-material-actions { display: flex; align-items: center; gap: 2px; }
.study-home .sh-material-actions .sh-project-menu { position: relative; inset: auto; transform: none; }
.study-home .sh-material-actions .sh-doc-gap-dot { position: relative; inset: auto; display: grid; place-items: center; inline-size: 32px; block-size: 32px; border-radius: 6px; background: transparent; }
.study-home .sh-material-actions .sh-doc-gap-dot::before { content: ''; inline-size: 6px; block-size: 6px; border-radius: 50%; background: var(--lumen-warm-ink); }
.study-home .sh-material-actions .sh-doc-gap-dot::after { content: none; }
@media (max-width: 1050px) {
  .study-home .sh-material-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 767px), (pointer: coarse) {
  .study-home .sh-material-actions :is(.sh-doc-gap-dot, summary) { inline-size: 44px; min-block-size: 44px; }
}
```

Use `.sh-document:focus-visible` for the open target and preserve a distinct ring on each sibling. Replace `.sh-material-row`'s hover treatment with actual control feedback. Keep overflow as a valid native `<details>` disclosure and give it a neutral `--elevated` surface. Use a single 1px `--line-strong` edge and a shadow without a spread-ring layer (for example `0 6px 20px -4px rgb(var(--shadow-rgb) / .16)`). Keep last row menus above the next surface and inside the scrollable page. Clean up obsolete rules for the hidden document chevron, badge plate, and absolute gap-dot hit area.

**Review view · `StudyHome.tsx` L1421–1569, CSS L1752–2180.** Keep FlashcardSession styling owned by that component. In list mode convert review-entry frames to 1px `border-block-start` rules, `padding:12px 0; column-gap:14px; grid-template-columns:max-content minmax(0,1fr)`. Put the source-page action on its own line at ≤480px. Use 11.5px mono for its number, allow the discussion-origin text to wrap, and give it an underlined source-link treatment. Render `.sh-review-band` as plain `--ink-secondary` text with a 5px semantic dot, remove the outer colored 2px stripe, and retain the textual band and error type. Keep each question at `16px/1.55` and the `.sh-reveal` control at 36px/44px. The revealed answer retains one leading source rule and its internal formula scroll behavior. Place the actions after the answer, leave them in natural wrap order, and keep mastery disabled during requests. At 390px make the review toolbar two ordered groups if needed and give note excerpt/page controls separate columns. Inline note titles can elide visually with full accessible text. Preserve the current clustered `sh-review-error` and preload retry affordances with a flat alert and an underlined retry action; avoid stacked duplicate alerts for the same branch.

## 4 · Project switcher, mobile composition and empty drawing

**Switcher · `StudyHome.tsx` L1575–1618, L1681–1695, L1773–1780; CSS L126–332, L1704–1748.** The arbitrary index tone gives every fourth resting row a cobalt bias, desktop count hides on hover and focus, and mobile scope is exposed only by a distant page title. Replace each colored `.sh-project-dot` face with a neutral 9×11px folder-spine stamp (1px rule, 2px radius, one inset vertical line). Use `--muted` at rest and `--accent-ink` under `[aria-current="page"]`; mark this shape `aria-hidden`. Use `grid-template-columns:12px minmax(0,1fr) max-content; column-gap:8px;` in nav buttons and set the row wrapper to `minmax(0,1fr) 32px` for real project rows. Keep the count visible in its own tabular `--muted` cell and keep the menu as a sibling. At 390px give the sibling a 44px cell and reserve a neutral empty cell on the unclassified row for alignment; a row without a menu remains a single focus stop. Replace the current count-opacity and right-padding swaps. Reuse `SpringPill`/`aria-current` on both the desktop and drawer groups, `background:var(--elevated)` and one hairline inside the existing selection area. Add `border-inline-start:2px solid var(--accent)` to the pill itself while selected, leaving the resting affordance neutral.

At the 767px breakpoint render a two-row header with the `h1` spanning both columns and the action group below in `minmax(0,1fr) auto`; import remains a separate 44px control. In all-project scope show `全部项目 / All projects` in the switch. In a project scope the `h1` already names the project, so use `项目 / Projects` in the trigger and include the actual project name in its localized accessible name in either case. Give the switch a folder glyph, a `min-width:0` one-line label and a 12px chevron. Rotate the chevron only while `[aria-expanded="true"]`, immediately when motion is off. Let the title wrap naturally above. Keep the ref, `aria-haspopup="dialog"`, `aria-controls`, native modality, Escape and on-close focus return. Make the sticky sheet heading `padding:8px 0 10px`, bottom rule, 44px close icon, `16px` content gutter, and `max-height:min(82dvh, 620px)`. Keep the existing safe-area padding and `--paper` surface. Use a 160ms ease-out entrance with ≤12px travel when motion is allowed, then no displacement. In the sheet, where opening an absolute flyout can get clipped at the bottom, let the native project disclosure grow in flow. Use a two-column row with `align-items:start` and a trailing 44px disclosure at rest, then `.sh-drawer-content .sh-project-row:has(> details[open]) > details { grid-column:1 / -1; }` with `position:static` on its action panel and a 6px inset on `--surface`. Keep the summary at the same right edge. Preserve dialog create, rename, move and delete transactions and focus.

**Empty spots · `StudyHome.tsx` L1458–1479, L1621–1675; CSS L1108–1217, L1810–1877.** Use one original, static drafting spot per empty surface. The spot represents a sheet entering a reading margin, built from a single front sheet, offset backing face, a fold and two registration marks. The sample remains the actual lecture artwork and the way to preview content. Suggested inline component, deterministic on server and client:

```tsx
function StudyIntakeSpot() {
  return (
    <svg className="sh-intake-spot" viewBox="0 0 144 104" fill="none" aria-hidden="true" focusable="false">
      <path className="sh-spot-guide" d="M14 31v-7h7m101 53h7v-7M16 84h114" />
      <path className="sh-spot-back" d="M45 25h61v52H45z" />
      <path className="sh-spot-front" d="M32 14h47l12 12v52H32z" />
      <path className="sh-spot-fold" d="M79 14v12h12" />
      <path className="sh-spot-type" d="M43 32h23m-23 8h34m-34 7h28" />
      <path className="sh-spot-margin" d="M43 61h16m11 0h9m-9 6h9M64 57v14" />
    </svg>
  );
}
```

```css
.study-home .sh-intake.is-empty { max-inline-size: 680px; margin: 16px 0 0; }
.study-home :is(.sh-intake.is-empty, .sh-review-empty) {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 144px;
  gap: 12px 24px;
  align-items: center;
  padding: 22px 24px;
  border-radius: 12px;
  background: var(--paper);
}
.study-home .sh-onboarding-dropzone { border: 1px dashed var(--line-strong); }
.study-home .sh-onboarding-dropzone.is-drag-over { border: 1px solid var(--lumen-cool-ink); background: var(--surface); }
.study-home .sh-import { justify-items: start; text-align: start; gap: 8px; padding: 0; }
.study-home .sh-import h2 { font: 600 22px/1.25 var(--font-sans); }
.study-home .sh-intake-spot { display: block; inline-size: 144px; block-size: auto; pointer-events: none; }
.study-home .sh-intake-spot path { vector-effect: non-scaling-stroke; stroke-width: 1px; }
.study-home :is(.sh-spot-guide, .sh-spot-fold, .sh-spot-type) { stroke: var(--line-strong); }
.study-home .sh-spot-back { fill: var(--surface); stroke: var(--line-strong); }
.study-home .sh-spot-front { fill: var(--elevated); stroke: var(--muted); }
.study-home .sh-spot-margin { stroke: var(--ink-secondary); }
.study-home .is-drag-over .sh-spot-margin { stroke: var(--lumen-cool-ink); }
.study-home .sh-example-card { grid-column: 1 / -1; padding: 8px 0 0; border: 0; border-block-start: 1px solid var(--line); border-radius: 0; background: transparent; }
.study-home .sh-review-guide-steps { grid-column: 1 / -1; gap: 6px; }
.study-home .sh-review-guide-steps li > span { inline-size: 2ch; block-size: auto; border-radius: 0; background: transparent; color: var(--muted); font: 500 11.5px/1.4 var(--font-code); }
```

Keep focus order Import → sample → dismiss → other existing actions. Use `sh-empty-brief` in review for the heading/body, then the spot, guide and actions (grid full span below). Use `.sh-example-card` with the original `/lesson-cover.webp`, intrinsic size, and label, with 52px thumbnail and a quiet open action; dismiss retains its text and moves focus to Import as today. Use a 15px/1.55 lead and 12px muted accepted-format text. On a phone the instruction emphasizes choosing a file and retains `.pdf`, `.pptx`, and 50 MB. Move the spot to an `80px × 58px` column alongside the heading and lead at 390px using a `minmax(0,1fr) 80px` grid and padding 14px. Allow that grid to become single-column under 360px, zoom or large text when the headings need more room. Keep CTA and guide full width via the first grid cell on desktop or the full-span action row on mobile review. Use the same illustration at a lower size on empty review and keep those four existing actions as one filled import and quiet secondaries. Use actual ordered step numbering with a 2ch index; prefer HTML list markers or hide the redundant visual numerals from AT. Retain the zero-document no-ring path; an empty scoped project remains distinct from a new account.

**GrowthConstellationHero boundary.** [GrowthConstellationHero.tsx L183–290](../../src/components/GrowthConstellationHero.tsx#L183) supplies the drafting precedent: fixed SVG viewBox, fixed guide geometry, localized semantic layer. Bring only the short cardinal marks into the ring and the paper registration marks into the empty spot. The completion action opens the existing Digest, where the real-data graph, guide, and active/inactive star branches already live. This avoids a second chart or decorative star field in StudyHome. Digest SSR and entry contracts stay in the adjacent audit boundary.

## 5 · Verification and implementation order

1. Layer new `data-layout` and headings on the existing branches, then integrate the queue, keyboard focus destinations and button labels. Reuse current React and Motion primitives. Use one scoped patch for the queue and one for the opted-in ring, then verify both home and Flow consumers before proceeding.
2. Apply mobile masthead-adjacent composition, project rows, and exact shelf hit areas, then integrate the static SVG and review list. Consume existing font, radius, ease, backdrop and foreground tokens. Scope all new styles to `.study-home` or `[data-optics="study-home"]`. Test the global `.study-home` button reset, each 390px override, and the `@media (pointer: coarse)` cascade so they do not undo the grid.
3. Hard invariant crosswalk. Use the existing tokenized glass in any retained overlay or use a solid `--elevated` surface. The only proposed infinite animation is the existing `lumen-breathe`, conditionally on the opt-in annulus. Preserve reader paper and highlight filter rules, focus telemetry selectors `nb-editor`, `nl-split-editor`, `composer`, `reader-scroll`, `hl-inspector`, and the sole `--masthead-h` assignment. All ring status strokes and warm/cool/aurora rules resolve to `*-ink` colors. Every ordinary rule is neutral `--line` / `--line-strong` and every focus outline is tokenized. Preserve only one border per surface, zero outer shadow on rows and content panels, and the 4/6–8/10–12/14–18px radius ladder. Keep 400/500/600/700 weights. Do not update locked tests to make a visual proposal pass.

| Browser fixture after implementation | Pass criteria |
|---|---|
| 1440×900, light paper and dark paper | Run one topic + evidence, 3 topics + root cause, due-only, cold reading, executable cold probe where present, genuine completion, cached/offline and loading. The primary action and durations agree with the branch. Compare top alignment of dock, briefing title and first row. Verify no empty secondary tray under first topic, no blurred document artwork, and no more than one ongoing animation in the viewport. |
| 390×844, light and dark, zh-CN and en | Use long CJK course names and an unbroken English filename, one- and three-topic common fixtures, both offline paths, project drawer open, empty Drop/Sample and empty Review. No body horizontal overflow and no clipped focus outline. Ensure 44×44px distinct targets for import, project, gap, More, session Start and close. With reference-length content, the single-topic Start is visible above the fold and the multi-topic top drill is reachable in the first viewport. Capture normal and expanded evidence separately rather than shortening text to hit a height. |
| White and OLED, Windows forced colors, keyboard and reduce | Text ≥4.5:1, semantic arc or track ≥3:1 against its actual surface, focus visible without mouse, and selection and state readable through copy and arc geometry. Verify all review disclosures, project sheet open/select/cancel, the two separate shelf actions and last-row overflow. Check 200% zoom/reflow and app motion-off separately from OS reduce. Confirm zero transform entrances, hover translation or persistent cycles while reduced. |
| Data and behavior | Zero docs (sample available/dismissed), empty scoped project with global docs, one library item + no checkpoint, pinned and gap rows, queued offline cached data, every callback path (start, source, resume, project, feedback, digest). Check budget switches with existing flow plans, 1→0 after feedback and focus fallback, prewarm on hover/focus, rejection/retry notice, and closing the mobile sheet after a selection. |

**Baseline checks run**

- `node --test src/tests/v5-visual-guards.test.mjs` from checkout root — **6/6 passed**.
- `node --experimental-strip-types --test tests/v5-t3-home-flow.test.mjs tests/home-and-entry.test.mjs tests/workspace-v2-integration.test.mjs tests/v55-w4-digest-graph.test.mjs` from `src/` — **28/28 passed**.
- `node --experimental-strip-types --test tests/v55-w3-ux-polish.test.mjs tests/council40-tokens-guards.test.mjs` from `src/` — **9/9 passed**.
- These are current-source checks. After applying the blueprint, run the visual guard again, the full `npm test` and `npm run lint` from `src/`, the production build, and the browser matrix. This handoff has not applied or measured the proposed TSX/CSS.

## Ten-line summary

1. Give single-topic and due-only briefings a compact rhythm with one filled Start action.
2. Keep ranked topics on a ruled list with stable title, course, duration, and action baselines.
3. Let evidence and prerequisite sources expand in place, with a clear keyboard return path.
4. Tune the home-only LumenRing with four optical ticks, truthful arc progress, and a quiet annulus.
5. Give cold-start, completion, loading, and offline a readable heading and a matching action.
6. Style Resume around the actual reading checkpoint and give shelf files restrained paper silhouettes.
7. Give project counts and shelf actions their own columns and 44px touch targets at 390px.
8. Pair the empty intake with an original drafting SVG and the real sample lecture preview.
9. Preserve state routing, SSR contracts, theme tokens, reduced motion, and all six visual guards.
10. Confirmed 43 baseline tests passed. Browser verification follows implementation.
