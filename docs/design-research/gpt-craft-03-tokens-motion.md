# Pagewise token, glass and motion blueprint

Implementation spec by GPT-Craft-Spec-03. The code blocks describe source edits for the implementation owner. The deliverable is this Markdown file. All recipes use the existing styling stack and Motion package.

## Design references applied

| Reference | Pagewise decision |
|---|---|
| DESIGN.md and Refero Styles | Use the editorial hierarchy of paper, ink, 1px rules and weight. Keep Pure White's canvas white and separate white surfaces with a single rule. |
| SmoothUI | Move one shared indicator between selected radio options. Keep radio focus, checked state and geometry independent of animation. |
| Kinetics | Retain the measured, critically damped key release and near-critical shared indicator. Give dismissals a fixed time budget. |
| MicroKit | Give presses a small, immediate scale change and a bounded local response. Keep reader-tool hover on the same plane. |
| Liquid Glass | Use one directional inner rim on floating material, with a steady fill and a solid OLED path. Keep reading paper and highlights outside the glass stack. |
| shadcn/ui | Keep the existing `Button` variant, native interaction and focus contract. Map variants to Pagewise's semantic tokens in CSS. |

[Pagewise design constitution](../../DESIGN.md) · [Reference catalog](../DESIGN_RESOURCES.md) · [Motion reference slice](sites-07-kinetics-microkit.md) · [Glass reference slice](sites-08-glass-optics.md)

## Findings and ownership

| Location | Finding and prescribed owner |
|---|---|
| `globals.css:184–187, 284–287, 512, 706–709` and `tactile-motion.css:23–29` | The elevation tokens contain a perimeter ring. A bordered CTA or study dialog paints two edges. A true drop shadow and a perimeter ring need distinct tokens. The reader's borderless sheet owns its ring through `--shadow-sheet`. |
| `workspace-theme.css:57–62, 105–113, 134` and `gentle-toast.css:29–53` | Select focus paints a border, halo and outline. Drawer and toast borders coexist with ring-bearing shadows. The select gets one offset outline. Drawers and toast cards keep their 1px border and use edge-free elevation. |
| `globals.css:425–462`, `appearance.css:3–16, 614–617` | Tier 1 and the Appearance sheet lack a normal inner rim. OLED's selector overwrites every glass utility's shadow and border color. That can replace a toast's tone border. Put the optics on shared tokens and let the component own its perimeter. |
| `globals.css:228–300, 323–423, 515–517` and `tactile-motion.css:16–21` | Pure White can inherit dark semantic colors and shadows when boot CSS sees dark plus white. A workspace-local `color-scheme` can also contradict the root. The dark control line at 11% is weaker than the 15.5% strong line. Resolve the effective mode in the root cascade and bring control contrast into order. |
| `appearance.css:145–153, 379–387, 484–519` | The two indicators duplicate surface values. The switch has a hard-coded thumb and per-theme checked override. Reuse segment and action roles so checked, unchecked and focus states stay legible. |
| `tactile-motion.css:73–91, 140–148, 179–214` and `TactileButton.tsx:33–54` | The active `transition-duration` overrides every paint channel. Several reader controls are eligible for secondary lift. The 420ms ripple and feedback halo outlast a quick press. Use one timing slot for scale, flat reader hover and bounded status feedback. |
| `SpringPill.tsx:24–37` and `motion-tokens.ts:3–20, 31–35` | The shared preset already matches DESIGN.md. Reduced motion still enters the layout-projection code path through `layoutId`. Render a static span when reduced. |
| `GentleToast.tsx:215–232, 289–311` | Nonfinal cards inherit the entry spring on exit. The final card leaves immediately because its presence host unmounts with it. Keep the host mounted and put a fixed tween on every exit. |

### Weight audit

The requested CSS, TS and TSX files use standard explicit weights. The observed `550` and `650` declarations are **nonstandard integer weights** in adjacent components. Replace those declarations in place and use a role-based mapping. Body `400`, labels and metadata `500`, selected controls and emphasis `600`, editorial heading `700`. Keep decimal font sizes and the `@font-face` variable-axis descriptors in `absolutely-fonts.css`.

| Replacement | Existing declaration locations |
|---|---|
| `550` → `500` | `note-graph-clusters.css:496`, `highlight-overlay.css:482,752`, `personal-api.css:1016,1630,1899`, `tutor-controls.css:122`, `learner-profile-panel.css:103,151`, `course-skill-panel.css:95,293` |
| `650` → `600` | `reader.css:366`, `markdown-answer.css:33` |

For shorthand declarations keep their font size, line height and family. For example, `font: 550 12px/1 var(--font-sans)` becomes `font: 500 12px/1 var(--font-sans)`. Leave native `strong` semantics and font loading intact.

## 1. Semantic tokens and the four-mode cascade

In `globals.css`, replace the base `--shadow-2` and `--shadow-3` declarations with the definitions below. Keep `--shadow-1` for borderless consumers and `--shadow-sheet` for reading paper. Keep the current numeric primary palette values. Put the new defaults in the existing palette `:root` block. Replace its existing `--glass-*-bg`, `--ring`, `--shadow-nav` and `--bevel-button` values in place.

```css file=src/app/globals.css
:root {
  --ring: var(--accent-ink);
  --primary-hover: var(--accent-hover);
  --primary-foreground: var(--accent-foreground);
  --floating-line: var(--line-strong);
  --switch-off: #767681;
  --switch-thumb: #ffffff;
  --bevel-button: inset 0 1px 0 rgb(255 255 255 / 0.14);

  --glass-1-bg: color-mix(in srgb, var(--paper) 78%, transparent);
  --glass-2-bg: color-mix(in srgb, var(--paper) 80%, transparent);
  --glass-3-bg: color-mix(in srgb, var(--elevated) 94%, transparent);
  --glass-rim-light: rgb(255 255 255 / 0.72);
  --glass-rim-shade: rgb(var(--shadow-rgb) / 0.06);
  --glass-inner-rim:
    inset 0 1px 0 var(--glass-rim-light),
    inset 0 -1px 0 var(--glass-rim-shade);

  --shadow-nav: 0 10px 30px -16px rgb(var(--shadow-rgb) / 0.16);
  --elevation-2:
    0 6px 20px -4px rgb(var(--shadow-rgb) / 0.08),
    0 2px 6px -1px rgb(var(--shadow-rgb) / 0.04);
  --elevation-3:
    0 20px 48px -12px rgb(var(--shadow-rgb) / 0.14),
    0 4px 14px -2px rgb(var(--shadow-rgb) / 0.06);
  --shadow-2: var(--elevation-2), 0 0 0 1px var(--floating-line);
  --shadow-3: var(--elevation-3), 0 0 0 1px var(--floating-line);
}

:root:where([data-theme="dark"]:not([data-background="white"]), [data-background="black"]) {
  --control-line: rgb(255 255 255 / 0.22);
  --glass-rim-light: rgb(255 255 255 / 0.16);
  --glass-rim-shade: rgb(var(--shadow-rgb) / 0.22);
  --elevation-2:
    0 6px 20px -4px rgb(var(--shadow-rgb) / 0.38),
    0 2px 6px -1px rgb(var(--shadow-rgb) / 0.24);
  --elevation-3:
    0 20px 48px -12px rgb(var(--shadow-rgb) / 0.54),
    0 4px 14px -2px rgb(var(--shadow-rgb) / 0.32);
}

:root[data-background="black"] {
  --control-line: var(--pw-hairline);
  --floating-line: var(--control-line);
  --glass-rim-light: rgb(255 255 255 / 0.12);
  --glass-rim-shade: rgb(var(--shadow-rgb) / 0.24);
  --glass-1-bg: var(--elevated);
  --glass-2-bg: var(--elevated);
  --glass-3-bg: var(--elevated);
  --glass-1-filter: none;
  --glass-2-filter: none;
  --glass-3-filter: none;
}
```

- **Dark palette** Replace the selector of the full `:root[data-theme="dark"]` palette block at line 228 with the `:root:where(...)` selector above. Merge in its new declarations. Remove that block's duplicate `--glass-*-bg`, `--glass-*-filter`, `--shadow-2` and `--shadow-3` declarations. The default root and the dark root then share specificity and source order gives dark its own values. The solid backdrop selectors have higher specificity.
- **Pure White** Remove its duplicate glass backgrounds and filter presets and keep its authored white surfaces. It now starts from the light palette, including light `--success`, `--warning`, `--error`, `--info`, `--backdrop` and elevation. Use the white palette's own lines and focus ink.
- **OLED Black** Merge the black declarations into the existing black palette block. Keep `--pw-hairline: #52545b` in the black block of `tactile-motion.css` as the single value owner. Delete that block's duplicate `--control-line` and hard-coded `--pw-control-rest` and `--pw-control-hover`. The base recipes derive rest and hover from `--elevated` and `--ink`.
- **Native chrome** Delete the workspace-local `color-scheme: light/dark` rules at `globals.css:515–517`. Let native controls inherit the root scheme. In the dark body-gradient selector at line 497, require `:not([data-background="white"], [data-background="black"])` so pure backdrops stay flat. This covers persisted/boot combinations before `ThemeProvider` reconciles the attributes.
- **Select** Keep the two existing arrow assets. Change the dark arrow selector to `:root:is([data-theme="dark"]:not([data-background="white"]), [data-background="black"]) .workspace select` and use encoded strokes `%23686872` (light) and `%239A9AA6` (dark). Use `var(--control-line)` for the resting border in `.workspace select`; use `var(--ink-secondary)` for its hover border. Keep the right arrow gutter. Replace `:focus-visible` with the rule below and keep the existing forced-colors `Highlight` override.

```css file=src/app/workspace-theme.css
.workspace select:focus-visible {
  outline: var(--focus-ring-width) solid var(--ring);
  outline-offset: var(--focus-ring-offset);
}
```

| Effective mode | Canvas / panel / elevated | Control and overlay expectations |
|---|---|---|
| Light plaster | `#F6F5F2 / #FCFBF9 / #FFFFFF` | Warm fill, dark 19%-alpha control edge, 72% white top rim on glass. |
| Dark inkstone | `#0D0D0F / #131316 / #1B1B1F` | 22%-alpha control edge, 16% white top rim, brighter state ink. |
| Pure White | `#FFFFFF / #FFFFFF / #FFFFFF` | The 1px theme edge and wash carry structure across intentionally equal whites. Native controls and semantic tones use the light scheme even during a dark-to-white startup. |
| OLED Black | `#000000 / #0A0A0C / #141417` | Black desk and canvas, #52545b interactive/perimeter line on floating chrome, 12% white top rim, opaque filter-free glass. |

## 2. Material assembly and a single perimeter

Replace `globals.css:425–462` with the block below. Tier utilities supply material. `--glass-elevation` lets a component with a real border select edge-free elevation. Set it on a selector that combines the component class and its tier utility. Each tier initializes its own elevation so nested glass surfaces pick their correct level. A component that sets `box-shadow` directly uses the same rim and elevation tokens in its own declaration.

```css file=src/app/globals.css
.pw-glass-1 {
  background: var(--glass-1-bg);
  -webkit-backdrop-filter: var(--glass-1-filter);
  backdrop-filter: var(--glass-1-filter);
  box-shadow: var(--glass-inner-rim);
}
.pw-glass-2 {
  --glass-elevation: var(--shadow-2);
  background: var(--glass-2-bg);
  -webkit-backdrop-filter: var(--glass-2-filter);
  backdrop-filter: var(--glass-2-filter);
  box-shadow: var(--glass-inner-rim), var(--glass-elevation);
}
.pw-glass-3 {
  --glass-elevation: var(--shadow-3);
  background: var(--glass-3-bg);
  -webkit-backdrop-filter: var(--glass-3-filter);
  backdrop-filter: var(--glass-3-filter);
  box-shadow: var(--glass-inner-rim), var(--glass-elevation);
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  :root {
    --glass-1-bg: var(--elevated);
    --glass-2-bg: var(--elevated);
    --glass-3-bg: var(--elevated);
  }
}
```

| Surface | Exact in-place edit |
|---|---|
| Bordered primary controls in `tactile-motion.css:23–29` and `globals.css:512` | `box-shadow: var(--bevel-button)`. In those rules and the paired hover rules, use `--primary-foreground` and `--primary-hover` for primary states. The solid fill and existing 1px border carry the edge. |
| `.study-tool-dialog` in `globals.css` | `box-shadow: var(--elevation-3)`. Keep its real border and scope glass to its existing tokenized `::backdrop`. |
| `.workspace .desk>.library.is-open` and `.workspace .desk>.margin-panel.is-open` in `workspace-theme.css` | Replace their `box-shadow` in place with `var(--elevation-3)`. Keep the library's existing mobile perimeter and the margin panel's base left rule. |
| Bordered `.pw-glass-2/3` consumers owned by adjacent swarm slices | Set `--glass-elevation: var(--elevation-2)` or `var(--elevation-3)` on the existing surface. If its stylesheet supplies `box-shadow` directly, replace that declaration with `var(--glass-inner-rim), var(--elevation-2)` or `var(--elevation-3)`. Keep its existing 1px border. |
| Borderless reader paper and static inline cards | Retain paper's existing `--shadow-sheet` ownership and archival colors. Static cards use their real `--line` and an opaque role fill. |

### Appearance sheet and controls

Replace the properties below inside the corresponding rules. Remove the old three-layer scroll-background declarations from `.appearance-content` and remove the OLED-specific `.appearance-sheet` rule. The sheet itself draws the top rim above its opaque header via an inert pseudo-element. Keep the existing radius and actual padding. Use `--dur-panel` on the existing sheet entrance and exclude `.appearance-sheet` from the global `dialog[open]:not(...)` entrance in `globals.css:595` so the dialog honors its own 200ms curve.

```css file=src/components/appearance.css
.appearance-sheet {
  border-color: var(--floating-line);
  background: var(--glass-3-bg);
  -webkit-backdrop-filter: var(--glass-3-filter);
  backdrop-filter: var(--glass-3-filter);
  box-shadow: var(--elevation-3);
}
.appearance-sheet::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 2;
  border-radius: inherit;
  box-shadow: var(--glass-inner-rim);
  pointer-events: none;
}
.appearance-sheet[open] {
  animation: appearance-sheet-enter var(--dur-panel) var(--ease-out) backwards;
}
.appearance-content {
  background: transparent;
}

.theme-choices,
.note-ai-route-modes {
  background: var(--seg-track);
}
.theme-choice-pill,
.note-ai-route-pill {
  border-radius: var(--radius-xs);
  background: var(--seg-thumb);
  border: 1px solid var(--control-line);
}
.theme-choices label:has(input:checked),
.note-ai-route-modes label:has(input:checked) {
  color: var(--accent-ink);
  font-weight: 600;
}
.appearance-switch__track {
  background: var(--switch-off);
  box-shadow: none;
  transition: background-color var(--dur-hover) var(--ease-state);
}
.appearance-switch__track::after {
  background: var(--switch-thumb);
  box-shadow: 0 1px 3px rgb(var(--shadow-rgb) / 0.22);
  transition: transform var(--pw-spring-tactile);
}
.appearance-switch input:checked + .appearance-switch__track {
  background: var(--primary-fill);
  box-shadow: none;
}
.appearance-switch input:checked + .appearance-switch__track::after {
  background: var(--primary-foreground);
  transform: translateX(16px);
}
```

Delete the old dark/OLED switch thumb selectors. Use `--primary-foreground` and `--primary-hover` for the existing `.appearance-done` action. Use `background-color: var(--paper)` in the manual model select so the workspace arrow image survives. Keep its existing block padding and give it `padding-inline: 10px 32px`. Keep the real borders on focusable inputs and the existing reduced-motion block. Under forced colors, set `outline-color: Highlight` on the existing focus-visible selectors for the theme labels, route labels and switch track, and `border-color: Highlight` on the selected indicator. These are distinct focus and selection cues.

## 3. One timing owner per interaction

| Motion | Exact curve | Execution |
|---|---|---|
| Press in | `65ms cubic-bezier(0.22, 1, 0.36, 1)` to `scale(0.97)` | CSS native `:active`, same box metrics. Paint keeps its `150ms` state duration. |
| Release | `SPRING_TACTILE` `800 / 40 / 0.5`, damping ratio 1.000 | `ThemeProvider` already samples the spring into `--pw-spring-tactile`. Its `155ms var(--ease-out)` fallback is used before hydration or without CSS `linear()`. |
| Shared indicator | `SPRING_SNAPPY` `460 / 36 / 0.7`, damping ratio ≈1.003 | Existing Motion `layoutId` with a static initial mount. |
| Button confirmation | Existing `SPRING_CHECKMARK` `560 / 26 / 0.6`, damping ratio ≈0.709 | Small icon-only scale-in. Loading keeps the existing whitelisted `pw-spin`. |
| Toast in | `SPRING_GENTLE` `visualDuration: 0.28, bounce: 0.06` for `y: 6 → 0`, opacity `140ms var(--ease-out)` | Existing `m.div` and `AnimatePresence`. |
| Toast out | `120ms cubic-bezier(0.4, 0, 1, 1)` for opacity and `y: 0 → 4` | Explicit exit tween in the presence boundary. |

### Button

Change the shared transition rule in `tactile-motion.css:59–93` in place. Its base gets `--pw-transform-timing: var(--pw-spring-tactile)` and the transition below. In its existing active block add `--pw-transform-timing: var(--dur-instant) var(--ease-out)` and delete `transition-duration: 65ms`. Keep the `:active:not(:disabled, [aria-disabled="true"])` guard and `scale(0.97)`. Normalize the two variant active scales at lines 119 and 147 to `0.97`. For reduced motion also set `scale: none !important` next to the existing `transform: none !important` on the shared hover/active selector.

Remove the hover lift blocks from the primary and secondary shared selectors. Remove the shared primary `::after` sweep and its reduced-motion override, along with `--pw-primary-lifted` and `--pw-lifted`. The landing CTA already has its own `landing-page.module.css:216–252` sweep and hover treatment. Remove the `motion-safe:enabled:hover:[transform:translateY(-1px)]` and `motion-safe:enabled:active:scale-[0.97]` classes from `ui/button.tsx:8` so the shared CSS owns geometry. Remove the redundant transform transition and active block from `workspace-theme.css:19–30`. Use this late flat rule so nested reader chrome is flat in rest, hover and press. Keep selected highlight-dot and toggle treatments in their own styles.

```css file=src/components/styles/tactile-motion.css
/* Place this declaration list inside the shared timing rule. */
:root :is(
  .pw-button, .ws-send, .ws-action, .pw-reader-tool, .reader-selection-bar button, .sh-tab, .pw-nav-btn,
  .workspace-bar .bar-control, .workspace-bar .bar-wordmark, .composer-actions .send-button,
  .thread-action-pill, .thread-add, .quick-actions button, .page-prompts button,
  .ws-answer-actions button, .ws-multimodal-chip, .panel-tabs > button, .shelf-views button,
  .reader-toolbar button, .reader-toolbar summary, .reader-selection-actions button,
  .reader-crop-actions button, .hl-inspector-action, .hl-inspector-icon-btn,
  .sh-primary, .primary-button, .import-button, .send-button,
  .sh-resume-button, .sh-ghost-import, .composer-quick-chips button, .composer-capsule,
  .sh-search-trigger, .sh-nav-item, .sh-views button,
  .sh-segmented button, .sh-review-mode-tabs button, .sh-review-actions button, .sh-weakness-drill,
  .ng-chip-btn, .ng-preview-actions button, .ng-zoom-bar button, .ng-segmented button,
  .ng-neighbor-jump, .ng-preview-close, .ng-local-link-btn
) {
  --pw-transform-timing: var(--pw-spring-tactile);
  transition:
    transform var(--pw-transform-timing),
    opacity var(--dur-hover) var(--ease-state),
    background-color var(--dur-hover) var(--ease-state),
    border-color var(--dur-hover) var(--ease-state),
    box-shadow var(--dur-hover) var(--ease-state),
    color var(--dur-hover) var(--ease-state);

  &:active:not(:disabled, [aria-disabled="true"]) {
    --pw-transform-timing: var(--dur-instant) var(--ease-out);
    scale: none;
    transform: scale(0.97);
    box-shadow: inset 0 1px 3px rgb(var(--shadow-rgb) / 0.18);
  }
}
:root :is(.pw-reader-tool, .reader-toolbar :is(button, summary)):not(.hl-dot, [aria-pressed="true"]) {
  box-shadow: none;
}
:root :is(.pw-reader-tool, .reader-toolbar :is(button, summary)):not(.hl-dot, [aria-pressed="true"]):is(:hover, :active):not(:disabled, [aria-disabled="true"]) {
  transform: none;
  box-shadow: none;
}

.pw-button[data-variant="destructive"] {
  border-color: var(--error);
  background: var(--error);
  color: var(--primary-foreground);
}
.pw-button[data-variant="destructive"]:hover:not(:disabled, [aria-disabled="true"]) {
  border-color: color-mix(in srgb, var(--error) 88%, var(--ink));
  background: color-mix(in srgb, var(--error) 88%, var(--ink));
}

.pw-tactile-ripple {
  animation: pw-ripple var(--dur-dialog) var(--ease-out) 1 both;
}
@keyframes pw-ripple {
  from { transform: translate(-50%, -50%) scale(0); opacity: 0.10; }
  to { transform: translate(-50%, -50%) scale(1); opacity: 0; }
}
:root button.pw-button.pw-tactile:is([data-status="success"], [data-status="error"]) {
  --pw-feedback: var(--success);
  border-color: var(--pw-feedback);
  background: color-mix(in srgb, var(--pw-feedback) 10%, var(--paper));
  color: var(--pw-feedback);
  box-shadow: none;
}
:root button.pw-button.pw-tactile[data-status="error"] {
  --pw-feedback: var(--error);
}
@keyframes pw-confirm {
  from { transform: scale(0.88); opacity: 0.5; }
  to { transform: none; opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .pw-tactile-ripple {
    animation-duration: 0s;
    opacity: 0;
  }
}
```

Merge the shared timing replacement into the existing selector so its focus and reduced-motion blocks stay attached. Replace the old hard-coded destructive rest and hover rules in place. Reduce that variant's CVA paint classes to its existing `border` utility so those rules own the paint. Remove the old button-wide `pw-shake` animation and its keyframes. The icon and localized status communicate failure. In the final reduced-motion block replace `.pw-tactile-ripple { display: none; }` with the above zero-duration rule so a live preference switch can finish the pending ripple cleanup. Keep the existing static loading and confirmation icon states. In `TactileButton.tsx` respect the caller's ARIA disabled state before creating the ripple and tie cleanup to its instance. Keep the existing label and status DOM.

```tsx file=src/components/TactileButton.tsx
onPointerDown={event => {
  onPointerDown?.(event);
  const ariaDisabled = props['aria-disabled'];
  if (event.defaultPrevented || !event.isPrimary || event.button !== 0 || disabled || loading
      || ariaDisabled === true || ariaDisabled === 'true' || prefersReducedMotion()) return;

  const box = event.currentTarget.getBoundingClientRect();
  const x = event.clientX - box.left;
  const y = event.clientY - box.top;
  const size = 2 * Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y));
  setWave(previous => ({ x, y, size, id: (previous?.id ?? 0) + 1 }));
}}
```

In the existing ripple span use `onAnimationEnd={() => setWave(current => current?.id === wave.id ? null : current)}`. The native button owns keyboard activation and the caller's existing click handler.

### Shared indicator

Replace `SpringIndicator` with the function below. Drop `resolveMotionTransition` from this file's import. Preserve `SpringLayoutGroup`, both exports and the unique IDs supplied by each group. The existing radio controls own selection.

```tsx file=src/components/SpringPill.tsx
function SpringIndicator({ layoutId, className, style }: SpringIndicatorProps) {
  const reduced = Boolean(useReducedMotion());
  const indicatorProps = { 'aria-hidden': true, className, style } as const;

  if (reduced) return <span {...indicatorProps} />;

  return (
    <m.span
      {...indicatorProps}
      layoutId={layoutId}
      initial={false}
      transition={SPRING_SNAPPY}
    />
  );
}
```

## 4. Toast motion and responsive material

Add these exports beside `EASE_GALLERY` in `motion-tokens.ts`. CSS uses milliseconds and Motion uses seconds. The exit constant uses the same coordinates as `--ease-exit`.

```ts file=src/lib/motion-tokens.ts
export const EASE_EXIT: MotionEaseTuple = [0.4, 0, 1, 1];

export const TOAST_FADE_IN = {
  type: 'tween',
  duration: 0.14,
  ease: EASE_GALLERY,
} as const;

export const TOAST_EXIT = {
  type: 'tween',
  duration: 0.12,
  ease: EASE_EXIT,
} as const;
```

In `GentleToast.tsx` import `INSTANT_TRANSITION`, `SPRING_GENTLE`, `TOAST_FADE_IN` and `TOAST_EXIT` from `motion-tokens`. Remove `MOBILE_QUERY`, `subscribeMobile`, `getMobileSnapshot` and `isMobile` from the card, its caller and props. CSS owns the breakpoint. Delete the `visibleItems.length === 0` early return so the existing `AnimatePresence initial={false}` stays mounted. Leave the stable `key={item.id}`, `onDismiss`, timer and hover/focus pause behavior in place. Change only the material and motion props of the existing `m.div`.

```tsx file=src/components/GentleToast.tsx
className="gentle-toast pw-glass-1"
initial={reducedMotion ? false : { opacity: 0, y: 6 }}
animate={{
  opacity: 1,
  y: 0,
  transition: reducedMotion ? INSTANT_TRANSITION : { opacity: TOAST_FADE_IN, y: SPRING_GENTLE },
}}
exit={{
  opacity: 0,
  y: reducedMotion ? 0 : 4,
  transition: reducedMotion ? INSTANT_TRANSITION : TOAST_EXIT,
}}
```

Replace the toast container's `border` color value, remove its original `box-shadow` and `.gentle-toast--solid`, and add the higher-specificity material rule below. Keep tone border rules after the base border and use the shared floating line inside each existing tone mix. Remove `gentle-toast-sparkle` and its use, and render the existing success glyph slot as `<Check size={15} />` via the project's existing `lucide-react` import. The card entrance supplies the motion and its icon remains a flat semantic indicator.

```css file=src/components/gentle-toast.css
.gentle-toast {
  border: 1px solid var(--floating-line);
}
.gentle-toast.pw-glass-1 {
  box-shadow: var(--glass-inner-rim), var(--elevation-2);
}
.gentle-toast[data-tone="success"] {
  border-color: color-mix(in srgb, var(--success) 32%, var(--floating-line));
}
.gentle-toast[data-tone="error"] {
  border-color: color-mix(in srgb, var(--error) 45%, var(--floating-line));
}
.gentle-toast__action:focus-visible,
.gentle-toast__dismiss:focus-visible {
  outline: var(--focus-ring-width) solid var(--ring);
  outline-offset: var(--focus-ring-offset);
}
@media (forced-colors: active) {
  .gentle-toast__action:focus-visible,
  .gentle-toast__dismiss:focus-visible {
    outline-color: Highlight;
  }
}
@media (max-width: 767px) {
  .gentle-toast.pw-glass-1 {
    --glass-1-bg: var(--elevated);
    --glass-1-filter: none;
    box-shadow: var(--elevation-2);
  }
}
```

Keep the existing mobile region sizing and safe area. Remove its redundant `.gentle-toast { background: … }` declaration. Use `var(--ease-state)` on toast action and dismiss state transitions. Retain their reduced-motion `transition: none` and remove the obsolete reduced-motion sparkle rule.

## 5. Implementation order and acceptance

1. Land the root palette, elevation split and glass utility changes together. Inspect bordered surfaces and keep an explicit border owner for each. If a legacy glass consumer already sets `box-shadow`, update that declaration at its owner.
2. Land tactile, Appearance and Toast consumers. Test rapid pointer presses, disabled and loading controls, keyboard radio movement, repeated toast IDs and dismissing the final card. Keep tone and aria-live behavior alongside the existing store and timer logic.
3. Run `node --test src/tests/v5-visual-guards.test.mjs` and `cd src && npm test`. The guards scan CSS and TSX, so a Markdown render alone cannot verify integration.
4. At 1440×900 and 390×844, inspect all four modes, then force both `dark + white` and `light + black` on the root to check bootstrap parity. Test motion reduction and forced colors, scroll the Appearance content, review a PDF and its highlight at an overlay edge, and exercise normal/prefixed/unsupported glass and the 767px mobile boundary. Verify that border and rim stay distinguishable at DPR 1 and 2, the mobile canvas stays solid, and the last toast exits in 120ms under normal motion and immediately under reduced motion.

### Guard contract

| v5 guard | Recipe invariant |
|---|---|
| 1 | Every filter declaration is the exact `var(--glass-N-filter)` form, including the webkit forms. `none` is only a token value. The support query stays in `globals.css` and accepts native or prefixed support. |
| 2 | The ripple and confirmation are finite. The existing `pw-spin` name remains whitelisted. The `pw-leaf-breeze` gate and the other infinite animations retain their existing selectors. |
| 3 | Every glass filter selector is floating UI or a modal backdrop. Reader sheet and highlight selectors gain no filter, backdrop filter or blend mode. |
| 4 | Lines use theme roles, semantic tone roles or a system focus color. Lumen references on line properties retain their `-ink` suffix. |
| 5 | `nb-editor`, `nl-split-editor`, `composer`, `reader-scroll` and `hl-inspector` remain in their original TSX paths. |
| 6 | `workspace-nav.css` remains the sole definition of masthead height. |

### Contrast and verification scope

The computed sRGB worst case uses a black backdrop for Light and Pure White, white for Dark, and the opaque elevated fill for OLED. Across the four modes, toast body text is at least 8.50:1, its weakest tone icon is at least 3.49:1, and the focus ink over the 7% hover wash is at least 3.43:1. Appearance's exposed muted text is at least 4.82:1 on the proposed 94% tier. These are color calculations for the proposed fills. Integrated browser, accessibility and perception checks belong to the implementation acceptance pass.

The existing checkout passed all six v5 guards and all 797 tests in `npm test`. All ten fenced CSS/TS/TSX recipes parsed. The same six guards passed with the recipe text overlaid onto source reads in memory. TypeScript reported zero diagnostics in the four recipe-integrated TS/TSX files in memory. Browser rendering and full-suite verification of integrated recipes are pending source implementation.
