# Pagewise /login · Study desk and interaction blueprint

GPT-Craft-Spec-02 · Source audit and implementation specification

## [DIAGNOSIS]

| Surface | What the current code does | Craft gap |
|---|---|---|
| Desktop gallery · Light | The architectural still already contains a book, pen and prism. A looping video, three drifting haze layers, a grid and a heavy scrim sit behind a 424px, dark-only scene switcher. | The image and demo compete for attention. The formula, review and graph feel like separate promo cards even though they illustrate the same study session. |
| Desktop gallery · Dark | The still and video are dimmed to `brightness(0.45)` beneath a second dark scrim. The stage keeps the same `rgba(14, 15, 19, 0.82)` fill across themes. | The book and desk plane lose definition. The stage reads as a dark rectangle with a shadow, with little visible change in material between Light and Dark. |
| Desktop authentication | `.authCard` is a 396px transparent section. Card, welcome and form each run overlapping entrance animations. `.authColumn` mounts 36 dust particles, whose eligible fine-pointer path continuously redraws. | The controls have no shared surface. Entry motion buries the heading and form under three successive fades. Dark dust halos and pointer filaments add movement behind the most important text. |
| Form controls | Input focus overrides the error border and uses one low-opacity shadow. Password reveal swaps icons instantly. OTP and password forms differ in field grouping. The strength segments declare a transform transition without a corresponding state change. | Keyboard focus and invalid state compete. The password reveal and strength meter lack clear feedback for the state change. The 14px desktop to 16px mobile input text rule is worth preserving. |
| Mode changes | The auth form already exits in 110ms. The next view inherits a spring, the heading updates outside the presence region, and the outgoing form stays interactive while it exits. The legal dialog also inherits a spring on exit. | The handoff has mismatched timing. Rapid mode switches and focus movement can expose a form whose controls are still live during its fade. |
| OAuth and consent | Every provider uses `PointerSpotlight`, a 1px lift, 6% logo scaling and a 3% whole-button press. Checkbox and legal links share a label. The modal focuses Close and handles Escape. | A row of moving spotlights competes with the primary button. A focus pass needs clearly distinct consent links and checkbox, plus predictable focus recovery when the legal dialog closes. |
| Phone · 390×844 | The `960px` breakpoint allocates the first 136px to a crop of the still, hides the product demo and may still mount the video. Provider layout follows `auto-fit`, and the `380px` compact header rules miss this viewport. | A decorative strip pushes auth down and removes the evidence of what Pagewise does. Long provider, resend and locale labels need a measured width budget. |

Source anchors · [LoginScreen](../../src/components/LoginScreen.tsx#L74) · [login CSS](../../src/app/login/login.module.css#L102) · [auth card](../../src/app/login/login.module.css#L721) · [mobile CSS](../../src/app/login/login.module.css#L1243) · [OTP form](../../src/components/EmailLoginForm.tsx#L143) · [password form](../../src/components/EmailPasswordForm.tsx#L190) · [dust lifecycle](../../src/components/AmbientDustCanvas.tsx#L234).

## [RECOMMENDED_APPROACH]

### 1. Composition and references

The desktop desk follows one Nyquist example from source page to answer, scheduled review and concept graph. The auth side keeps a quiet, paper-colored field with a single translucent surface and a stable top edge.

| Reference | Apply to Pagewise | Boundary |
|---|---|---|
| Linear | Align labels, fields and primary actions on one left edge. Keep visible keyboard focus and compact account navigation. | Pagewise retains its paper and ink palette and its bilingual labels. |
| Stripe sign-in | Put the credential path and submit first. Treat providers and legal actions as secondary. | Provider availability, consent and account-linking follow Pagewise's current flows. |
| Apple Liquid Glass | Use the direction of the atrium light for the top-left glint, inner rim and darker lower edge. | A single auth backdrop layer and a single desktop showcase backdrop layer cover the material budget. |
| Aceternity UI and Magic UI | Apply depth to the desk on fine-pointer interaction. Trace one short line from a selected formula to the answer. | The source-to-answer line runs once and lands on a real annotation anchor. |
| Kinetics and MicroKit | Use a shared selected indicator, short exit tweens and a shallow press response. | The shared indicator gets the spring. Forms, previews and dialogs get explicit durations. |

Project references · [DESIGN.md](../../DESIGN.md) · [design resource ledger](../DESIGN_RESOURCES.md).

**Geometry.** Keep desktop columns `0.94fr / 1.06fr` at `>960px`. Set auth max width `440px` with `28px` padding and a `12px` radius. At `1440×900`, use a 60px header and a main top inset of `72px` (`clamp(40px, 8vh, 96px)`) so Login and Register start at the same vertical position. Set the heading to `clamp(26px, 2.2vw, 31px) / 1.15`, with 700 weight and `-0.03em` tracking. Body and controls use `--font-sans` at 13–14px, formulas use `--font-serif`, and `--font-code` is used for `P. 14` and `3m`. Use the existing Light paper `#FCFBF9`, lifted white `#FFFFFF`, and ink `#141416`. Dark uses `#111114`, `#1C1C20`, and `#F5F5F3`. Existing `--auth-focus`, `--auth-error` and lumen ink tokens supply interaction and learning signals.

**DOM and mobile.** Lift `header`, `main`, `aside` and `footer` into direct `.shell` children in that order. Desktop grid areas are `"gallery header" "gallery main" "gallery footer"`, with rows `auto 1fr auto`. Give the sticky `.atelierPane` `grid-area: gallery`, `align-self: start` and `height: 100dvh`. Keep the brand in the auth header at all widths and remove the duplicate gallery wordmark. At `≤960px`, switch areas to `"header" "main" "gallery" "footer"`. Render the same desk sample after the auth card. Hide the backdrop image and full caption there, keep the three scene controls and let the stage grow for translated text. At `≤560px` use 16px page gutters, a 16px main top inset, 14px card padding, and the existing 16px input type. At 390px that gives a 358px card and 328px inner width after borders. Use 44px coarse-pointer targets for nav, auth mode links, scene switches, OAuth, resend, password toggle and dialog controls. Let OTP resend text wrap in its column and verify the live Turnstile widget at the measured width. Keep forms in the document scroll so the mobile keyboard and tall register/reset states can scroll to the active input.

```css
.shell {
  grid-template-areas: "gallery header" "gallery main" "gallery footer";
  grid-template-rows: auto 1fr auto;
}
.header { grid-area: header; }
.main { grid-area: main; align-items: start; padding-block-start: clamp(40px, 8vh, 96px); }
.atelierPane { grid-area: gallery; align-self: start; }
.footer { grid-area: footer; }
.brand { display: inline-flex; }

@media (max-width: 960px) {
  .shell {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto 1fr auto auto;
    grid-template-areas: "header" "main" "gallery" "footer";
  }
  .atelierPane {
    position: relative;
    height: auto;
    border: 0;
    background: var(--paper);
    padding: 0 16px 20px;
  }
  .atelierStill, .atelierScrim, .atelierCaption { display: none; }
  .atelierOverlay { display: block; height: auto; padding: 0; }
  .main { padding-block: 16px 20px; }
}

@media (max-width: 560px) {
  .main, .header { padding-inline: 16px; }
  .brandEnglish { display: none; }
  .authCard { padding: 14px; }
  .codeField { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 46%); }
  .shell .sendCode { padding-inline: 8px; white-space: normal; }
}
```

### 2. Persistent study desk

In `LoginScreen.tsx`, preserve `SHOWCASE_SCENES` and `sceneIndex` as the single selected state. Keep one `<figure>` and one glass `.showcaseCard` mounted, with a persistent source excerpt on the left and a changing detail on the right. The source is an illustrative typeset sample of the existing `fₛ > 2fₘₐₓ` example. Retain `P. 14` as the sample's internal reference in plain mono text. Keep the existing Nyquist explanation, `LumenRing`, and labeled graph content. Drop the redundant folio counter, all-caps name, page-chip border, graph node count and duplicate marketing captions inside the card.

Reuse `/art/login-atrium.webp` for the desktop backdrop. Put the stage at the pane's visual center and leave the book visible in the lower portion of the crop. Start with `object-position: center 72%`, a single neutral scrim, and Dark `brightness(0.67) contrast(1.02) saturate(0.86)`. Remove the inline video instance, haze and grid from `/login`. Remove the route's `AmbientDustCanvas` mount and render the static auth lighting in §3. The shared canvas already handles visibility, backdrop and reduced motion for its other consumers.

```tsx
const scene = SHOWCASE_SCENES[sceneIndex];
const panelId = `${showcaseTabsId}-detail`;

<figure className={styles.atelierShowcase} aria-label={t('产品功能预演')}>
  <div className={styles.showcaseStage} ref={stageRef}
    onPointerMove={handleStageMove} onPointerLeave={resetStage} onPointerCancel={resetStage}>
    <div className={styles.showcaseCard} data-scene={scene.id}>
      {/* Lift the existing formula excerpt out of the keyed scene. */}
      <div className={styles.showcasePaperSlab}>{sourceExcerpt}</div>
      <div id={panelId} className={styles.showcaseDetail}>
        <AnimatePresence initial={false} mode="sync">
          <DeskDetail key={scene.id} reduced={reduced}>
            {sceneBody}
            <p className={styles.showcaseSceneCaption}>{t(scene.caption)}</p>
          </DeskDetail>
        </AnimatePresence>
      </div>
    </div>
  </div>
  <SpringLayoutGroup id={showcaseTabsId}>
    <div className={styles.showcaseTabs} role="group" aria-label={t('产品功能预演')}>
      {SHOWCASE_SCENES.map((item, index) => (
        <button key={item.id} type="button" className={styles.showcaseTab}
          aria-pressed={item.id === scene.id} aria-controls={panelId}
          onClick={() => setSceneIndex(index as ShowcaseSceneIndex)}>
          {item.id === scene.id && <SpringPill layoutId={`${showcaseTabsId}-pill`} className={styles.showcaseTabPill} />}
          <span className={styles.showcaseTabLabel}>{t(item.label)}</span>
        </button>
      ))}
    </div>
  </SpringLayoutGroup>
</figure>
```

Implement `DeskDetail` as an `m.div` with `useIsPresent()`. The exiting node sets `aria-hidden`, `inert` and `data-exiting` with `position:absolute; inset:0; pointer-events:none`; the incoming node establishes height in a `position:relative` detail region. Use `opacity: 0.7, x: 4` → `opacity: 1, x: 0` in 180ms with the §5 enter curve. Exit toward `x: -4, opacity: 0` in 110ms. Under reduced motion, replace the keyed detail synchronously with plain markup. Keep scene choices available via native button focus and Enter/Space. There is no timer or live announcement during reading.

| Selected scene | Finite sequence | Resting frame |
|---|---|---|
| Margin | The amber underline scales `0 → 1` in 320ms. A 1px cool-ink connector draws in 180ms from the source edge at `+160ms`. The answer rail settles in 160ms from `+250ms`. | Formula, source reference and the full answer stay legible. The underline and connection remain at full length. |
| Review | The existing `LumenRing` displays `3m`. Grow the stability fill `scaleX(0) → scaleX(1)` in 340ms on a fixed `inline-size: 88%` child, then settle the schedule line in 160ms from `+120ms`. | Show `3 days` in the localized schedule sentence and retain the existing 88% stability label. A static completion dot marks the outcome. |
| Graph | Give the two existing SVG paths `pathLength="1"` and animate `stroke-dashoffset: 1 → 0` over 340ms, with the second link delayed 100ms. | All three node labels and both links remain visible. Halos stay at their existing static radii. |

Run the first Margin sequence once with CSS under desktop `prefers-reduced-motion: no-preference`. At compact widths, render the initial sample at rest and run finite scene sequences only on selection. CSS can use a `data-interacted` attribute set on the first scene selection to enable compact-width keyframes. Let text paint at first render and animate only annotation marks. Remove the interval, pause state, progress bar, `pw-light-rail` instance and `repeat: Infinity` motions. Keep the CSS keyframes finite.

Use `min(100%, 500px)` for the desktop figure, centered at the pane's existing content inset. `.showcaseCard` is `display:grid; grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr); gap:16px; padding:16px; min-block-size:216px; border-radius:var(--radius-hero)`. Use a single `1px solid var(--line-strong)` outer edge. Give the inset excerpt an opaque `var(--paper)` surface with `var(--ink)`, `8px` radius and 12px padding. Set `.showcaseDetail { position:relative; min-width:0; }`. At 390px allow `.showcaseCard` to use one column and intrinsic height, with `12px` gap and padding. Keep the controls at three equal tracks, permit label wrapping and use visible selected and focus states. Retain at most one restrained exterior shadow on the desktop showcase window.

For parallax, measure the **untransformed figure** and write CSS variables on `.showcaseStage`. Match `(min-width: 961px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)` and require `pointerType === 'mouse'`. Clamp normalized coordinates to `[0,1]`, map `(0.5 - ny) * 16` and `(nx - 0.5) * 16` to `--tilt-x/y`, and map `nx * 100%` to `--rim-x`. Put `perspective:1040px` on the figure. Coalesce pointer writes to one `requestAnimationFrame`, with no pointer-driven React render. Use `transition:transform 160ms var(--ease-out)` while tracking and `220ms` after leave. Cancel queued writes and clear variables on leave/cancel, media changes and unmount. The compact and reduced-motion CSS forces `transform:none` and disables the moving glint.

### 3. Optical glass with stable contrast

Use local material declarations directly in `login.module.css`. Remove `pw-glass-2` from the gallery card so its global shadow does not add a second 1px edge. Make the auth `.main` background a static, neutral light field. A mostly opaque face color maintains legibility when backdrop filtering is unavailable. The highlight is inside the existing perimeter.

```css
.shell {
  --auth-face: color-mix(in srgb, var(--paper) 92%, transparent);
  --desk-face: color-mix(in srgb, var(--paper) 91%, transparent);
  --auth-ray: rgb(255 255 255 / .92);
  --rim-top: rgb(255 255 255 / .88);
  --rim-side: rgb(255 255 255 / .32);
  --rim-bottom: rgb(20 20 22 / .055);
}
:global([data-theme="dark"]) .shell {
  --auth-face: color-mix(in srgb, var(--elevated) 88%, transparent);
  --desk-face: color-mix(in srgb, var(--paper) 90%, transparent);
  --auth-ray: rgb(255 255 255 / .047);
  --rim-top: rgb(255 255 255 / .17);
  --rim-side: rgb(255 255 255 / .06);
  --rim-bottom: rgb(0 0 0 / .34);
}
:global([data-background="white"]) .shell {
  --auth-face: var(--paper);
  --desk-face: var(--paper);
  --auth-ray: transparent;
}
:global([data-background="black"]) .shell {
  --auth-face: var(--elevated);
  --desk-face: var(--paper);
  --auth-ray: transparent;
  --rim-top: rgb(255 255 255 / .16);
  --rim-side: rgb(255 255 255 / .06);
  --rim-bottom: rgb(0 0 0 / .34);
}
.main {
  background: radial-gradient(ellipse at 26% 8%, var(--auth-ray), transparent 63%), var(--surface);
}
.authCard, .showcaseCard {
  position: relative;
  border: 1px solid var(--line-strong);
  color: var(--ink);
}
.authCard {
  width: min(100%, 440px);
  padding: 28px;
  border-radius: var(--radius-card);
  background: var(--auth-face, var(--paper));
  -webkit-backdrop-filter: var(--glass-1-filter);
  backdrop-filter: var(--glass-1-filter);
}
.showcaseCard {
  background: var(--desk-face, var(--paper));
  -webkit-backdrop-filter: var(--glass-2-filter);
  backdrop-filter: var(--glass-2-filter);
}
.authCard::before, .showcaseCard::before {
  content: "";
  position: absolute;
  inset: 1px;
  border-radius: inherit;
  pointer-events: none;
  box-shadow: inset 0 1px 0 var(--rim-top), inset 1px 0 0 var(--rim-side),
    inset 0 -1px 0 var(--rim-bottom);
}
.authCard::after, .showcaseCard::after {
  content: "";
  position: absolute;
  inset: 1px 12px auto;
  height: 1px;
  pointer-events: none;
  background: radial-gradient(ellipse at var(--rim-x, 26%) 50%, var(--rim-top), transparent 52%);
}
@media (max-width: 960px) {
  .showcaseCard {
    background: var(--paper);
    --glass-2-filter: none;
  }
}
@media (max-width: 560px) {
  .authCard { padding: 14px; }
}
@media (forced-colors: active) {
  .authCard, .showcaseCard { background: Canvas; border-color: CanvasText; --glass-1-filter: none; --glass-2-filter: none; }
  .authCard::before, .authCard::after, .showcaseCard::before, .showcaseCard::after { content: none; }
}
```

Keep `.authCard` overflow visible to preserve child focus outlines. Remove `authCardSettle` and the two `authCardReveal` assignments. Override the old dark-only scene whites with `--ink` and `--ink-secondary` on labels, `--line` on separators and `--lumen-*-ink` on semantic edges. Use `currentColor` for icon strokes and `var(--font-code)` only on the formula's reference and numerical marks.

### 4. Tactile fields and OAuth

In both forms and `DevLogin`, attach `styles.authInput` to visible text, email, password and OTP inputs. Replace the old broad text-input state selectors with `.shell .authInput` rules so specificity and error precedence are explicit. Wrap `EmailLoginForm`'s label, input and help in a `.field`, using one `useId()` prefix for input/help IDs. Keep the current OTP `autoFocus`, single input, `inputMode`, `one-time-code`, pattern, readonly/disabled and submission behavior. In `EmailPasswordForm`, keep all `aria-invalid` and `aria-describedby` bindings. Use the existing native password-toggle button, center its two overlapping glyphs with `display:grid; place-items:center` and switch glyph opacity in 110ms using `aria-pressed`. Maintain the existing name, password, resend and Turnstile state ownership. Let the four strength bars respond with a 140ms color transition and keep their accessible meter.

```css
.shell .authInput {
  --field-focus: var(--auth-focus);
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--auth-input-border);
  border-radius: var(--radius-control);
  background: var(--elevated);
  color: var(--ink);
  font: 400 14px/1.5 var(--font-sans);
  box-shadow: inset 0 1px 0 var(--rim-side);
  transition: border-color 110ms var(--ease-out), box-shadow 110ms var(--ease-out);
}
@media (hover: hover) and (pointer: fine) {
  .shell .authInput:hover:not(:disabled, :focus, [aria-invalid="true"]) {
    border-color: var(--auth-input-hover);
  }
}
.shell .authInput:focus {
  border-color: var(--field-focus);
  outline: 2px solid transparent;
  outline-offset: 1px;
  box-shadow: inset 0 1px 0 var(--rim-top),
    0 0 0 3px color-mix(in srgb, var(--field-focus) 18%, transparent);
}
.shell .authInput:focus-visible { outline-color: var(--field-focus); }
.shell .authInput:autofill { border-color: var(--field-focus); }
.shell .authInput[aria-invalid="true"] {
  --field-focus: var(--auth-error);
  border-color: var(--auth-error);
}
.shell .authInput:is(:disabled, [readonly]) {
  background: var(--wash);
  color: var(--ink-secondary);
}
.shell .passwordInput .authInput { padding-inline-end: 46px; }
.passwordToggle { inset: 1px 1px 1px auto; width: 42px; height: auto; }
@media (max-width: 560px), (pointer: coarse) {
  .shell .authInput { min-height: 46px; font-size: 16px; }
  .passwordToggle { width: 44px; }
}
@media (forced-colors: active) {
  .shell .authInput:focus { outline: 2px solid Highlight; box-shadow: none; }
}
```

Preserve browser-managed autofill colors and use `caret-color:var(--auth-focus)`. Keep OTP text LTR and tabular. The focus ring belongs to the text input, while the password button retains its own `:focus-visible` outline. Reduce the agreement area to a hairline separator and one compact row. Use an explicit checkbox `<label>` for `t('我已阅读并同意')` and keep the Terms/Privacy buttons as siblings inside the same text row. Preserve the checkbox's error association and `ensureAgreed`, selecting `behavior: reduced ? 'instant' : 'smooth'` for its scroll.

For both provider branches, remove `<PointerSpotlight />` and use the same content structure. Preserve the anonymous GET link and agreement gate, and the authenticated linking POST form with `return_to`. Use `t(label)` in both branches. Replace the current provider hover, logo scaling, and active-transform rules with the states below. The icon and button lift 1px each, the label stays in place within the button, and the 80ms press moves down 1px. The existing primary sweep can run once on deliberate fine-pointer hover in 320ms. Bring its press to `scale(.99)` over 80ms to keep text steady. Give `:focus-visible` the same edge treatment as hover, with its existing outline and without displacement.

```css
.methods { grid-template-columns: repeat(auto-fit, minmax(min(100%, 112px), 1fr)); }
.methods[data-count="4"] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.shell .method {
  position: relative;
  min-height: 44px;
  white-space: normal;
  transition: background-color 140ms var(--ease-out), border-color 140ms var(--ease-out),
    transform 140ms var(--ease-out);
}
.shell .method::before {
  content: "";
  position: absolute;
  inset: 1px 10px auto;
  height: 1px;
  pointer-events: none;
  background: linear-gradient(90deg, transparent, var(--rim-top), transparent);
  opacity: 0;
  transition: opacity 140ms var(--ease-out);
}
.methodContent { min-width: 0; line-height: 1.3; }
.providerLogo { transition: transform 140ms var(--ease-out); }
.shell .method:focus-visible { border-color: var(--auth-input-hover); }
.shell .method:focus-visible::before { opacity: 1; }
@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
  .shell .method:hover:not(:disabled) {
    transform: translateY(-1px);
    border-color: var(--auth-input-hover);
  }
  .shell .method:hover:not(:disabled) .providerLogo { transform: translateY(-1px); }
  .shell .method:hover:not(:disabled)::before { opacity: 1; }
}
.shell .method:active:not(:disabled) {
  transform: translateY(1px);
  transition-duration: 80ms;
}
@media (max-width: 560px) {
  .methods, .methods[data-count="4"] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .methods[data-count="1"] { grid-template-columns: minmax(0, 1fr); }
}
```

Keep the existing theme-specific GitHub logo contrast. Place the new reduced-motion overrides last and explicitly remove transforms and transitions from provider, primary, resend, password glyphs, stage and strength segments. Keep selected border color, outlines, error text, and pending text under reduced motion.

### 5. Auth and legal transitions

Use 110ms exit tweens across auth, showcase and legal surfaces. Login/Register keeps `mode="wait"` so a single form owns the Turnstile slot and form state. Keep the heading and mode nav stable. Update the heading immediately to confirm the selected mode, and make the retiring form inert for its short visual exit.

```tsx
const AUTH_EXIT = { duration: 0.11, ease: [0.4, 0, 1, 1] as const };
const AUTH_ENTER = { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const };

function AuthView({ children, reduced }: { children: React.ReactNode; reduced: boolean }) {
  const present = useIsPresent();
  return (
    <m.div
      className={styles.authView}
      inert={!present}
      aria-hidden={!present || undefined}
      initial={reduced ? false : { opacity: 0.72, y: 4 }}
      animate={{ opacity: 1, y: 0, transition: reduced ? { duration: 0 } : AUTH_ENTER }}
      exit={reduced
        ? { opacity: 0, y: 0, transition: { duration: 0 } }
        : { opacity: 0, y: -4, transition: AUTH_EXIT }}
    >
      {children}
    </m.div>
  );
}

<AnimatePresence initial={false} mode="wait">
  <AuthView key={formViewKey} reduced={reduced}>{formBody}</AuthView>
</AnimatePresence>
```

Compose `formBody` from the existing branches and keep the keyed boundary stable while the user types. Keep mode links, notice, agreement, OAuth and linking UI outside the keyed view. On ordinary mode-link activation, focus that link with `{preventScroll:true}` before switching if focus started inside the outgoing form. Preserve modified-click URLs and `history.replaceState`. Leave reset/challenge hard navigation intact. Move the local-preview toggle's focus to the stable mode link when its current control will be removed. Keep the live CTA/error announcements where the form owns them.

For the legal overlay, replace inherited spring exit with `exit={{ opacity:0, transition:AUTH_EXIT }}` on the backdrop and `exit={{ opacity:0, y:4, scale:.99, transition:AUTH_EXIT }}` on the dialog. Enter in 180ms with `AUTH_ENTER`. Under reduced motion use duration 0 and no position/scale delta. Move the keyboard listener into a mounted `AgreementDialog` child so it stays attached through exit. Wrap Tab between the first and last enabled buttons, focus Close once per opening, and keep focus on the selected legal tab during document switches. Restore the saved trigger in the outer presence `onExitComplete` for both motion preferences. Keep backdrop click, Escape and both agreement actions on the same close path.

## [ALTERNATIVE_PIVOT]

Render a single annotated formula excerpt with one manual replay button and a text link to the product tour. This drops view transitions, the selector group and two scene layouts. The continuous desk with three selectable outcomes costs one small presence region and demonstrates what happens to a source after the initial answer. The excerpt-only version suits a narrower launch scope if the two additional states cannot be made legible at 390px in both locales.

## [HIDDEN_TRAPS]

1. **Presence also owns form lifetime.** `EmailPasswordForm` aborts its request at unmount and both verification paths own widget cleanup. Keep one interactive form and one widget slot across transitions. On rapid Login → Register → Login, verify stale controls cannot submit during the exit and that focus lands on the selected mode link. [Auth presence](../../src/components/LoginScreen.tsx#L643) · [Password request cleanup](../../src/components/EmailPasswordForm.tsx#L34) · [OTP widget cleanup](../../src/components/EmailLoginForm.tsx#L85).
2. **Appearance combines theme and backdrop.** Test Light/Dark with `data-background=paper`, then pure white/black. The latter already override surface tokens and black resolves global filter tokens to `none`. Check the light and dark rim against the actual face, the Turnstile iframe against its own measured width, and coarse vs fine pointer independently of viewport width. [Login tokens](../../src/app/login/login.module.css#L39) · [Glass tiers](../../src/app/globals.css#L425).

## Verification and acceptance

| Guard | Blueprint contract |
|---|---|
| 1 · Tokenized glass | Each standard and prefixed backdrop-filter value is exactly `var(--glass-1-filter)` or `var(--glass-2-filter)`. The local opaque face handles unsupported filtering. Any filter support block remains in `app/globals.css`. |
| 2 · Infinite whitelist | All new preview and control motion is finite. The existing `auth-spin` remains pending-only and disabled by reduced motion. |
| 3 · Reader paper | Scope the material to `.authCard` and `.showcaseCard`. The demo excerpt uses `.showcasePaperSlab`. |
| 4 · Color on edges | Semantic lumen strokes use `--lumen-cool-ink` and `--lumen-aurora-ink`. Neutral edges use `--line`/`--line-strong`. Focus and error use their existing auth tokens. |
| 5 · Focus telemetry | The changes are confined to login UI and its stylesheet. Existing focus telemetry classes remain in their owners. |
| 6 · Masthead ownership | Use the login header's `min-height` and padding. The sole `--masthead-h` assignment remains in `workspace-nav.css`. |

- **Verified for this spec** `node --test src/tests/v5-visual-guards.test.mjs` passed all six guards on the checked-out source. All six also passed when the four fenced CSS examples were appended to the login stylesheet in memory during the guard run. The atrium still was inspected directly. The diagnosis across viewports and themes is source-based. The configured preview port had no running server, and the proposed TSX/CSS has yet to be applied or rendered.
- **Implementation gate** Re-run the six guards and `cd src && npm test`. Use the existing dependency tree. Check 1440×900 Light/Dark and 390×844 Light/Dark in a browser, including zh-CN and en, one/five providers, register/reset, email challenge, linked account and local preview. At 390px the heading appears directly under the header, 16px inputs avoid zoom, the OTP row wraps as needed, and the desk sample follows auth without horizontal overflow.
- **Interaction gate** Use keyboard and touch on OAuth with consent unchecked/checked. Verify both linking methods and return URLs, legal close via Escape/backdrop/button and trigger focus return, password reveal, server and field errors, resend/pending states, and Turnstile sizing. Check `prefers-reduced-motion`, forced colors, and full destination copy at 200% zoom.
- **Timing and visual gate** Record mode switches to verify a 110ms outgoing tween and a 180ms incoming tween without a blank dwell. After the preview settles, there is no ambient frame loop. Inspect the rim and focus/error contrast in both themes with the video request absent and all interactive geometry stationary outside intentional feedback.
