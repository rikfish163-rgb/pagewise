# Pagewise chrome and modal blueprint

Implementation handoff for Craft 10. Selectors below replace their existing declarations unless marked as additions. Keep the earlier rules that own hidden states, accessibility and interaction. The implementation targets the working-tree components, including the `PersonalApi.hideTrigger` entry point and the account-menu trigger in `Workspace.tsx`.

## Design references and shared specs

| Reference | Application in Pagewise |
| --- | --- |
| Navbar Gallery and Linear | One masthead baseline, quiet navigation and a distinct search trigger. Use Pagewise’s own five anchors and paper palette. |
| Linear command menu and Raycast | Keep focus in search while the selected row moves beneath it. Render shortcuts as individual keycaps aligned at the row end. |
| Apple Liquid Glass | Confine translucent material to raised desktop shells. Use one inset edge highlight, opaque reading and form surfaces, and solid scrims. |
| The Component Gallery | Keep native dialog, tab, disclosure and focus behavior discoverable through structure, labels and visible focus. |
| Pricing Pages and settings patterns | Lead with the current source or available balance, align comparable values, and progressively disclose rate and receipt details. |

See Pagewise’s [design constitution](../../DESIGN.md) and [reference catalog](../DESIGN_RESOURCES.md). Use `--paper` for anchored chrome, `--surface` for restrained insets and `--elevated` for input and selected controls. Those yield warm paper in Light (`#FCFBF9`, `#F6F5F2`, `#FFFFFF`) and ink stone in Dark (`#131316`, `#0D0D0F`, `#1B1B1F`). Use `--ink` for titles, `--ink-secondary` for operative text and `--muted` for readable metadata. Reserve blue for focus, selection and source links. Use 1px rules, 4px keycap radii, 6–8px control radii and 14–16px window radii. Use `--font-sans` at 13–14px for controls, 18–20px/600 for dialog titles and `--font-code` with tabular figures for shortcuts, page indexes and aligned values. Use existing localized strings and standard weights 400, 500, 600 and 700.

## 1. Masthead

**`Workspace.tsx` masthead only.** Keep the shelf, wordmark and notebook anchors in their existing order, the reading context in the flexible middle, and command, focus and avatar on the right. The current avatar menu owns the provider entry and remains a native disclosure. Keep existing titles and accessible names when mobile hides visible button labels. Keep the real active-page and pressed states. Leave the reading toolbar and margin toolbar at their existing 44px baseline.

**`workspace-nav.css`.** Keep the 48px visible and existing zero-height assignments in this file. Keep the reading desk’s single masthead reserve, compact reader rule and focus-capsule offset. The focused control, popover and reader-reveal strip need visible overflow, so clip at the document title only. Remove the reader masthead’s `--shadow-2` and the reveal strip’s `--shadow-1`. Keep the avatar popover glass and its current anchor. Render the search trigger as the only tool with a control hairline.

```css
/* Merge into the existing rules, retaining their selector specificity. */
.workspace .masthead.workspace-bar {
  box-sizing: border-box;
  height: var(--masthead-h);
  min-height: var(--masthead-h);
  gap: 8px;
  padding-inline: clamp(12px, 1.6vw, 24px);
}
.workspace .masthead.workspace-bar.is-reader {
  background: var(--paper);
  box-shadow: none;
}
:root .workspace .workspace-bar .bar-command-trigger:not(.bar-avatar-popover *) {
  border: 1px solid var(--pw-hairline);
  background: var(--elevated);
  box-shadow: none;
}
:root .workspace .workspace-bar .bar-command-trigger:not(.bar-avatar-popover *):hover:not(:disabled) {
  border: 1px solid var(--pw-hairline);
  background: var(--wash);
  box-shadow: none;
}
.bar-reader-page {
  font: 500 12px/1 var(--font-code);
  font-variant-numeric: tabular-nums lining-nums;
}
```

Keep the existing direct header’s `border-bottom: 1px solid var(--line)`. Desktop controls stay 32px tall with the row centered inside the 48px border box. Use 6px control corners and a 4px search keycap with 18px height. Drop the wordmark hover rotation and the avatar summary’s raised shadow. Keep the existing scroll-dependent reveal and its reduced-motion rule. At `≤520px`, put `width:44px; min-width:44px; height:44px; min-height:44px; padding:0` in the existing high-specificity masthead control rule. Keep 8px outer insets, 4px gaps and the current label and context collapse rules. The six possible 44px targets consume 264px before gaps and insets, leaving room at 390px without wrapping or overlapping.

## 2. Command palette and shortcut help

**`CommandPalette.tsx`.** Keep `clampedIndex` as the selection source for `aria-activedescendant`, `aria-selected`, Enter and click. Keep the existing IME guard, Home/End, wraparound, delegated click and handoff/cancel behavior. Keep the stationary-pointer guard. On a fresh open reset `inputMode` to `keyboard` and `pointerRef.current` to `null` alongside the query and index. Ignore result pointer highlighting from touch by moving the existing mouse handler to `onPointerMove` with `event.pointerType === 'mouse'`, and retain mouse-down prevention so focus stays on search. Touch taps still run the clicked option.

**Keyboard highlight.** Update an `aria-hidden` `<span ref={highlightRef} className="cmd-highlight" />` as the first child of `.cmd-list`, outside the option groups. Replace the current keyboard-scroll effect with one `useLayoutEffect` keyed by `open`, `isMobile`, `entries`, `activeOptionId`, `keyboardNavSeq`, `inputMode` and `closing`. Reuse `lastScrolledSeqRef` and store the previous option element and entries reference in a ref for geometry only. Keep the cursor state in `activeIndex`.

1. If closed, closing, mobile, empty or pointer-driven, hide the shared highlight and cancel its animation. Leave `.is-active` as the row fallback. In mobile keyboard mode still perform the existing keyboard-only nearest-scroll step.
2. For a new keyboard sequence, read the old highlight’s visible `getBoundingClientRect()` before cancelling its running animation. Capture the list’s `scrollTop`, then bring the active option into view. Apply the nearest scroll to the list alone by comparing the option’s top and bottom to the list’s `clientTop` and `clientHeight` bounds with 8px breathing room. Preserve the existing top reset on query changes.
3. Use the post-scroll coordinates `rowRect.top - listRect.top - list.clientTop + list.scrollTop` and `rowRect.height` for the highlight’s resting `translateY` and block size. Set `hidden = false` after writing both. Reposition without animation on list or active-row resize using one `ResizeObserver` scoped to this layout effect. Disconnect on effect cleanup. Cancel animation on hide or unmount, retaining its painted position long enough to retarget during rapid keys.
4. Animate from the old painted Y to the new Y for **125ms** with `cubic-bezier(0.22, 1, 0.36, 1)` via `element.animate`, using the same final transform as the inline resting value. Glide only when the keyboard sequence advanced, the entries reference is identical, the two option nodes are adjacent siblings in the same group, both rows are in view and the list did not scroll. Snap on Home/End jumps, wrap, regroup, resize, query changes and reduced motion. Only the paint layer lags for 125ms. Selection, announcements and Enter update in the current commit.

**`command-palette.css`.** Keep the 620px desktop shell and 14px corners. Use `pw-glass-3` on desktop only for both dialogs. In `ShortcutHelpDialog`, reuse `subscribeMobile` and `getMobileSnapshot` to choose the class the same way as `CommandPalette`. Remove the redundant local desktop filter declarations and use `.cmd-dialog.pw-glass-3, .cmd-kbd-dialog.pw-glass-3 { background:var(--glass-3-bg) }` so the solid base declaration cannot override the global material. Use a 1px `--line-strong` border and `box-shadow: inset 0 1px 0 var(--edge-highlight), 0 20px 48px -12px rgb(var(--shadow-rgb) / 0.18), 0 4px 14px -2px rgb(var(--shadow-rgb) / 0.08)` on the desktop shell. Match the existing OLED selector when overriding its shadow. Keep the solid `--backdrop` scrim. Remove the list mask so the scroll edge and focus remain fully visible.

```css
.cmd-list { position: relative; isolation: isolate; }
.cmd-highlight {
  position: absolute;
  inset: 0 8px auto;
  z-index: 0;
  border-radius: 6px;
  background: var(--wash-strong);
  box-shadow: inset 2px 0 0 var(--accent);
  pointer-events: none;
}
.cmd-highlight[hidden] { display: none; }
.cmd-group { position: relative; z-index: 1; }
.cmd-dialog .cmd-list:has(> .cmd-highlight:not([hidden])) .cmd-item.is-active {
  background: transparent;
}
.cmd-item { min-height: 48px; padding: 6px 10px; }
.cmd-item > svg, .cmd-item-kbd, .cmd-enter-hint { flex: none; }
.cmd-item-kbd { gap: 4px; }
.cmd-kbd {
  min-width: 20px;
  height: 20px;
  padding-inline: 5px;
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  background: var(--elevated);
  box-shadow: inset 0 -1px 0 var(--line);
  color: var(--ink-secondary);
  font: 500 11px/1 var(--font-code);
}
```

Render the highlight span initially `hidden`. In the forced-colors media block give the active option an inset `1px solid Highlight` outline and suppress the painted highlight. Use `--ink` for the active keycap. Retain the existing `entry.shortcut` source, hide decorative keycaps from result announcements and keep shortcut help’s labeled rows. Render the Enter hint for the selected desktop row with no explicit shortcut. Use a 130ms `--ease-exit` cancellation animation with the existing 140ms close timer. Preserve synchronous handoffs to a destination modal and reduced-motion timing. At `≤767px` keep the drag handle, inline snap height and `--kb-inset`. Use a solid `--elevated` sheet, 16px top corners, a 44px close target, 16px search text and 48px rows. Hide both shortcut badges and Enter hints along with the keyboard footer. Keep shortcut help as a centered window with 12px safe side gutters and wrapping label/key rows.

## 3. Context drawer

**`ContextDrawer.tsx`.** Add `subtitleId = useId()` and link the optional subtitle with `aria-describedby={subtitle ? subtitleId : undefined}`. Keep the drawer title ID, header actions and opener restoration. In the document key handler, yield when `event.defaultPrevented` or a native `dialog[open]` is present, so Escape and Tab stay with the top modal. Filter focusable candidates by `getClientRects().length > 0` and exclude descendants of `[inert]` or `[aria-hidden="true"]`. Respect the ProjectMemory overflow menu’s window-capture Escape ordering. Retain the existing distinction between dismissal and focus moved to a destination.

Use separate Motion enter and exit targets. Desktop panel enters from `{ x: 24, opacity: 0 }` to `{ x: 0, opacity: 1 }` over 220ms using the existing `--ease-out` curve as a tuple. Exit to `{ x: 20, opacity: 0 }` in 130ms with `[0.4, 0, 1, 1]`. Put the exit duration on the `exit` target so it takes precedence over the entry transition. Scrim fades in 160ms and out in 130ms. On mobile the panel continues from `y: '100%'` to the live `drag.dragOffsetY` or zero and uses `drag.sheetTransition` while open. Specify `y: '100%'` and a 130ms tween for exit. In reduced motion, render entry at rest and use `INSTANT_TRANSITION` on both exits. Keep direct drag movement while the finger is down.

**`context-drawer.css`.** Use a 432px full-height desktop edge panel with `border-inline-start:1px solid var(--line-strong)`, no outer radius, `box-shadow:inset 0 1px 0 var(--edge-highlight), -14px 0 40px -14px rgb(var(--shadow-rgb) / 0.24)`. Keep desktop `pw-glass-3` scoped to the shell and apply the same shadow value under the existing OLED glass specificity. Make the header `padding:14px 20px; gap:12px`, with a 17px/600 title, 12px subtitle and 34px close control. Let title and subtitle wrap with `overflow-wrap:anywhere` and `min-width:0` on the title column. Use `--ring` for close focus. Keep `.context-drawer__body` the only scrolling surface, with opaque `--paper`, 20px inset, 8px scroll padding and safe-area/keyboard padding applied once. At `≤767px` retain a solid full-width sheet, 16px top corners, current 62/92dvh snap points, 16px body inset, 44px close button and 28px drag-handle zone. Make the top rule the only outer border. Keep drag props off the header actions. Use `--backdrop` for the scrim at every breakpoint.

## 4. Project memory

**`ProjectMemory.tsx` compact branch.** Keep page coverage computed from `drawerScopeState` and the selected scope indicated by `aria-pressed`. Render status from the same displayed cohort. For the zero-gap mastered fraction use `sortedStoryCards.filter(card => diagnosticsFor(card).band === 'mastered').length` over `sortedStoryCards.length`, so the page status counts the topics visible in its drawer. When page scope falls back to the course, keep the current one-line live explanation directly after the scope strip. Keep `focusStory` and `restStories` sourced from the existing sort. In `renderStoryBody` put the summary immediately after the topic row, then the prerequisite chain, memory freshness, actions and evidence disclosure. Promote “回看原文” to a visible secondary action when `focus` exists and remove the duplicate source item from `StoryOverflowMenu`; leave mastery and correction in that menu. Keep `openSource(focus)`, the existing diagnostic basis, `SourceList` page mapping, feedback action state and inert collapsed content. Keep the manual-analysis consent affordance and existing price state.

**`project-memory.css` compact branch.** Use `.pm-drawer-story { gap:12px; padding:0 0 16px }`; make `.pm-drawer-strip` a two-column `minmax(0,1fr) auto` grid with an 8px gap and a single lower hairline. At `≤767px`, stack the status above a two-equal-column scope control and give both scope buttons 44px targets. Let status and scope labels wrap. Style `.pm-drawer-fallback-note` as 12px muted text with 8px block spacing and no box. Give `.pm-story-card.is-focus` 14px block padding, 12px inline start padding and one 2px accent rail using its existing `--lumen-*-ink` band mapping. Drop the hover fill on static story articles and the second border from `.pm-story-card.is-nested` and `.pm-root-chain`. Keep the chain’s source graphic and 8px gap. Set `.pm-story-head` to `grid-template-columns:8px minmax(0,1fr) auto; align-items:baseline; gap:8px`; allow the topic to wrap at 16px/600, give summary 14px/1.55 and use a 4px freshness bar. On mobile let long evidence counts wrap under the topic by placing `.pm-story-head .pm-story-stat` in grid column `2 / -1`.

Style the remaining stories as hairline disclosure rows, with a 44px minimum row height, 13px titles that wrap, 12px count and a chevron. Use one solid `--line` rule above `.pm-story-why` and no enclosing evidence border in this compact branch. Keep the existing disclosure `0fr → 1fr` transition and `inert` gate. Keep overflow visible after the outer transition settles so the nested menu can extend into the drawer body. Keep source-page buttons at 6px radius, with accessible titles and 44px coarse-pointer targets that wrap in the source rail. Preserve horizontal overflow for wide KaTeX display math locally within the equation block.

**Full workbench.** Convert `.memory-band-bar` into an `aria-hidden` proportional chart using `span.memory-band-segment` and the existing calculated percentages. Keep `.memory-band-legend` as the named, count-bearing `aria-pressed` filter row, with the existing `toggleBandFilter` and “全部” action. Remove now-unused bar button hover and pressed rules. The count-bearing controls own keyboard and touch filtering at every breakpoint. Keep the current priority deduplication and search/sort results. Use a single bordered `--surface` priority block with 12px radius and 16px padding. Give the priority topic 18px/600 and show gap counts, evidence and error type as plain 12px metadata. Keep `.learning-card` and `.memory-stage` as hairline topic rows with readable evidence headings. At 390px, stack `.memory-toolbar` into two rows, let labels and actions wrap, and keep the evidence disclosure and sort buttons 44px high.

## 5. Model source and personal API

**`PersonalApi.tsx`.** Keep `default | personal | vault` and `list | create | edit | routing` as the existing state owners. Add `data-panel-view={tab === 'personal' ? panelView : undefined}` to `.personal-content` for editor-specific CSS. Keep the current tab roving focus, IDs and native dialog lifecycle. In the outer dialog header use the localized title “模型来源” and omit the generic subscription subtitle. In `SiteDefaultPanel`, use the existing `personal-quote` status line for the available credits value and the labeled “学习积分” link-button as its secondary action. Put the existing reasoning-budget explanation with the ratio disclosure, retaining its relationship to actual usage, and preserve distinct loading, error, empty and available model copy. Keep the existing credit retry, provider picker filters and active route. Within `.vault-card-title` render protocol and OAuth as plain muted text. Keep the active source marker and label together. Use the existing editor fields, pending states and sticky save footer. Keep validation messages, reference IDs and text-selection behavior on credential fields. Honor reduced motion in the two existing `scrollIntoView({behavior:'smooth'})` calls by choosing `auto` when reduced motion is requested.

**`personal-api.css`.** Keep desktop dialog `width:min(860px, calc(100% - 32px)); max-height:min(92dvh, 840px); border-radius:16px`. Use opaque `--paper`, the existing `--line-strong` border and the palette’s two explicit offset shadow layers. Remove both filter declarations on `::backdrop`. Use a `20px 24px 12px` header with a 20px/600 title and 36px close target. Use 36px tabs on a 3px inset, 8px track, and one `--line` border on the thumb in place of its halo. Keep tab geometry driven by `tab` and shorten the thumb’s translate to 160ms. Use `overflow:visible` on the three-column tab track so focus rings aren’t clipped. The `.personal-content` is the only vertical scroll owner. Use a 16px top inset, `scroll-padding-block:12px 96px` in editor views and `12px 16px` for list, default and vault views. Keep the sticky `.personal-footer` inside that scroller, with opaque `--paper`, top hairline, `12px 24px` padding and wrapping actions. Let the delete confirmation expand inside the scrollable area by making the footer static while it contains `.personal-confirm`. Disable the recess scale on mobile. Desktop entry uses existing `@starting-style` with `translateY(8px) scale(.99)`, 180ms `--ease-out` and reduced-motion bypass.

| Selector | Replacement treatment |
| --- | --- |
| `.personal-site-default` | Flat section, zero external shadow, 0 inline padding. Set `.personal-quote` to `display:flex; flex-wrap:wrap; gap:8px 16px; padding:12px 0; border-block:1px solid var(--line)` with 18px/600 tabular credit value. |
| `.personal-efforts` | Three `minmax(0,1fr)` columns with 12px gaps, 12px labels, 16px/600 values and 10px inset. Keep the explanatory sentence in the disclosure so “×” remains tied to output budget. |
| `.vault-row-card` | Hairline bottom rule, 12px vertical inset and no shadow. Active row gets a 2px inset `--accent` mark and 8px inline-start padding. Keep the existing source and action regions. Long models/hosts wrap with `overflow-wrap:anywhere`. |
| `.preset-grid`, `.preset-picker.is-fullstep .preset-grid` | Two `minmax(0,1fr)` columns at desktop widths, 8px gaps. At `≤600px` use one column for both selectors. Give each tile one hairline, 8px corners, 12px padding and a 52px minimum height. Bound the brand mark to 24px. |
| `.personal-fields`, `.personal-row`, `.personal-secret` | Set `min-inline-size:0` on the fieldset and shrinkable field wrappers. Keep 40px inputs with 6px corners and visible focus. Allow credential reveal and model controls to wrap without hiding the field errors. |

At `≤600px` use `width:calc(100% - 20px)`, 16px inner gutters, `max-height:calc(100dvh - max(10px, env(safe-area-inset-top)) - max(10px, env(safe-area-inset-bottom)))` and three equal 44px-minimum tab cells. Use 44px actionable targets and 16px text in editable inputs on mobile. Let `.personal-footer-actions` wrap with the primary action full width when its row no longer fits, ordered after cancel in DOM and visual order. Test with the real mobile keyboard open. Preserve `hideTrigger`, `onBeforeOpen`, `OPEN_MODEL_SOURCE_EVENT`, `is-recessed`, and the existing loading, OAuth, key, cloud and routing handler contracts.

## 6. Study account and receipts

**`StudyAccount.tsx`.** Keep the native top-layer dialog and its existing abort, loading, pagination, retry and pricing data. Lead the balance section with the existing total balance heading and value, followed immediately by the available/held note when applicable. Place lifetime earned/spent below that note in the existing totals `<dl>`, then daily progress. Keep account, auth and admin actions labeled. Keep the native pricing and reward disclosures below the ledger. Maintain the timestamp in local time and the existing study-day metadata and pricing units.

In `LedgerRow`, keep title and signed amount on the first line. Move `.study-account__entry-meta` outside `id={usageId}` so date, model and applicable study day are visible when collapsed. Put the existing receipt toggle in a second line after metadata and leave details and call charges in the controlled region. Preserve `aria-expanded` and `aria-controls`, accessible debit/credit text, precise amount formatting and source links. Keep “查看用量” stable or pair it with localized “收起用量” only if already in the catalog. Keep unloaded or zero-valued fields governed by their present conditions.

For nested launch from `SiteDefaultPanel`, make `onOpenCredits` receive the clicked button and pass `event.currentTarget`. Capture it in a ref in `PersonalApi` and pass that element as an optional `returnFocusTo` to `StudyAccount`. On account close, release the top-layer dialog, restore body overflow, then focus the connected trigger within the provider modal with `{ preventScroll:true }`. Fall back to the account’s captured previous focus for the workspace entry. Use the optional explicit target only when connected and still inside the open provider dialog. Keep the provider’s own close guard and `pagewise:credits-changed` notification.

**`study-account.css`.** Keep width `min(480px,100%)`, 14px desktop outer corners, full-height solid `--paper`, one inset-edge hairline and the context drawer’s offset shadow. Use a solid `--backdrop` with no filter. Use 220ms `translateX(20px)` entry and retain immediate dismissal for focus handoff. Header and footer are fixed flex siblings of `.study-account__scroll`; that middle region owns `overflow-y:auto`, `scrollbar-gutter:stable` and `scroll-padding-block:12px`. The desktop gutter is 24px. Use 20px/600 header title, 32px/600 balance, and two equal `minmax(0,1fr)` total columns at 18px/600. Use tabular figures. A single low-balance note retains the existing warm semantic rail. Style the ledger as contiguous rows with a lower 1px rule and 12px block padding. Remove hover fill from the static row. Use the following layout at all widths.

```css
.study-account__entry-heading {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 12px;
}
.study-account__entry-heading > strong {
  white-space: normal;
  overflow-wrap: anywhere;
  overflow: visible;
  line-height: 1.45;
}
.study-account__entry-heading > :is(.study-account__debit, .study-account__credit) {
  max-width: none;
  text-align: end;
  white-space: nowrap;
  font-variant-numeric: tabular-nums lining-nums;
}
.study-account__section-heading { flex-wrap: wrap; gap: 4px 12px; }
.study-account .study-account__receipt { min-height: 36px; }
```

At `≤600px`, keep the full-width zero-radius account layout. Set header/body/footer to 16px inline gutters widened by safe-area insets where needed. Give header close, receipt, pagination and auth actions 44px targets and keep footer “返回学习” full width with bottom safe-area padding. Let wrapped titles occupy the first column and keep amounts at the end. Leave native disclosure affordances visible with reduce-motion, with immediate open/close and no reveal translation.

## Acceptance for the implementation pass

| Check | Expected at 1440×900 Light and Dark, and at 390×844 in both themes |
| --- | --- |
| Masthead | Visible box measures 48px and the reader/margin tools share their 44px baseline. Reader hide/reveal, focus, compact reader and avatar menu introduce no extra space. The six controls remain reachable in a single row. |
| Command palette | Arrow repeat, stationary pointer, mouse motion, Home/End, wrap, query updates, scrolling and IME never desynchronize selection and Enter. The glide occurs for visible adjacent same-group rows only. Escape returns focus, command handoff focuses the destination and the mobile keyboard leaves results reachable. |
| Drawer and memory | Desktop scrim and panel exit within 130ms. Mobile 62%/92% drag, inner scroll and swipe-dismiss work together. Page fallback is visible. Long topics and equations stay readable. Scope count matches shown topics. Evidence jumps focus to the destination and nested menu Escape closes only that menu. |
| Provider and account | Tab keys and arrows honor the active tab and busy guard. Check no-model and network states, provider search with long names, key validation and save reachability on mobile. Open credits from the provider, close back to its trigger, then close provider back to its opener. Check a failed ledger page fetch retains its last page, retry succeeds, and collapsed receipts still show date and amount. |
| Materials and accessibility | Light and Dark readable metadata meets 4.5:1. White and OLED inherit the global surface ladder. Check forced colors, reduced motion, keyboard focus rings and fallback with backdrop filtering disabled. Inspect the last row, focus ring and footer at mobile keyboard height. |

Run `node --test src/tests/v5-visual-guards.test.mjs` and `npm --prefix src test` after implementation, then inspect the real browser at the viewport sizes above. The six guards cover tokenized glass and global fallback, approved infinite animations, clean reader paper, `--lumen-*-ink` for semantic strokes and borders, the five focus probe classes and masthead height ownership. Preserve the direct command trigger’s `--pw-hairline` declaration and native dialog interaction assertions in the council tests. All six v5 guards passed on the source baseline. Browser and behavioral acceptance are pending implementation.
