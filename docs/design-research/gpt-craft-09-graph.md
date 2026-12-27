# Pagewise knowledge graph polish

GPT-Craft-Spec-09 · Implementation blueprint

Changes belong in `NoteGraphView.tsx`, `note-graph.css`, and `note-graph-clusters.css`. The graph uses Pagewise’s `--surface` → `--paper` → `--elevated` hierarchy, `--font-sans` for labels, and tabular `--font-code` for indices and counts. Its strongest visual event is the moment an edge connects two identifiable notes. Grouping, review signals, source provenance, and the List view give that event context.

| Reference | Pagewise application |
| --- | --- |
| Heptabase | Bounded spatial groups with useful titles, legible paper cards, and local relationships. Pagewise retains its generated layouts and source-page actions. [Heptabase](https://heptabase.com/) |
| Hoverstates | Reveal context at the indicated object. A node preview follows its anchor and an edge reveals its relationship at the midpoint. Apply the same care to keyboard focus. [Hoverstates](https://hoverstat.es/) |
| Liquid Glass | Give floating chrome a hairline, a top-edge highlight, and restrained depth. Text-heavy overlays use the denser glass tier. [Liquid Glass](https://glass.samasante.com/) |
| MicroKit | Give filters immediate pressed-state feedback and keep preview entry and exit short. Use the project’s CSS and motion primitives. [MicroKit](https://microkit.co/) |

## 1. Verify-B · Fix the bottom summary

At [`NoteGraphView.tsx:1964`](../../src/components/NoteGraphView.tsx#L1964), the Legend button renders `t('{0} 笔记 · {1} 关联', …)`. Its English entry at [`messages-en.ts:1858`](../../src/lib/messages-en.ts#L1858) always produces `notes` and `links`. The nearby SVG accessible name already inflects both nouns, and [`formatLinkCount` at line 250](../../src/components/NoteGraphView.tsx#L250) handles the link noun.

Use the displayed `graph` counts, which reflect filters, isolation, and focus mode. Replace the Legend button’s inner span at line 1964 with this branch. Retain its `aria-label`, icon, and trigger behavior.

```tsx
<span className="ng-dock-summary">
  {locale === 'en'
    ? `${graph.nodes.length} ${graph.nodes.length === 1 ? 'note' : 'notes'} · ${formatLinkCount(graph.edges.length, locale, t)}`
    : t('{0} 笔记 · {1} 关联', { 0: graph.nodes.length, 1: graph.edges.length })}
</span>
```

Verify `0 notes · 0 links`, `1 note · 0 links`, `2 notes · 1 link`, and `3 notes · 2 links` in both Canvas and List, then repeat with filtered counts and Chinese locale. Leave the Chinese template and translation table in place.

## 2. Canvas depth and node spotlight

At [`note-graph.css:3–34`](../../src/components/note-graph.css#L3), replace both chromatic background recipes with the following. The grid belongs to `.ng-shell` so the camera pans and zooms independently of it.

```css
.ng-shell {
  --ng-grid-dot: color-mix(in srgb, var(--ink) 9%, transparent);
  background-color: var(--surface);
  background-image:
    radial-gradient(circle, var(--ng-grid-dot) .75px, transparent 1px),
    radial-gradient(ellipse at 50% 36%,
      color-mix(in srgb, var(--paper) 72%, transparent), transparent 72%);
  background-size: 24px 24px, 100% 100%;
  background-position: center, center;
}
:root[data-theme="dark"] .ng-shell {
  --ng-grid-dot: color-mix(in srgb, var(--ink) 12%, transparent);
}
:root:is([data-background="white"], [data-background="black"]) .ng-shell {
  background-color: var(--surface);
  background-image: none;
}
```

Keep the other `.ng-shell` layout, typography, and overflow declarations. At [`NoteGraphView.tsx:727–750`](../../src/components/NoteGraphView.tsx#L727), resolve `hoveredNode` and `selectedNode` through `nodeMap` before deriving the lens. Use `hoveredNode?.id ?? selectedNode?.id ?? null` while idle. Suppress transient node and edge previews during canvas pan and node drag, clearing hover at the start of either gesture. Touch taps use the existing pointer-up selection path. Limit transient pointer hover to mouse and hovering pen, and open the keyboard preview only when the SVG group matches `:focus-visible`. The hover timer continues to clear the transient ID on leave or blur. At [`:1580–1615`](../../src/components/NoteGraphView.tsx#L1580), derive `.is-lens-anchor` from `activeLensId`, retain `.is-selected` independently, and expose `aria-pressed={isSelected}`. Preserve the current Enter/Space, double-click, dragging, and two-hop behavior. The focused or selected note remains fully legible even during search.

At [`:1617–1640`](../../src/components/NoteGraphView.tsx#L1617), insert an `aria-hidden` spotlight `<rect>` before the existing review halo. Its bounds are `x={-w / 2 - 8}`, `y={-h / 2 - 8}`, `width={w + 16}`, `height={h + 16}`, `rx={18}`. CSS reveals it for hover, selection, or focus so a keyboard-focused node keeps its ring when a different node takes pointer hover. Keep the existing review halo, glyph, and main card’s dashed unverified stroke. Remove the node card’s `filter` attribute and the now-unused `ng-node-shadow` definition. Use one restrained CSS shadow for the resting SVG paper and raise its fill on interaction. Replace the old `:hover`/selected card stroke overrides and the trailing focus overrides at [`note-graph.css:1216–1222`](../../src/components/note-graph.css#L1216) and [`:1451`](../../src/components/note-graph.css#L1451) with this ownership split.

```css
.ng-node-card {
  fill: var(--paper);
  stroke: var(--line-strong);
  stroke-width: 1px;
  filter: drop-shadow(0 1px 2px rgb(var(--shadow-rgb) / .08));
  transition: fill 140ms var(--ease-out);
}
.ng-node-spotlight {
  visibility: hidden;
  fill: color-mix(in srgb, var(--accent-ink) 7%, transparent);
  stroke: transparent;
  stroke-width: 1.5px;
  pointer-events: none;
}
.ng-node:is(.is-lens-anchor, .is-selected, :focus-visible) .ng-node-spotlight {
  visibility: visible;
}
.ng-node:is(.is-lens-anchor, .is-selected, :focus-visible) .ng-node-card {
  fill: var(--elevated);
}
.ng-node.is-selected .ng-node-spotlight { stroke: var(--accent-ink); }
.ng-node:focus-visible .ng-node-spotlight {
  stroke: var(--accent-ink);
  stroke-width: 2.5px;
  stroke-dasharray: 3 2;
}
.ng-node.is-dimmed:not(.is-lens-anchor, .is-selected, :focus-visible) .ng-node-card {
  fill: var(--surface);
  filter: none;
}
.ng-node.is-dimmed:not(.is-lens-anchor, .is-selected, :focus-visible)
  :is(.ng-node-title, .ng-node-title-line, .ng-node-num) {
  fill: var(--ink-secondary);
}
```

Keep the review plate rules in `note-graph-clusters.css:267–284`, the non-color glyphs, and the existing `ng-beacon` policy. Maintain 12–13px titles at weight 600 and 11.5px numerals. Keep node dimensions, edge geometry, and camera transform stable as the spotlight changes.

## 3. Illuminate relationships with one active-edge owner

At [`NoteGraphView.tsx:735–738`](../../src/components/NoteGraphView.tsx#L735), derive the visible selected and hovered edges from `graph.edges`. The visible selected edge takes priority so its evidence and removal controls stay stable while the pointer crosses the graph. Use the hovered edge when there is no visible selection. Clear edge selection on node selection, including `centerOnNode`, Space/Enter, and double-click, as the existing node pointer-up path already does. Apply the same `activeEdge.id` to the evidence card and `.is-active` in the edge renderer.

At [`:1526–1573`](../../src/components/NoteGraphView.tsx#L1526), calculate `incident` from the current lens ID and each edge’s endpoints. Derive `highlighted = isActive || (incident && matchesSearch)` and `dimmed = !highlighted && ((!incident && Boolean(activeLensId)) || !matchesSearch)`. A directly indicated edge wins over search dimming. Render the 16px transparent `.ng-edge-hit` independently of visible strokes. For the active edge only, insert ``<path className={`ng-edge-light ${edgeStyleClass(edge)}`} d={d} aria-hidden="true" />`` between the hit path and the visible path. Keep the midpoint, relation label, and manual/AI/source distinctions. Show labels only for the directly active edge, and use 2px midpoint dots on the other illuminated one-hop edges at `effectiveZoom >= 0.55`.

At [`note-graph.css:278–333`](../../src/components/note-graph.css#L278), replace the gradient highlight overrides with the rules below. Delete the now-unused `ng-edge-accent`, `ng-edge-topic`, and `ng-edge-weak` definitions. A single translucent under-stroke supplies local illumination. Both layers keep the relation’s dash pattern. The directly active state remains discernible by width and its label.

```css
.ng-edge-light,
.ng-edge-path {
  --ng-edge-active-ink: var(--accent-ink);
  fill: none;
  stroke-linecap: round;
  pointer-events: none;
}
:is(.ng-edge-path, .ng-edge-light).is-topic { --ng-edge-active-ink: var(--lumen-cool-ink); }
:is(.ng-edge-path, .ng-edge-light).is-weakness { --ng-edge-active-ink: var(--lumen-warm-ink); }
:is(.ng-edge-path, .ng-edge-light).is-ai { stroke-dasharray: 5 4; }
:is(.ng-edge-path, .ng-edge-light).is-concept { stroke-dasharray: 2.5 4; }
.ng-edge-group.is-dimmed .ng-edge-path { opacity: .28; stroke-width: 1px; }
.ng-edge-group.is-highlighted .ng-edge-path {
  stroke: var(--ng-edge-active-ink);
  stroke-width: 1.85px;
  opacity: 1;
}
.ng-edge-group.is-active .ng-edge-path { stroke-width: 2.5px; }
.ng-edge-light {
  stroke: var(--ng-edge-active-ink);
  stroke-width: 6px;
  opacity: .16;
}
```

Keep the existing resting stroke styles. Move the `is-review-path` width rule to the resting state only with `:not(.is-dimmed, .is-highlighted)` so the review path and active state cannot compete. Keep existing stroke/opacity transitions at 140ms. Use `rx={6}` for the active edge label background, and `pointer-events: none` on its decorative layer. For a pinned edge, expose the evidence as a named region with its existing buttons. Keep passive hover evidence non-interactive and render removal controls only for pinned edges. On touch, tapping the edge opens that same pinned card.

## 4. Toolbar, filters, and cluster headers

- **Toolbar JSX** [`NoteGraphView.tsx:977–1204`](../../src/components/NoteGraphView.tsx#L977). Make `.ng-search` a `div`, keeping its search input’s existing accessible name so the previous/next buttons sit outside a `<label>`. Keep the search input and match navigator in the same visual field. Move the existing review count, Filters trigger, Manual Link button, and Discover button into `.ng-toolbar-actions`. Keep Focus and Exit Isolation in a conditional `.ng-toolbar-context` row. Put `.ng-toolbar-filters` last in DOM and visual order. Preserve existing `aria-controls` and `aria-expanded`. Collapse and Escape return focus to the filter trigger, while Reset applies the current `resetGraphFilters()` and leaves the panel open. Keep `activeFilterCount` derived from its existing filter state.
- **Toolbar CSS** [`note-graph.css:46–226`](../../src/components/note-graph.css#L46). On desktop use flex-wrap with a 12px HUD inset, 8px toolbar padding, 6px gaps, `width: fit-content` and `max-width: 100%`. Give `.ng-search` `flex: 1 1 220px`, `min-inline-size: 0`, `max-inline-size: 288px`, and 36px height. Set `.ng-toolbar-actions` to `display: flex; align-items: center; flex-wrap: wrap; gap: 6px`. Expanded filters span the row with one top hairline. Use 34–36px controls and `var(--radius-control)` with a reserved 1px transparent border. The active filter background is `var(--wash-strong)`, text is `var(--ink)` at 600, and the border is `var(--line-strong)`. The trigger’s active count is plain tabular `--font-code` in `--accent-ink` at 11.5px. The primary action uses the existing high-contrast fill. Remove scale feedback from these graph toolbar buttons and use immediate fill changes on press, with 140ms release/hover transitions inside `@media (hover: hover) and (pointer: fine)`.
- **Kind chips** [`note-graph-clusters.css:3–28`](../../src/components/note-graph-clusters.css#L3). Use a 32px desktop target, 8px inline padding, 6px radius, and a 1px transparent border. For `[aria-pressed="true"]` use `--elevated` fill and `--line-strong` border with weight 600. Remove its ring-producing shadow. Keep the semantic dot and render counts in `--muted` tabular numerals at 11.5px. Apply the existing 2px focus ring to these controls and to search navigation.
- **Cluster header JSX** [`NoteGraphView.tsx:1463–1523`](../../src/components/NoteGraphView.tsx#L1463). Keep the existing cluster hull and toggle command. Align the header at `(bounds.x + 12, bounds.y + 8)` with a 28px-high, `rx={7}` plate. Set `available = bounds.width - 24 - (practice ? 132 : 0)` and `headerWidth = Math.min(available, 220, Math.max(92, labelText.length * 12 + 46))`. Put the type dot at `(12, 14)`, label at `(22, 18)`, and tabular count at `(headerWidth - 9, 18)` with `textAnchor="end"`. Let `count = cluster.nodeIds.length`. Pass `Math.floor((headerWidth - 35 - 7 * String(count).length) / 12)` to the existing `truncateLabel` helper and keep the full localized label in the accessible name and `<title>`. Set `aria-pressed={isIsolated}`. Right-align the existing 124px practice control at `bounds.x + bounds.width - 12 - 124`, using the same y, height, and radius, with its existing accessible label and callbacks.
- **Cluster optics** [`note-graph-clusters.css:88–139`](../../src/components/note-graph-clusters.css#L88). Set hull `rx={14}`, `fill: color-mix(in srgb, var(--cluster-tone) 5%, var(--surface))`, `stroke: var(--line)` and `stroke-width: 1px`. Use `--cluster-tone` for its fill and the 5px header dot. The active hull uses `--line-strong` and width 1.5px. Use paper header fill with a single `--line` border. Hover uses `--wash`, isolated uses `--elevated` and `--accent-ink` stroke, and keyboard focus uses `--accent-ink` at 2px. Keep the count out of a separate badge. Give decorative SVG labels and count text `pointer-events: none` so the plate owns the hit area.

## 5. Floating inspector and hover preview

At [`NoteGraphView.tsx:1800–1911`](../../src/components/NoteGraphView.tsx#L1800), keep a complementary `<aside>` and label it with `aria-labelledby` pointing to its `<h3>` via a component-scoped `useId`. Give it three children in order: `.ng-preview-head`, `.ng-preview-body`, and `.ng-preview-actions`. The body owns metadata, review insight, excerpt/`MarkdownAnswer`, tags, and direct neighbors. Keep the existing actions and source URL. Scope the visual refinements to `.ng-preview-card`, as `.ng-preview-meta` also renders in the list. Use a 16px/600 heading, 11.5px code index, 13px/1.55 body, 12px metadata, and 12–16px inner padding. Present project, kind, and count as wrap-safe inline text, and preserve review glyph and label. Replace the review insight’s enclosed box with an inset start rule so the outer window owns elevation. Allow math blocks to scroll horizontally within the body and break long unspaced tags or titles.

Replace the toolbar-only measurement at [`:373–382`](../../src/components/NoteGraphView.tsx#L373) with the same `ResizeObserver` on `.ng-hud-top` and `.ng-bottom-bar`. Derive desktop top clearance from the HUD’s actual bottom relative to `.ng-shell` plus 12px, and bottom clearance from the shell bottom to the dock top plus 8px. This accounts for the filter panel, connect form, error banner, and dock wrapping. Use those clearances for inspector height, hover bounds, and fit via the same metrics. At [`:581–615`](../../src/components/NoteGraphView.tsx#L581), reserve the inspector’s width plus 24px in desktop fit when it is visible. Use `clamp(240px, 36%, 336px)` for both CSS width and the matching pixel calculation from `stageSize.width`. Use that same reserve in the desktop hover anchor so the preview stays off the inspector. On narrow and compact layouts with chrome in flow, use 28px total vertical reserve inside the stage. Keep the compact graph’s existing inspector suppression. On close, restore keyboard focus to the selected SVG group if it still exists, and allow an explicit later selection of the same node to reopen the inspector by clearing `dismissedPreviewForId` in graph selection handlers. Treat focus restoration as focus feedback, suppressing an immediate tooltip for the just-dismissed node until a fresh user hover or keyboard entry.

At [`note-graph.css:72–77`](../../src/components/note-graph.css#L72), remove `.ng-preview-card` from the existing shared glass selector. Keep `--glass-2` on the existing desktop toolbar/dock/edge/connect group and use the following desktop inspector treatment. Retain the top/right positioning and constrain height to the gap above the dock. Base surface and shadow also apply to the mobile inspector.

```css
.ng-preview-card {
  display: flex;
  flex-direction: column;
  gap: 0;
  box-sizing: border-box;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: 14px;
  padding: 0;
  background: var(--paper);
  box-shadow: inset 0 1px 0 var(--edge-highlight),
    0 16px 36px -14px rgb(var(--shadow-rgb) / .22);
}
.ng-preview-card > :is(.ng-preview-head, .ng-preview-body, .ng-preview-actions) {
  padding: 12px 14px;
}
.ng-preview-card > :is(.ng-preview-head, .ng-preview-actions) { flex: none; }
.ng-preview-body { min-block-size: 0; overflow: auto; overscroll-behavior: contain; }
.ng-preview-card > .ng-preview-actions { margin: 0; border-top: 1px solid var(--line); }
@media (min-width: 768px) {
  .ng-shell:not(.is-compact) .ng-preview-card {
    width: clamp(240px, 36%, 336px);
    max-height: calc(100% - var(--ng-preview-top, 84px) - var(--ng-dock-clearance, 70px));
    background: var(--glass-3-bg);
    -webkit-backdrop-filter: var(--glass-3-filter);
    backdrop-filter: var(--glass-3-filter);
  }
}
```

At [`NoteGraphView.tsx:1710–1751`](../../src/components/NoteGraphView.tsx#L1710), retain the graph preview’s local coordinate system and four-side fallback. Substitute measured desktop HUD/dock clearances for its hard-coded `82`/`68` clamps when they overlay the stage. Use a 12px gutter when chrome flows outside it. Keep the maximum 296px width and 14px anchor gap. Hide the transient preview if the available height is below its measured height or the pending search camera flight is in progress. Use the existing motion layer with a 4px directional offset, 140ms entry, and 120ms exit. Reduced motion uses immediate updates without displacement. Give the passive preview `role="tooltip"` and connect its component-scoped ID to the indicated node with `aria-describedby` while visible. Drop the live region to avoid announcing the same content through two routes. In [`note-graph-clusters.css:406–463`](../../src/components/note-graph-clusters.css#L406), use a 12px radius, opaque paper, and the inspector’s single-border shadow treatment at lower elevation (`0 8px 24px -12px rgb(var(--shadow-rgb) / .20)`). Keep it pointer-transparent.

[`NoteWikiPreviewCard.tsx:10–21`](../../src/components/NoteWikiPreviewCard.tsx#L10) supplies the tooltip pattern and number/title/excerpt hierarchy. Keep its notebook portal, fixed positioning, public props, and excerpt fallback local to the editor. The graph tooltip keeps its graph-specific review reason, link count, and stage-relative placement. The selected-note inspector remains interactive.

## 6. 390 × 844 layout

At `max-width: 767px`, replace the competing toolbar/mobile/coarse overrides in [`note-graph.css:1236–1472`](../../src/components/note-graph.css#L1236) with one narrow-layout block and one coordinated coarse-pointer supplement. Maintain List as the default at `max-width: 480px` and keep the explicit layout override.

1. **Top chrome**. `.ng-hud-top` stays in flow. Give `.ng-toolbar` `padding: 8px 12px`, a full-width 44px search row, and a full-width wrapping 44px action row. Filter, Manual Link, and Discover remain available with search navigation visible. Keep Manual Link icon-only at 44px with its current accessible name. Give `.ng-btn-tip-wrap` `min-inline-size: 0` and truncate only the visible Discover label when space runs out, keeping its name. Give search navigation 44px previous/next buttons and keep the input flexible. Place contextual focus/isolation actions on their own wrapping row when present.
2. **Filters**. Use `display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px` on the open panel with `max-block-size: min(34dvh, 280px); overflow: auto; overscroll-behavior: contain`. Set each select `min-inline-size: 0; max-inline-size: none`. Place the kind group and sticky Reset/Collapse footer across `grid-column: 1 / -1`. Give controls 44px targets and permit long toggle labels to wrap. The sticky footer uses opaque paper and one top hairline. Match or remove the existing `.workspace .ng-shell .ng-toolbar-filters > .ng-select` flex sizing so it cannot constrain the grid.
3. **Canvas and sheet**. Add a `.ng-main` wrapper around the existing empty/list/stage branch and selected inspector. Across sizes use `display: flex; flex: 1 1 0; flex-direction: column; min-inline-size: 0; min-block-size: 0`. Give it `position: relative` only in the narrow layout so desktop overlays retain shell-relative positioning. Mobile `.ng-preview-card` uses `inset: auto 8px 8px; width: auto; max-block-size: min(52dvh, calc(100% - 16px))`, with the header and action footer outside the scrolling body. Keep the footer actions on a wrapping row and use 44px close, action, and neighbor targets. Keep `.ng-stage` as the only `touch-action: none` element and let the List view, filter panel, and sheet scroll independently. On a narrow canvas, give the single pinned edge evidence card priority over the note sheet by deriving `.has-pinned-edge` from the visible selection and hiding the sibling note inspector via narrowly scoped CSS. Restore the inspector when the edge is dismissed. Reset `.ng-edge-pill` to `inset: auto 8px 8px; transform: none; max-width: none; max-height: min(52dvh, calc(100% - 16px)); overflow: auto`. Keep graph-state and camera APIs intact.
4. **Bottom dock**. Keep `.ng-bottom-bar` in flow, with opaque paper, one top hairline, and `padding: 6px 12px max(6px, env(safe-area-inset-bottom))`. Use `display: grid; grid-template-columns: minmax(0, 1fr) auto; width: 100%; gap: 4px 8px` for `.ng-hud-dock` with no nested border or shadow. Row one is `.ng-segmented` across both columns, with four equal `minmax(0, 1fr)` choices at 44px and 8px radius. Row two is Legend/summary plus the zoom group when in canvas mode. Use three 44px zoom buttons and a roughly 40px readout. Hide `.ng-dock-sep` in this layout. Let `.ng-dock-summary` wrap if needed, keeping the exact singular/plural text. The legend popover opens upward within the available width with a bounded scroll region. Reserve a 1px transparent border on each segmented button so its pressed state cannot move neighbors.
5. **Targets and gestures**. Set 44px minimum targets for HTML controls, including search navigation, source links, list title and neighbor buttons, list practice/manual-link and delete controls, legend, empty state, and sheet actions. Keep the active Canvas pan plus dock zoom/fit controls. SVG targets scale with the camera, so exercise zoom and the List alternative for dense clusters. Place zoom, labels, and actions so neither the normal canvas nor a 390px list introduces horizontal page scroll.

## 7. Integration gates

| v5 guard | Blueprint constraint |
| --- | --- |
| 1 · Glass | Both prefixed and unprefixed `backdrop-filter` use a direct `var(--glass-2-filter)` or `var(--glass-3-filter)`. The opaque fallback is provided by `app/globals.css`; mobile preview and chrome use `--paper`. |
| 2 · Infinite animation | The existing `ng-beacon` remains the only infinite graph animation. New feedback is finite, with reduced-motion overrides for TSX motion and CSS transitions. |
| 3 · Reader surfaces | Style selectors belong to `.ng-*` graph chrome and SVG. Reader paper and highlight selectors keep their current declarations. |
| 4 · Lumen lines | New lumen strokes use `--lumen-cool-ink` or `--lumen-warm-ink`. Neutral and focus lines use `--line`, `--line-strong`, and `--accent-ink`. |
| 5 · Focus telemetry | Preserve `nb-editor`, `nl-split-editor`, `composer`, `reader-scroll`, and `hl-inspector`. |
| 6 · Masthead | Keep `--masthead-h` ownership in `workspace-nav.css`. |

- **Verified on the current checkout** · `node --test src/tests/v5-visual-guards.test.mjs` passed all six guards. The serial graph, clustering, locale, and guard run passed 38/38 from `src/` using `node --experimental-strip-types --test --test-concurrency=1 tests/v5-visual-guards.test.mjs tests/note-graph.test.mjs tests/note-graph-clustering.test.mjs tests/locale.test.mjs`. The Verify-B call site and fixed-plural translation were confirmed by source inspection.
- **After implementing** · Run the direct guard command and `npm --prefix src test`. Preserve the clustering test’s Filter button and panel contract and the Markdown test’s inspector-as-stage-sibling contract. Add a rendered English `2 notes · 1 link` assertion to the existing graph SSR coverage. Exercise manual, topic, weakness, AI, and inferred links, filtered-out hover/selection, cluster isolation/practice, source opening, and pan/drag. At 1440 × 900 capture light and dark with no selection, selected note, pinned edge, and expanded toolbar. Spot-check pure white/OLED and reduced motion. At 390 × 844 verify List first, then cluster canvas, portrait search with next/previous controls, expanded filters, long English text, a selected-note sheet, a pinned edge, and scroll/keyboard focus containment. Inspect the compact split graph separately. Runtime, screenshot, and post-implementation guard verification are pending implementation.
