# Pagewise landing page craft blueprint

## Decision

Open on one sampling theorem and follow it through an explanation, a saved source and a review. Let visitors see a change in the actual specimen before asking them to register. Use the page edge as the common alignment line for site chrome, reader window, workflow and colophon.

**Handoff.** Apply the recipes in order in `src/components/LandingPage.tsx` and `src/components/landing-page.module.css`. This document is the deliverable. The checkout's `src/` was left untouched. Line numbers below refer to the audited source. Keep the existing bilingual `copy`, routes, sample data export and Motion provider. Append the CSS blocks in document order after the existing media queries, then remove declarations/selectors the recipes explicitly replace. Imports and state removals are listed at their point of use.

### References and what to transfer

| Reference | Transfer to Pagewise | Leave out |
| --- | --- | --- |
| Linear | One shared grid, quiet resting separators, immediate keyboard state, useful product surfaces | Black-on-black marketing chrome and dense desktop-only cues |
| Readwise Reader | A legible source beside its annotation and a short next-review action | Explanatory badges around every affordance |
| Heptabase | An indexed graph with visible links and a source the user can inspect | Canvas drag and zoom for a three-node specimen |
| Scrolltide × Supahero | One bounded scroll handoff and a hero that earns its space with a real specimen | Pinned viewport scenes, large parallax amplitudes and autoplay staging |
| Godly × Awwwards | A deliberate change of scale at the close and optical rather than ornamental alignment | Letter-by-letter entrances and oversized watermark clipping |
| Navbar Gallery × Footer Design × CTA Gallery | Compact scrolled masthead, navigable colophon and a single conversion hierarchy | Floating pill bar, boilerplate sitemap and a second conversion billboard |
| Motion Primitives | A shared selection underline, finite state transitions and pointer feedback tied to intent | Chasing cursors, repeated bounces and stagger on every card |

Reference notes and URLs are in [DESIGN_RESOURCES.md](../DESIGN_RESOURCES.md), [scroll research](sites-01-scroll-tokens.md), [editorial galleries](sites-02-editorial-gallery.md), [navigation and CTA research](sites-04-nav-footer-cta.md), [hero research](sites-05-hero-components.md), [micro-interaction research](sites-06-primitives-microcss.md) and [product benchmarks](sites-10-flagship-benchmarks.md). The project vocabulary and token choices come from [DESIGN.md](../../DESIGN.md).

### Optical contract

- At 1440, the main rail runs from x=140 to x=1300. A 1160px grid with 16px gaps has 82px tracks. Hero window starts at column 7 (x=728), the preview margin at column 8 (x=826), and the finish uses the same hero seam. Feature rows remain 7/5, 5/7 and 6/6. At 390, use x=20 and x=370 across chrome, content and footer. Give artwork and full-width section washes permission to bleed.
- Desktop stage starts below a 64px masthead and settles into a 680px minimum. Mobile uses intrinsic height and a 60px masthead. Target the specimen at y≤380 in the default 390px locale and its live-demo link within the initial 844px. English can reflow with a two- or three-line heading. At 200% zoom, keep all text and navigation reachable by normal scrolling.
- Use `--paper`/`--surface`/`--desk`/`--elevated` from the theme. Default paper `#FCFBF9`, desk `#EFEDE8`, ink `#141416`, accent `#1C54B2`. Dark paper `#131316`, desk `#0A0A0C`, ink `#F5F5F3`, accent `#5C92F5`. Demo sheets inherit the active palette, so the dark spread has separate desk, sheet and toolbar levels without a white rectangle occupying half the viewport. A theme specimen intentionally shows its selected local palette.
- Use existing sans/serif/mono tokens. 66/1.04 H1 at 1440, 42/1.08 H1 at 390, 42/1.12 section H2 at 1440 and 28–32 at 390. Sans for labels, serif for extracts, mono for formulas, filenames' page indexes and times. Keep 400/500/600/700. Use 1px structural rules, 4px indices, 6–8px controls, 10–12px self-contained surfaces and 14px windows. Main windows can cast a shadow. Inset separators name the exact boundary they separate.

## Audit by surface

Baseline reviewed in Chromium at 1440×900 light and dark and 390×844. Dimensions are baseline measurements in the Chinese locale. English and keyboard edge cases are identified separately below.

| Surface and source | 1440 light | 1440 dark | 390 and interaction details |
| --- | --- | --- | --- |
| Navbar and progress (`TSX 109–125, 361–395`, `CSS 54–277`) | Brand at the left rail, all utility and chapter actions crowded at the right. Scroll changes material at 24px but leaves the same silhouette. The 1.5px near-black progress line reads like a viewport border. | Solid bright progress overwhelms the low-contrast hairline; no current chapter or reading-position cue among links. Rotating brand mark has no relationship to navigation. | 14px masthead vs 20px body inset and section links disappear at ≤780. Locale target already switches to one active action; restore chapter access without squeezing login or register. |
| Hero media and typography (`TSX 399–461`, `CSS 289–548`) | Three washes, two veils, square-grid wallpaper and photo stack behind the copy. An ornamental `01` mislabels the first section before a second `01`. The specimen's 528px cap leaves a 244px gap from measured H1 right edge to the window. Hero ends at y=792 and the rest of the first 900px shows blank section padding. | Warm/cool/green wash remains perceptible as separate colored zones. Dark rule sets opacity on the video even before readiness; once ready, it and the poster coexist. The white mini sheet peaks brighter than the CTA. | Heading starts at y=159; proof rail and large space push the stage to y=500. Stage height 487px places its annotation and demo jump past the fold. Staggered entrances delay the material a visitor came to inspect. Proof copy stacks formats, a feature and API jargon in the same voice. |
| Hero live window (`TSX 464–687`, `CSS 549–974`) | Fixed 214px pane forces spare vertical space under short copy. Walled-off page badge, mode well, source chip and floating CTA all ask for attention. Rotating visual bounds are sampled on each pointer event and whole-stage parallax competes with them. Sample stems use a different curve from their quadratic path. | Cold white mini sheet, glow across text, and always-on moving dot/ring attract more attention than the annotation. `3m` beside `in 3d` and the overlapping badge conflate duration, next appointment and navigation. | 30px tabs with no arrow-key tab interaction; broad surface button hides pane text under a single accessible name. Graph copy promises node clicks but that surface jumps wholesale. Tab changes vary stacked pane heights; hovering anywhere moves the work, including over controls. |
| Preview header, sheet, and source (`TSX 690–847`, `CSS 977–1360`) | All-caps eyebrow, 112px section top padding, a second toolbar under the window bar and extensive padding stack before the first action. The window split is disconnected from the core grid. Decorative clipped-looking toolbar overlaps the wave crop; save inserts a new toast above the folio. Chart is strongly selected before any action. | Hardcoded white sheet, gray board and blue halos dominate the section. Duplicated page indexes and nested badges make the dark rail look like a separate app. | Desktop instructions still say “left” after the response moves below. Toolbar measures 171×36 overall, with smaller button targets. Visitor can tap a crop at the top and miss any result below. Long English badge and filename use competing no-wrap lanes. |
| Preview response and recall (`TSX 848–1034`, `CSS 1362–1740`) | Three filled prompt rows, a duplicate question bubble, answer chip, nested flashcard and composer fight for hierarchy. The input has no visible focus. A custom query silently maps into a fixture even when unrelated. | Borders and wash differences separate every piece equally. The supposed source chip is static. A second recall rail joins repeated status wording. | Entire result sits below the long sheet. Composer follows the flashcard instead of the question. Fixed track columns and English labels can squeeze, the flip controls are small, and alternate-face sizing changes when ratings mount. |
| Workflow (`TSX 1036–1151`, `CSS 1746–1978`) | Large step numbers, a second section number, micro kickers and three inset placeholder-like SVG boxes repeat the same hierarchy. First and last panes have 32px more internal width than the center because edge padding is removed. Partially settled stagger can blank the entire row on arrival. | Inset boxes recede into similar surface shades and the mock drawing becomes an isolated tile. | The 1061px sequence is mostly stacked diagrams/title/copy; pair each step and drawing on one row where 390px allows it. Keep task order and existing diagrams, with a destination for every step. |
| Bento frame and crop (`TSX 1153–1221`, `CSS 1984–2203`) | Identical article/well/copy wrappers flatten the 7/5 composition. Feature number repeats capability title; only the first card has a random icon pedestal. Formula graphic looks selected but is static. | White frequency sample burns through a third dark surround. Halo and saturated fill replace meaningful selection. | 18px + 14px padding reduces the inner 350px rail before the second split stacks. Equation can split at arbitrary characters. Give chart and theorem independent pressed states and a real result below the selected example. |
| Graph and notes (`TSX 1223–1333`, `CSS 2206–2389`) | SVG viewBox letterboxing and HTML percentage positions use different coordinates, so connectors do not terminate at true node centers. Text explains generic edges rather than taking the user to a source. Arrow icon on the note is a false affordance. | `--line-strong` at `.45` makes inactive edges hard to see. Source anchor chip and ornamental tether do not reveal a document. | Node labels truncate, nodes shift relative to unchanged SVG, and focusing a node changes selection and announces it during Tab traversal. Make node labels wrap and expose an inline source proof with a real control. |
| Review, routing, surfaces (`TSX 1335–1511`, `CSS 2392–2771`) | Retention chart is inert and horizontally letterboxed by its 86px cap. Three-part arrow rail adds a second chart read. Model click changes marketing adjectives only; theme lab repeats static badge forms and uses hex as marketing copy. | Selected surface preview should use four genuine surface roles. Dark tile currently defaults to a second visibly light miniature regardless of OS intent. Accent route text is always lit. | Timeline expands to three full rows. ARIA tabs and radio buttons lack an arrow-key model. English swatch wraps have inconsistent rows. A native choice group, a bounded result surface and a persistent preview deliver one honest local action each. |
| Closing and footer (`TSX 1514–1602`, `CSS 2777–2908`) | Particle canvas, large empty right side and repeated heading/index produce a generic CTA slab. Footer repeats the product pitch and has eight links that land at only two headings. Faint watermark clips off the page. | Card boundary, footer boundary and near-invisible watermark make three competing endings. | Footer alone measures 780px in Chinese, with 26px link height and three successive vertical menus. Use two compact navigational columns, a typographic brand anchor and a small terminal row. Real subanchors take visitors back to the promised example. |

## 1. One scroll controller, one fixed masthead baseline

Remove `ScrollProgressHairline`, `scrolled`, `allowMotion`, `heroVideoReady`, `heroRef`, the old two effects and `scrollToPreview`. Remove `useScroll`, `useSpring`, `EASE_GALLERY`, `SPRING_GENTLE`, `gallerySpring`, `sectionLiftProps`, and `fastSwapTransition` after applying sections 2–4. Keep `reduced`, `SPRING_SNAPPY` and `resolveMotionTransition` for the existing interaction. Add the following above `LandingPageContent` and call it once inside the component after creating `landingRef`.

```tsx
const LANDING_CHAPTERS = ['preview', 'workflow', 'features'] as const;
type LandingChapter = (typeof LANDING_CHAPTERS)[number];

function useLandingScroll(rootRef: React.RefObject<HTMLDivElement | null>) {
  const [chapter, setChapter] = useState<LandingChapter | null>(null);

  useEffect(() => {
    const root = rootRef.current!;
    const header = root.querySelector('header')!;
    const main = root.querySelector('main')!;
    const hero = main.firstElementChild as HTMLElement;
    const sections = LANDING_CHAPTERS.map(id => document.getElementById(id)!);
    const scrolling = document.scrollingElement!;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let needsMeasure = true;
    let chapterTops: number[] = [];
    let travel = 1;
    let handoffStart = 0;
    let handoffRange = 1;
    let dense = false;
    let active: LandingChapter | null = null;
    let readingOffset = 0;

    function paint() {
      frame = 0;
      const y = window.scrollY;
      if (needsMeasure) {
        const headerHeight = header.getBoundingClientRect().height;
        readingOffset = headerHeight + 25;
        travel = Math.max(1, scrolling.scrollHeight - window.innerHeight);
        chapterTops = sections.map(section => section.getBoundingClientRect().top + y);
        const heroBottom = hero.getBoundingClientRect().bottom + y;
        handoffStart = Math.max(0, heroBottom - window.innerHeight * 0.72);
        handoffRange = Math.max(1, window.innerHeight * 0.55);
        needsMeasure = false;
      }
      const nextDense = dense ? y > 24 : y >= 48;
      if (nextDense !== dense) {
        dense = nextDense;
        header.dataset.scrolled = String(dense);
      }
      const index = chapterTops.findLastIndex(top => top <= y + readingOffset);
      const next = index < 0 ? null : LANDING_CHAPTERS[index];
      if (next !== active) {
        active = next;
        setChapter(next);
      }
      if (!motion.matches) {
        root.style.setProperty('--landing-progress', String(Math.min(1, Math.max(0, y / travel))));
        const p = Math.min(1, Math.max(0, (y - handoffStart) / handoffRange));
        hero.style.setProperty('--landing-handoff', p.toFixed(3));
      }
    }

    function queue() {
      if (!frame) frame = window.requestAnimationFrame(paint);
    }

    function measure() {
      needsMeasure = true;
      queue();
    }

    const layout = new ResizeObserver(measure);
    [header, main, hero, ...sections, root.querySelector('footer')!].forEach(node => layout.observe(node));
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', measure);
    window.addEventListener('pageshow', measure);
    motion.addEventListener('change', measure);
    paint();
    return () => {
      layout.disconnect();
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', measure);
      window.removeEventListener('pageshow', measure);
      motion.removeEventListener('change', measure);
      window.cancelAnimationFrame(frame);
    };
  }, [rootRef]);

  return chapter;
}
```

Inside `LandingPageContent`, add the following and replace the existing `<header>` in `<div ref={landingRef} id="landing-top" className={styles.shell}>`. The scroll controller alone writes the runtime `data-scrolled` value. `tabIndex={-1}` belongs on section targets and new deep-link targets, so fragment navigation can establish a keyboard starting point. Keep both locale buttons in the rendered `LanguageSwitcher` for the existing contract.

```tsx
const landingRef = useRef<HTMLDivElement>(null);
const mobileNavRef = useRef<HTMLDetailsElement>(null);
const mobileSummaryRef = useRef<HTMLElement>(null);
const chapter = useLandingScroll(landingRef);
const chapterLabels: Record<LandingChapter, string> = {
  preview: copy('工作区', 'Workspace'),
  workflow: copy('使用流程', 'Workflow'),
  features: copy('产品能力', 'Features'),
};
const chapterLinks = LANDING_CHAPTERS.map(id => (
  <a
    key={id}
    className={styles.navLink}
    href={`#${id}`}
    aria-current={chapter === id ? 'location' : undefined}
    onClick={() => { if (mobileNavRef.current?.open) mobileNavRef.current.open = false; }}
  >
    {chapterLabels[id]}
  </a>
));
```

```tsx
<header className={styles.header} data-scrolled="false">
  <div className={styles.headerInner}>
    <Link className={styles.brand} href="/" prefetch={false} aria-label={t('页边首页')}>
      <span className={styles.brandMark} aria-hidden="true"><PagewiseLogo size={16} /></span>
      <span className={styles.brandWordmark}>
        {t('页边')}
        {locale === 'zh-CN' && <span className={styles.brandEnglish}>Pagewise</span>}
      </span>
    </Link>
    <nav className={styles.chapterNav} aria-label={t('页边导航')}>{chapterLinks}</nav>
    <div className={styles.nav}>
      <details
        ref={mobileNavRef}
        className={styles.mobileChapters}
        onKeyDown={event => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return;
          event.preventDefault();
          event.currentTarget.open = false;
          mobileSummaryRef.current?.focus();
        }}
      >
        <summary ref={mobileSummaryRef}>{copy('目录', 'Menu')}</summary>
        <nav aria-label={t('页边导航')}>{chapterLinks}</nav>
      </details>
      <LanguageSwitcher compact />
      <a className={styles.navLink} href="/login">{t('登录')}</a>
      <a className={styles.navCta} href="/login?mode=register">{copy('注册', 'Sign up')}</a>
    </div>
    <span className={styles.scrollProgress} aria-hidden="true" />
  </div>
</header>
```

```css
.shell {
  --landing-header-h: 64px;
  --landing-edge: max(var(--gutters), calc((100% - var(--content)) / 2));
  --landing-section-gap: clamp(72px, 7vw, 104px);
  --landing-progress: 0;
  --landing-column-gap: 16px;
}
.shell main [id] { scroll-margin-block-start: calc(var(--landing-header-h) + 16px); }
.shell :is(a, button, summary, input):focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 3px;
}
.header {
  border-bottom: 1px solid transparent;
  background: color-mix(in srgb, var(--paper) 94%, transparent);
}
.header[data-scrolled="true"] {
  background: color-mix(in srgb, var(--glass-1-bg) 75%, var(--paper));
  border-bottom-color: var(--line);
}
.headerInner {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  width: min(var(--content), calc(100% - 2 * var(--gutters)));
  height: calc(var(--landing-header-h) - 1px);
  padding: 0;
}
.chapterNav, .nav { display: flex; align-items: center; gap: 4px; }
.nav { justify-self: end; }
.header .navLink { position: relative; min-height: 36px; }
.header .navCta { min-height: 36px; }
.header .navLink[aria-current="location"] { color: var(--ink); }
.header .navLink[aria-current="location"]::after {
  position: absolute;
  inset-inline: 10px;
  inset-block-end: 3px;
  height: 1px;
  background: var(--accent-ink);
  content: '';
}
.brand:hover .brandMark { transform: none; }
.header .brandMark { background: transparent; }
.header :global(.language-switcher) { background: transparent; border: 0; }
.header :global(.language-switcher button[aria-pressed="true"]) { box-shadow: none; }
.scrollProgress {
  inset: auto 0 -1px;
  height: 1px;
  opacity: 0;
  background: color-mix(in srgb, var(--ink-secondary) 52%, var(--line));
  transform: scaleX(var(--landing-progress));
  transform-origin: left center;
  will-change: auto;
}
.header[data-scrolled="true"] .scrollProgress { opacity: 1; }
.mobileChapters { display: none; }
@media (max-width: 780px) {
  .shell { --landing-header-h: 60px; --gutters: 20px; }
  .headerInner { grid-template-columns: minmax(0, 1fr) auto; gap: 4px; }
  .chapterNav { display: none; }
  .mobileChapters { display: block; }
  .mobileChapters summary {
    display: grid;
    place-items: center;
    min-height: 44px;
    min-width: 44px;
    padding-inline: 5px;
    list-style: none;
    border-radius: 6px;
    color: var(--ink-secondary);
    font-size: 12px;
    cursor: pointer;
  }
  .mobileChapters summary::-webkit-details-marker { display: none; }
  .mobileChapters[open] summary { background: var(--wash); color: var(--ink); }
  .mobileChapters nav {
    position: absolute;
    inset: calc(var(--landing-header-h) + 4px) 0 auto;
    display: grid;
    padding: 6px;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    background: var(--elevated);
    box-shadow: var(--shadow-2);
  }
  .mobileChapters nav a { justify-content: start; }
  .header :is(.navLink, .navCta), .header :global(.language-switcher button) {
    min-height: 44px;
    min-width: 44px;
  }
}
@media (min-width: 651px) and (max-width: 780px) {
  .headerInner { gap: 8px; }
}
@media (prefers-reduced-motion: reduce) {
  .header, .scrollProgress, .mobileChapters summary { transition: none; }
  .scrollProgress { display: none; }
}
```

Use the existing `var(--glass-1-filter)` declarations in `.header[data-scrolled="true"]`. The two visual states are a flush header and a docked glass edge. The border and rail stay on the same baseline during the morph. Scroll progress follows the document directly and chapter activation uses each section's scroll offset. At the top, screenshot a fresh navigation and a restored scroll position. Click `#features` and confirm its heading is clear of the masthead.

## 2. Hero source, pointer and scroll handoff

Use the optimized poster as a side-lit desk detail. Remove the video, haze children, veil, numbered eyebrow and proof rail TSX. Keep the `heroLumenHaze` and `heroOpticalGrid` hooks as the neutral edge veil and two optical guides. Replace the hero section opening up to `.heroInner` with the following. Keep `.heroInner`, `.heroCopy`, its current H1, lead and action row. Change the secondary hero action `href` to `#preview` and text to `copy('试玩工作区', 'Try the workspace')`. In the lead use the shorter bilingual copy below. Keep the existing login link in the masthead and footer.

```tsx
<section className={styles.heroStage} aria-labelledby="landing-title">
  <div className={styles.heroMedia} aria-hidden="true">
    {/* eslint-disable-next-line @next/next/no-img-element -- Existing art-directed poster */}
    <img className={styles.heroStill} src="/art/hero-gallery.webp" width={1920} height={1080} alt="" />
    <div className={styles.heroLumenHaze} />
  </div>
  <div className={styles.heroOpticalGrid} aria-hidden="true" />
```

```tsx
{copy(
  '在 PDF 和 PPTX 的公式、图表旁直接提问。页边会连起相关概念，并在你快忘记时安排复习。',
  'Ask beside the equations and figures in your PDFs and slides. Pagewise links related concepts and schedules your next review.',
)}
```

Replace `handleTheaterMove` and `handleTheaterLeave` and remove `theaterRef`. In `.heroLiveStage` remove the ref and use `onPointerMove={moveTheater}` and `onPointerLeave={resetTheater}`. Add `onPointerCancel={resetTheater}`. The handler reads the unrotated stage and transforms only its presentation child. Place the utility outside `LandingPageContent` for use by the CTA too.

```tsx
function pointerPosition<T extends HTMLElement>(event: React.PointerEvent<T>) {
  if (event.pointerType !== 'mouse'
    || !window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) {
    return null;
  }
  const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
  const clamp = (x: number) => Math.max(0, Math.min(1, x));
  return [clamp((event.clientX - left) / width), clamp((event.clientY - top) / height)] as const;
}

function resetTheater(event: React.PointerEvent<HTMLDivElement>) {
  event.currentTarget.removeAttribute('data-tilting');
}

function moveTheater(event: React.PointerEvent<HTMLDivElement>) {
  const position = pointerPosition(event);
  if (!position || (event.target as Element).closest('a, button')) {
    resetTheater(event);
    return;
  }
  const [x, y] = position;
  const node = event.currentTarget;
  node.style.setProperty('--tilt-x', `${(0.5 - y) * 16}deg`);
  node.style.setProperty('--tilt-y', `${(x - 0.5) * 16}deg`);
  node.style.setProperty('--sheen-x', `${x * 100}%`);
  node.style.setProperty('--sheen-y', `${y * 100}%`);
  node.dataset.tilting = 'true';
}
```

**Hero controls.** Keep the hero `SpringLayoutGroup` and replace `SpringPill` in its tablist only with `SpringUnderline` (add its import). Add the props below to the existing tab button map, replacing its `onClick`.

```tsx
id={`${heroTabGroupId}-${mode.id}-tab`}
aria-controls={`${heroTabGroupId}-${mode.id}-panel`}
tabIndex={selected ? 0 : -1}
onClick={() => setHeroMode(mode.id)}
onKeyDown={event => {
  const index = heroModes.indexOf(mode);
  const count = heroModes.length;
  const destinations: Record<string, number | undefined> = {
    ArrowLeft: (index - 1 + count) % count,
    ArrowRight: (index + 1) % count,
    Home: 0,
    End: count - 1,
  };
  const nextIndex = destinations[event.key];
  if (nextIndex === undefined) return;
  event.preventDefault();
  const next = heroModes[nextIndex].id;
  setHeroMode(next);
  document.getElementById(`${heroTabGroupId}-${next}-tab`)?.focus();
}}
```

Replace the complete hero-only `.heroTheaterSurface` button block, including its `AnimatePresence`, with the wrapper below. Keep the preview's separate `AnimatePresence initial={false} mode="wait"` (section 3). Move the two child elements from each existing `m.div` into a conditional fragment in the new shared `m.div`, keyed by the three `id` values as indicated. Three stable `hidden` wrappers give each tab an `aria-controls` destination and keep inactive content out of the focus order.

```tsx
<div className={styles.heroTheaterSurface}>
  {heroModes.map(({ id }) => (
    <div
      key={id}
      role="tabpanel"
      id={`${heroTabGroupId}-${id}-panel`}
      aria-labelledby={`${heroTabGroupId}-${id}-tab`}
      hidden={id !== heroMode}
      tabIndex={0}
    >
      {id === heroMode && (
        <m.div
          className={styles.heroTheaterBody}
          initial={reduced ? false : { opacity: 0.65 }}
          animate={{ opacity: 1 }}
          transition={{ duration: reduced ? 0 : 0.14 }}
        >
          {/* Paste each current pair of pane children in its matching fragment:
              {id === 'margin' && <>…</>}
              {id === 'recall' && <>…</>}
              {id === 'graph' && <>…</>} */}
        </m.div>
      )}
    </div>
  ))}
</div>
```

Keep the existing file bar, and render `activeHeroMeta.pageTag` as plain metadata with `P.01`, `3m`, `P.01–04` respectively. Replace the bouncing `.heroReviewBadge` with this in-flow link **inside** `.heroTheaterWindow`, after `.heroTheaterSurface`. Delete the former `m.button`, motion props, overlaid shadow and `pw-glass-2` class. The 36px ring retains its duration and the nearby text identifies a separate future appointment. Add `quiet` and scope the static rail declarations below to the landing demo.

```tsx
<a className={styles.heroReviewBadge} href="#preview">
  <span aria-hidden="true"><LumenRing quiet size={36} state="due_retain" progress={0.74} label="3m" /></span>
  <span className={styles.heroReviewMeta}>
    <strong>{copy('体验工作区', 'Try the workspace')}</strong>
    <span>{copy('示例 · 3 天后自动复测', 'Sample · Auto-retest in 3 days')}</span>
  </span>
  <ArrowRight className={styles.heroJumpArrow} size={15} aria-hidden="true" />
</a>
```

Change the graph pane explanation to `copy('第 1 页的采样定理连到第 4 页的抗混叠设计。', 'Page 1’s sampling theorem links to the anti-aliasing design on page 4.')`. Change its chip to `P.01 ↔ P.04`. Keep the margin source chip and the SVG axes. At file scope add the shared function `heroSampleY` and path below. Replace the quadratic `d` with `d={heroWavePath}` and map ordinary `<circle>` elements using the same `heroSampleY(x)`, `r="2.2"` and `className={styles.heroSample}`. Set the axis `className={styles.heroSvgHairline}`, signal `stroke="currentColor"` and sample stems `className={styles.heroSampleStem}`. Delete all timed dot/ring loops and the formula's load-time sweep. The source rectangle and active trace carry the motion story.

```tsx
const heroSampleY = (x: number) => 25 - 14 * Math.sin((x - 8) * Math.PI / 44);
const heroWavePath = Array.from({ length: 159 }, (_, i) => {
  const x = i + 8;
  return `${i === 0 ? 'M' : 'L'}${x} ${heroSampleY(x).toFixed(2)}`;
}).join(' ');
```

```css
.heroStage {
  --landing-handoff: 0;
  min-height: 680px;
  background: var(--paper);
}
.heroMedia {
  inset: var(--landing-header-h) 0 0 38%;
  transform: none;
  will-change: auto;
  transition: none;
}
.heroStage .heroStill {
  opacity: 0.26;
  object-position: 61% 64%;
  filter: saturate(0.25);
}
:global([data-theme="dark"]) .heroStage .heroStill {
  opacity: 0.18;
  filter: brightness(0.62) saturate(0.2);
}
:global([data-background="white"]) .heroMedia,
:global([data-background="black"]) .heroMedia { display: none; }
.heroLumenHaze {
  background: linear-gradient(90deg, var(--paper), transparent 72%),
    linear-gradient(0deg, var(--paper), transparent 27%);
}
/* Replace the existing keyframes and their three infinite declarations. */
@keyframes landing-haze-drift { from { opacity: 0.96; } to { opacity: 1; } }
.heroLumenHaze { animation: landing-haze-drift 440ms var(--ease) both; }
.heroOpticalGrid {
  inset: var(--landing-header-h) var(--landing-edge) 0;
  background: none;
  mask-image: none;
  -webkit-mask-image: none;
}
.heroOpticalGrid::before, .heroOpticalGrid::after {
  position: absolute;
  inset-block: 0;
  width: 1px;
  background: var(--line);
  content: '';
}
.heroOpticalGrid::before { inset-inline-start: 0; opacity: 0.55; }
.heroOpticalGrid::after {
  inset-inline-start: calc(50% + 8px);
  transform: scaleY(calc(0.32 + 0.68 * var(--landing-handoff)));
  transform-origin: bottom;
}
.heroInner {
  grid-template-columns: repeat(12, minmax(0, 1fr));
  width: min(var(--content), calc(100% - 2 * var(--gutters)));
  gap: var(--landing-column-gap);
  padding: 108px 0 64px;
}
.heroCopy {
  grid-column: span 6;
  max-width: 100%;
  gap: 16px;
  transform: none;
  transition: none;
}
.heroCopy h1 { font-size: clamp(42px, 5.2vw, 66px); line-height: 1.08; }
.heroCopy h1 span, .heroCopy .lead, .heroCopy .actions { animation: none; }
.heroCopy .lead { max-width: 44ch; }
.heroCopy .actions { margin-top: 3px; }
.heroLiveStage {
  grid-column: span 6;
  max-width: none;
  transform: translateY(calc(12px * var(--landing-handoff)));
  animation: none;
}
.heroTheaterWindow {
  transform: none;
  transition: transform 200ms var(--ease);
}
.heroLiveStage:hover .heroTheaterWindow { border-color: var(--line-strong); }
.heroTheaterSheen {
  z-index: 1;
  opacity: 0;
  background: radial-gradient(200px circle at var(--sheen-x, 50%) var(--sheen-y, 50%),
    color-mix(in srgb, var(--edge-highlight) 80%, transparent), transparent 72%);
  mix-blend-mode: normal;
}
@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
  .heroLiveStage[data-tilting="true"] .heroTheaterWindow {
    transform: rotateX(var(--tilt-x)) rotateY(var(--tilt-y));
  }
  .heroLiveStage[data-tilting="true"] .heroTheaterSheen { opacity: 0.48; }
}
.heroTheaterBar { padding-inline: 14px; }
.heroTheaterIndex, .heroMiniSourceChip {
  padding: 0;
  border: 0;
  background: transparent;
}
.heroMiniSourceChip { color: var(--accent-ink); }
.heroModeBar { padding-block: 0; gap: 0; }
.heroModeTab { min-height: 40px; }
.heroModePill {
  inset: auto 10px 0;
  height: 1px;
  border: 0;
  border-radius: 0;
  background: var(--accent-ink);
}
.heroModeLabel { white-space: normal; }
.heroTheaterSurface { cursor: auto; }
.heroTheaterSurface > [hidden] { display: none; }
.heroTheaterSurface > :focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -3px; }
.heroTheaterBody { min-height: 176px; }
.heroMiniPaper {
  margin: 0;
  padding: 14px;
  background: var(--surface);
  color: var(--ink);
  border: 0;
  border-radius: 0;
}
.heroMiniPaperMeta { color: var(--muted); border-color: var(--line); }
.heroHighlightSweep { background: var(--wash); animation: none; }
.heroMiniWave { max-height: 68px; }
.heroSample { fill: var(--accent-ink); }
.heroSampleStem { stroke: var(--accent-ink); stroke-width: 1; opacity: 0.55; }
.heroMiniMargin { padding: 14px; }
.heroMiniRail, .heroMiniRailAurora { animation: none; }
.heroReviewBadge {
  position: relative;
  inset: auto;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 10px;
  width: 100%;
  margin: 0;
  padding: 7px 14px;
  border: 0;
  border-top: 1px solid var(--line);
  border-radius: 0;
  box-shadow: none;
  background: var(--paper);
}
.heroReviewBadge:hover { background: var(--wash); }
.heroReviewBadge:focus-visible { outline-offset: -4px; }
.heroJumpArrow { color: var(--ink-secondary); }
@media (max-width: 980px) {
  .heroStage { min-height: auto; }
  .heroInner { grid-template-columns: minmax(0, 1fr); gap: 24px; padding: 88px 0 36px; }
  .heroCopy, .heroLiveStage { grid-column: auto; }
  .heroLiveStage { justify-self: start; max-width: 620px; transform: none; }
  .heroMedia { display: none; }
  .heroOpticalGrid::after { display: none; }
}
@media (max-width: 560px) {
  .heroCopy { gap: 12px; }
  .heroCopy h1 { font-size: clamp(36px, 10.77vw, 46px); }
  .heroCopy .lead { font-size: 15px; line-height: 1.55; }
  .heroTheaterBody { grid-template-columns: minmax(0, 1fr); min-height: 234px; }
  .heroModeTab { min-height: 44px; }
  .heroMiniWave { max-height: 53px; margin-top: 0; }
  .heroMiniMargin { border-left: 0; border-top: 1px solid var(--line); }
}
@media (prefers-reduced-motion: reduce) {
  .heroLumenHaze, .heroLiveStage { animation: none; }
  .heroLiveStage, .heroOpticalGrid::after, .heroTheaterWindow { transform: none; }
  .heroTheaterSheen { display: none; }
}
```

**Remove superseded hero CSS.** Delete original `heroEditorialSettle` rules/keyframes, `heroHighlightSweep` keyframe, three haze children, background video, veil, proof rail, eyebrow, and old `landing-haze-drift` body. Preserve the named `heroLumenHaze`, `heroOpticalGrid`, `heroModePill`, `heroHighlightSweep`, and `@keyframes landing-haze-drift` used by the new composition. In the remaining hero code stop using `allowMotion` and leave the initial `margin` pane visible from SSR. This staging uses one 12px scroll translation and a seam extended in proportion to the visible handoff. Focus or pointer entry into a control leaves the window flat. No pinning or wheel interception.

## 3. Preview spread with a visible source-to-answer path

Replace the animated `.showcaseInner` wrapper with a plain `div`. Add `tabIndex={-1}` to the `#preview` section, remove its `.sectionIndex`, and shorten the section instructions to `copy('选一处讲义内容，看答案怎样回到原文。', 'Select the figure or theorem and trace the answer back to the page.')`. In `.previewPage` add `id="sample-source" tabIndex={-1}`. Move `.marginHeader` out of `.previewMargin` and remove it. The existing `.previewBar` already identifies the document; keep the exact `demoIsolationBadge` string and `data-demo-isolated="true"` from the tests, with the badge rendered as plain metadata. Replace `.sheetIntro` copy with `copy('选择波形图或定理。', 'Select the figure or theorem.')`.

Add `chartRef`, `theoremRef` and `demoInputId` inside `LandingPageContent`. Put the two refs on `.demoHotspot` and `.theoremButton`. Set `id="sample-answer" tabIndex={-1}` on `.marginBody`. Immediately above `.sheetFooter`, append the following cue. On desktop hide the cue with CSS. Keep the existing toolbar actions and use the existing `demoNoteSaved` state on both the button and the status. Move the status directly below the toolbar **outside** `.cropSelection` and always render its slot so the page number stays in place. Replace the `aria-label` on the figure button with `copy('聚焦波形采样图', 'Select sampling figure')`, since the region can stay selected for either `spectrum` or `filter`.

```tsx
const chartRef = useRef<HTMLButtonElement>(null);
const theoremRef = useRef<HTMLButtonElement>(null);
const demoInputId = useId();

function focusSelectedSource() {
  const source = activeRegion === 'chart' ? chartRef.current! : theoremRef.current!;
  source.focus({ preventScroll: true });
  source.scrollIntoView({ block: 'nearest' });
}
```

```tsx
<p className={styles.demoNoteToast} role="status">
  {demoNoteSaved && (
    <><CheckCircle2 size={13} aria-hidden="true" />{copy('已锚定第 1 页来源', 'Anchored to page 1')}</>
  )}
</p>
<a className={styles.mobileAnswerLink} href="#sample-answer">
  {copy('查看页边回答', 'Read the margin answer')}
  <ArrowRight size={14} aria-hidden="true" />
</a>
```

Place the `.composer` directly after `.conceptLensRail` and before the answer and flashcard in the DOM. Keep the three fixture questions visible in the prompt buttons. Delete the preset question bubble. Render the existing `.previewQuestion` only when a user has submitted a matched sample question and prefix it with `copy('你的问题：', 'You asked: ')`. In `.explanationHeader` replace the static source chip with an actual button. Keep `[P.01]` and the three scenario strings. Inside the masked flashcard faces add `inert={flashcardFlipped}` on the front and `inert={!flashcardFlipped}` on the back in addition to `aria-hidden`. Keep the flip and rating button labels and the single `flashcardRating` state.

```tsx
<button type="button" className={styles.explanationSourceChip} onClick={focusSelectedSource}>
  <span className={styles.monoNum}>[P.01]</span>{copy(activeScenario.sourceZh, activeScenario.sourceEn)}
</button>
```

Replace `matchDemoScenario` and the existing composer block. Replace the `submittedCustomQuestion` state declaration with the request state and two derived values below. Replace the preset, chart, theorem and “解释频谱” handlers with `onClick={() => selectDemoPrompt(scenario.id)}`, `onClick={() => selectDemoPrompt('spectrum')}` for chart and toolbar, and `onClick={() => selectDemoPrompt('boundary')}` for theorem. The form announces successful fixture matching or suggests supported topics. Keep `.explanationWrap` as the answer live region.

```tsx
const [demoRequest, setDemoRequest] = useState<{ question: string } | 'unmatched' | null>(null);
const noDemoMatch = demoRequest === 'unmatched';
const submittedCustomQuestion = demoRequest && demoRequest !== 'unmatched' ? demoRequest.question : '';

function selectDemoPrompt(id: DemoPromptId) {
  setDemoRequest(null);
  setActivePromptId(id);
}
```

```tsx
function matchDemoScenario(input: string): DemoPromptId | null {
  if (/滤波|抗混叠|\bfilter(?:ing|s)?\b/i.test(input)) return 'filter';
  if (/等于|刚好|边界|exactly|\bequal\b|\bboundary\b|2\s*f\s*max/i.test(input)) return 'boundary';
  if (/采样|频谱|奈奎斯特|\bsampl\w*\b|\bspectrum\b|\bnyquist\b/i.test(input)) return 'spectrum';
  return null;
}
```

```tsx
<form
  className={styles.composer}
  onSubmit={event => {
    event.preventDefault();
    const trimmed = customQuestion.trim();
    if (!trimmed) return;
    const match = matchDemoScenario(trimmed);
    setDemoRequest(match === null ? 'unmatched' : { question: trimmed });
    if (match === null) return;
    setActivePromptId(match);
    setCustomQuestion('');
  }}
>
  <label className={styles.composerSource} htmlFor={demoInputId}>
    {copy('在示例讲义上提问', 'Ask about the sample')}
  </label>
  <div className={styles.composerInputRow}>
    <input
      id={demoInputId}
      type="text"
      className={styles.composerInput}
      value={customQuestion}
      onChange={event => {
        setCustomQuestion(event.target.value);
        if (noDemoMatch) setDemoRequest(null);
      }}
      maxLength={180}
      placeholder={copy('刚好等于 2fmax 呢？', 'What about exactly 2fmax?')}
      aria-label={copy('在演示讲义旁输入问题', 'Ask a demo question beside the slide')}
      aria-describedby={`${demoInputId}-status`}
    />
    <button
      type="submit"
      className={styles.composerSend}
      disabled={!customQuestion.trim()}
      aria-label={copy('发送演示问题', 'Send demo question')}
    >
      <ArrowUp size={15} aria-hidden="true" />
    </button>
  </div>
  <p id={`${demoInputId}-status`} className={styles.demoInputStatus} role="status">
    {noDemoMatch && copy('试试上方的频谱、采样边界或滤波示例。', 'Try the spectrum, sampling boundary or filter examples above.')}
    {submittedCustomQuestion && !noDemoMatch && copy('下方显示匹配的示例答案。', 'The matching sample answer appears below.')}
  </p>
</form>
```

Adjust the remaining `.explanation` animation as follows. The source key identifies a fixture, while submitted text is rendered outside the wait transition. Keep both the literal `AnimatePresence` signature and flashcard schedule hooks. Give rating changes a finite progress reset, by replacing `<span className={styles.demoScheduleBeam} />` with `<span key={flashcardRating} className={styles.demoScheduleBeam} />`.

```tsx
key={activeScenario.id}
initial={reduced ? false : { opacity: 0.8, y: 4 }}
animate={{ opacity: 1, y: 0 }}
exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.12 } }}
transition={resolveMotionTransition(SPRING_SNAPPY, reduced)}
```

```css
.showcaseBand { padding-block: var(--landing-section-gap); }
.showcaseInner { gap: 26px; }
.sectionHeader { gap: 8px; max-width: min(100%, 66ch); }
.sectionHeader h2 { max-width: 24ch; }
.previewCard { box-shadow: 0 20px 54px -34px color-mix(in srgb, var(--ink) 30%, transparent); }
.previewSpread { grid-template-columns: minmax(0, calc(58.333333% + 9.5px)) minmax(0, 1fr); }
.previewBar { min-height: 44px; }
.demoIsolationBadge {
  border: 0;
  padding: 0;
  background: transparent;
  font: 500 12px/1.4 var(--font-sans);
  white-space: normal;
}
.previewReader { padding: 24px; align-items: start; }
.previewPage {
  width: min(100%, 520px);
  align-self: start;
  padding: clamp(16px, 2.4vw, 32px);
  border-color: var(--line-strong);
  background: var(--paper);
  color: var(--ink);
  box-shadow: none;
}
.sheetMeta, .sheetFooter, .sheetIntro, .theorem > span:not(.formula) { color: var(--muted); }
.sheetMeta, .sheetFooter { border-color: var(--line); }
.previewPage .formula { color: var(--ink); }
.previewPage :is(.plotGrid, .plotAxis) { stroke: var(--line-strong); }
.previewPage :is(.plotSample, .figureLegend span:last-child) { color: var(--accent-ink); }
.previewPage .previewFig text { fill: var(--muted); }
.previewPage .figureLegend { color: var(--ink-secondary); }
.previewPage .figureLegend span:first-child i { background: var(--ink-secondary); }
.previewPage .figureLegend span:last-child i { background: var(--accent-ink); }
.previewPage .cropSelection {
  margin: 0;
  padding: 8px 8px 0;
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  background: transparent;
  color: var(--ink);
  box-shadow: none;
}
.previewPage .cropSelection[data-highlighted="true"] {
  border-color: var(--accent-ink);
  background: color-mix(in srgb, var(--accent-ink) 5%, var(--paper));
}
.cropSelection::before, .cropSelection::after {
  border-color: var(--accent-ink);
  background: var(--paper);
}
.cropSelection:not([data-highlighted="true"])::before,
.cropSelection:not([data-highlighted="true"])::after { display: none; }
.previewPage .cropToolbar {
  position: static;
  transform: none;
  display: flex;
  flex-wrap: wrap;
  width: auto;
  max-width: 100%;
  margin-top: 6px;
  padding: 0;
  border: 0;
  border-top: 1px solid var(--line);
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}
.previewPage .cropToolbarBtn {
  min-height: 40px;
  padding: 6px;
  border: 0;
  border-radius: 4px;
  color: var(--ink-secondary);
  font-size: 12px;
  white-space: normal;
}
.previewPage .cropToolbarBtn:hover,
.previewPage .cropToolbarBtn[aria-pressed="true"] { background: var(--wash); color: var(--accent-ink); }
.previewPage .theoremButton {
  background: transparent;
  border-color: var(--line-strong);
  color: var(--ink);
  box-shadow: none;
}
.previewPage .theoremButton[data-highlighted="true"] {
  border-color: var(--accent-ink);
  background: color-mix(in srgb, var(--accent-ink) 5%, var(--paper));
}
.demoNoteToast {
  min-height: 1.5em;
  padding: 0;
  background: transparent;
  color: var(--ink-secondary);
}
.demoNoteToast svg { color: var(--lumen-aurora-ink); }
.marginBody { gap: 12px; }
.conceptLensRail { padding: 0; gap: 0; border: 0; background: transparent; }
.conceptLensBtn { padding: 7px 10px; min-height: 44px; }
.conceptLensBtn + .conceptLensBtn { border-top: 1px solid var(--line); }
.conceptLensPill { border: 0; border-inline-start: 2px solid var(--accent-ink); background: var(--wash); }
.previewQuestion {
  align-self: start;
  padding: 0;
  border-radius: 0;
  background: transparent;
  overflow-wrap: anywhere;
}
.explanationWrap { min-height: 112px; }
.explanationSourceChip {
  min-height: 40px;
  gap: 6px;
  padding: 3px 4px;
  border: 0;
  background: transparent;
  color: var(--accent-ink);
  text-align: start;
  cursor: pointer;
}
.explanationSourceChip:hover { text-decoration: underline; text-underline-offset: 3px; }
.composer { margin: 0; gap: 4px; border-radius: 8px; }
.composer:focus-within { border-color: var(--focus-ring); }
.composerSource { padding: 0; background: transparent; font: 500 12px/1.4 var(--font-sans); }
.composerInput { height: 38px; padding: 0 4px; }
.composerInput:focus-visible { outline-offset: 0; }
.composerSend:disabled { opacity: 0.55; cursor: default; }
.demoInputStatus { color: var(--muted); font-size: 12px; }
.demoInputStatus:empty { display: none; }
.demoFlashcard { padding: 12px 0 0; border: 0; border-top: 1px solid var(--line); border-radius: 0; background: transparent; }
.demoFlashcardHead { flex-wrap: wrap; }
.demoFlipFace { background: var(--surface); border-radius: 6px; }
.demoRatingNote { border: 0; padding-inline: 0; }
.demoRatingNote[data-rating] { background: transparent; }
.demoScheduleTrack { grid-template-columns: auto minmax(16px, 1fr) minmax(0, auto); }
.mobileAnswerLink { display: none; }
@media (max-width: 780px) {
  .showcaseBand { padding-block: 48px 64px; }
  .previewSpread { grid-template-columns: minmax(0, 1fr); }
  .previewReader { padding: 12px; }
  .previewPage { padding: 14px; }
  .previewBar { gap: 4px 8px; padding: 8px 12px; }
  .previewDoc { white-space: normal; }
  .previewDoc > span { overflow: visible; overflow-wrap: anywhere; }
  .mobileAnswerLink {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    color: var(--ink);
    font-size: 13px;
    font-weight: 600;
  }
  .previewPage .cropToolbarBtn, .previewMargin :is(.demoFlipBtn, .demoRatingBtn, .explanationSourceChip) { min-height: 44px; }
  .composerInput { height: 44px; font-size: 16px; }
  .composerSend { width: 44px; height: 44px; }
  .explanationWrap { min-height: 0; }
}
```

The selection defines both the indicated source and the explanation. No duplicate state drives the crop color. A mobile visitor can move from the static paper to the current explanation with a regular fragment link, then use the citation to focus the actual chart/theorem button. The composer returns an explicit fixture status and completes the same loop. Keep keyboard focus stable through flip and rating. Verify that saving toggles status once and that moving focus across inactive flashcard faces never lands inside the hidden answer.

## 4. Workflow as the concise index between reader and capabilities

Change the workflow `<m.div>`/`<m.li>` to `<div>`/`<li>`, drop all `initial`/`whileInView`/`viewport`/`transition` props and remove every remaining `.sectionIndex` span. Preserve the existing three SVGs and the `<ol>`. Add `tabIndex={-1}` to `#workflow` and `#features`. Put the existing `h3` in `.stepTopMeta` immediately after the numeral, remove the kicker span and redundant `workflowSteps[*].kicker` fields. Apply the following destination IDs on each `<li>` and append the real destination link after the description. Remove the words “即刻” and “immediately” unless verified product performance backs a speed claim. Use unqualified `PDF` and `PPTX` for formats.

```tsx
const stepIds = ['step-import', 'step-ask', 'step-review'] as const;
const stepTargets = ['#sample-source', '#sample-answer', '#feature-review'] as const;
const stepLinks = [
  copy('查看示例讲义', 'Inspect the sample'),
  copy('试问一个问题', 'Ask a sample question'),
  copy('体验复习排期', 'Try review scheduling'),
];
```

```tsx
<li className={styles.stepCard} key={step.index} id={stepIds[idx]} tabIndex={-1}>
  <div className={styles.stepTopMeta}>
    <span className={styles.stepNumeral} aria-hidden="true">{step.index}</span>
    <h3>{step.title}</h3>
  </div>
  {/* Keep the existing .stepDiagram and its three conditional SVGs here. */}
  <p>{step.text}</p>
  <a className={styles.stepLink} href={stepTargets[idx]}>{stepLinks[idx]}</a>
</li>
```

```css
.structuredBand { gap: var(--landing-section-gap); padding-top: var(--landing-section-gap); }
.workflow, .featureSection { gap: 26px; }
.stepCard, .stepCard:first-child, .stepCard:last-child { padding: 20px 22px; }
.stepTopMeta { justify-content: start; align-items: baseline; gap: 12px; }
.stepNumeral { font-size: 12px; color: var(--muted); letter-spacing: 0; }
.stepDiagram {
  padding: 0;
  border-radius: 0;
  background: transparent;
  border-bottom: 1px solid var(--line);
}
.workflowSvg { max-height: 96px; }
.stepLink {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  align-self: start;
  min-height: 44px;
  color: var(--ink-secondary);
  font-size: 13px;
  font-weight: 600;
}
.stepLink:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 4px; }
@media (max-width: 780px) {
  .stepCard, .stepCard:first-child, .stepCard:last-child {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(80px, 27%);
    gap: 6px 14px;
    padding: 15px 0;
  }
  .stepTopMeta { grid-column: 1 / -1; }
  .stepCard p { grid-column: 1; grid-row: 2; }
  .stepDiagram { grid-column: 2; grid-row: 2; border: 0; }
  .stepLink { grid-column: 1 / -1; }
}
@media (max-width: 350px) {
  .stepDiagram { display: none; }
  .stepCard p { grid-column: 1 / -1; }
}
```

At 390 the image is an illustration alongside the description, with no tiny interactive targets or horizontal swipe. At desktop columns have matching interior paddings and row tops. The stage no longer needs generic section fades to communicate that the steps are ordered.

## 5. Six usable Bento specimens

Replace the entire contents of `.features`, including the six animated articles, with the first TSX block below. Keep `graphNodes`, `modelSpecs`, `surfaceOptions`, `activeGraphNode`, `activeModel`, `activeSurface` and `flashcardRating`. Remove `modelGroupId` and use the new `modelChoiceId`. Add the state and derived values below the existing fixture tables. Move provider adjectives to useful, distinct actions while keeping route details visibly marked as samples. Update any product-specific prices/latency assertions against the actual routing contract before publishing; this recipe uses capability examples instead of comparative speed or cost claims.

```tsx
const [cropMode, setCropMode] = useState<'spectrum' | 'theorem'>('spectrum');
const [noteSourceOpen, setNoteSourceOpen] = useState(false);
const noteSourceId = useId();
const modelChoiceId = useId();
const surfaceChoiceId = useId();
const graphOrder = ['spectrum', 'nyquist', 'filter'] as const;
const graphEdges = [
  ['spectrum-nyquist', 24, 29, 50, 72],
  ['nyquist-filter', 50, 72, 76, 29],
  ['spectrum-filter', 24, 29, 76, 29],
] as const;
const modelExamples: Record<BentoModelId, string> = {
  gpt: copy('推导频谱副本为何相隔一个采样频率。', 'Derive why spectral copies sit one sampling frequency apart.'),
  gemini: copy('在波形截图中定位过零的采样点。', 'Locate the zero-crossing samples in the waveform crop.'),
  claude: copy('检查采样频率恰好等于两倍时的边界条件。', 'Check the boundary case at exactly twice the highest frequency.'),
  byok: copy('使用自有密钥发送上述图表问题。', 'Send the same waveform question using your provider key.'),
};
const nextReview = flashcardRating === 'forgot'
  ? copy('10 分钟后复测', 'Retry in 10 minutes')
  : flashcardRating === 'recalled'
    ? copy('3 天后自动复测', 'Review in 3 days')
    : copy('按回忆结果安排复测。', 'Rate your recall to see the next review.');
```

Use the same locale-aware rating strings in `.demoScheduleTarget` and its visible status to keep the duration coherent. In `modelSpecs` keep `id`, `label` and `tag`. Delete `detail` and `route`. Inline the routing copy from the new snippet. In `surfaceOptions` delete `meta`; the name and projected material already describe the choice. Replace the feature heading with `copy('从原文到复习。', 'From source to recall.')` and leave the visible introduction to the cards below. Preserve the single `featureIconPedestal` as the icon inside the **actual chart control**. Keep the crop/class source and outline bindings scoped to the specimens, with no global edits.

```tsx
<div className={styles.features}>
  <article id="feature-crop" tabIndex={-1} className={`${styles.featureCard} ${styles.bentoSpan7}`}>
    <div className={styles.bentoCopy}>
      <h3>{copy('图表与公式框选', 'Visual selections')}</h3>
      <p>{copy('把页边答案锚定到讲义里的具体选区。', 'Anchor a margin answer to an exact part of the page.')}</p>
    </div>
    <div className={styles.cropBench}>
      <div className={styles.cropBenchDocument}>
        <div className={styles.specimenIndex}><span>{copy('采样与混叠', 'Sampling & aliasing')}</span><span>P.01</span></div>
        <button className={styles.specimenControl} type="button" aria-pressed={cropMode === 'spectrum'} onClick={() => setCropMode('spectrum')}>
          <span className={styles.featureIconPedestal} aria-hidden="true"><ScanLine size={13} /></span>
          {copy('频谱图', 'Spectrum figure')}
        </button>
        <button className={styles.specimenControl} type="button" aria-pressed={cropMode === 'theorem'} onClick={() => setCropMode('theorem')}>
          {copy('采样定理', 'Sampling theorem')}
        </button>
        <div className={styles.cropBenchFrame}>
          {cropMode === 'spectrum' ? (
            <svg viewBox="0 0 194 46" role="img" aria-label={copy('三个间隔相等的频谱副本', 'Three evenly spaced spectrum copies')}>
              <path d="M4 35H190" fill="none" className={styles.specimenLine} />
              <path d="M12 35L35 13L58 35M74 35L97 10L120 35M136 35L159 13L182 35" fill="none" className={styles.specimenAccent} />
              <text x="27" y="44">−ωs</text><text x="94" y="44">0</text><text x="152" y="44">+ωs</text>
            </svg>
          ) : <strong>f<sub>s</sub> &gt; 2f<sub>max</sub></strong>}
        </div>
      </div>
      <div className={styles.specimenMargin} aria-live="polite" aria-atomic="true">
        <strong>{cropMode === 'spectrum' ? copy('频谱为何重复？', 'Why do copies repeat?') : copy('为什么必须严格大于？', 'Why strictly greater?')}</strong>
        <p>{cropMode === 'spectrum'
          ? copy('时域采样把频谱按 ωs 平移。副本相隔足够远，就不会重叠。', 'Sampling makes translated copies every ωs. Sufficient separation keeps them from overlapping.')
          : copy('恰好两倍时，采样可能全落在过零点，振幅信息随之丢失。', 'At exactly twice the frequency, samples can all hit zero crossings and lose amplitude information.')}</p>
      </div>
    </div>
  </article>

  <article id="feature-graph" tabIndex={-1} className={`${styles.featureCard} ${styles.bentoSpan5}`}>
    <div className={styles.bentoCopy}>
      <h3>{copy('知识网络', 'Knowledge network')}</h3>
      <p>{copy('从一个概念沿连线找到先修内容。', 'Follow links from a concept to its prerequisites.')}</p>
    </div>
    <div className={styles.graphBench}>
      <div className={styles.graphMap} role="group" aria-label={copy('采样概念节点', 'Sampling concept nodes')}>
        <svg className={styles.bentoGraphSvg} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {graphEdges.map(([id, x1, y1, x2, y2]) => (
            <line key={id} {...{ x1, y1, x2, y2 }} vectorEffect="non-scaling-stroke"
              className={styles.graphWire} data-connected={graphNodes[activeGraphNode].edges.includes(id)} />
          ))}
        </svg>
        {graphOrder.map(id => (
          <button key={id} type="button" data-node={id} className={styles.graphPoint}
            aria-pressed={activeGraphNode === id} onClick={() => setActiveGraphNode(id)}>
            {graphNodes[id].label}
          </button>
        ))}
      </div>
      <p className={styles.graphResult} aria-live="polite" aria-atomic="true">
        <a className={styles.monoNum}
          href={activeGraphNode === 'filter' ? '#feature-notes' : '#sample-source'}
          aria-label={copy(`查看示例原文 ${graphNodes[activeGraphNode].page}`, `View sample source ${graphNodes[activeGraphNode].page}`)}
          onClick={activeGraphNode === 'filter' ? () => setNoteSourceOpen(true) : undefined}>
          {graphNodes[activeGraphNode].page}
        </a>
        <span>{graphNodes[activeGraphNode].caption}</span>
      </p>
    </div>
  </article>

  <article id="feature-notes" tabIndex={-1} className={`${styles.featureCard} ${styles.bentoSpan5}`}>
    <div className={styles.bentoCopy}>
      <h3>{copy('可溯源笔记', 'Source-anchored notes')}</h3>
      <p>{copy('从笔记找回证据所在的原页。', 'Return from a note to the page that supports it.')}</p>
    </div>
    <div className={styles.noteBench}>
      <blockquote className={styles.noteExtract}>
        {copy('事后低通滤波无法分开已经折叠的频谱。', 'A low-pass filter cannot separate spectral copies after they have folded.')}
      </blockquote>
      <button type="button" className={styles.noteSourceControl} aria-expanded={noteSourceOpen} aria-controls={noteSourceId}
        onClick={() => setNoteSourceOpen(value => !value)}>
        <span className={styles.monoNum}>P.04</span>
        <span>{noteSourceOpen ? copy('收起示例原文', 'Hide sample source') : copy('查看示例原文', 'View sample source')}</span>
      </button>
      <div id={noteSourceId} className={styles.noteSourceProof} hidden={!noteSourceOpen}>
        <strong>{copy('采样与混叠 · 抗混叠滤波', 'Sampling & aliasing · Anti-aliasing')}</strong>
        <p>{copy('低通滤波器须置于采样器之前，将最高频率限制在采样频率的一半以下。', 'Place the low-pass filter before sampling to band-limit the input below half the sample rate.')}</p>
      </div>
    </div>
  </article>

  <article id="feature-review" tabIndex={-1} className={`${styles.featureCard} ${styles.bentoSpan7}`}>
    <div className={styles.bentoCopy}>
      <h3>{copy('项目记忆与复习', 'Course memory and review')}</h3>
      <p>{copy('试一次回忆评级，看下次复习如何改变。', 'Rate a recall attempt and see the next review move.')}</p>
    </div>
    <div className={styles.reviewBench}>
      <p>{copy('4 kHz 的信号以 6 kHz 采样，会出现哪一个折叠频率？', 'Which alias appears when a 4 kHz tone is sampled at 6 kHz?')}</p>
      <svg className={styles.reviewPlot} viewBox="0 0 320 82" aria-hidden="true">
        <path d="M12 70H308" fill="none" className={styles.specimenLine} />
        <path d="M16 20Q52 49 92 58T190 66" fill="none" className={styles.graphWire} strokeDasharray="3 3" />
        {flashcardRating && <path
          key={flashcardRating}
          d={flashcardRating === 'forgot' ? 'M16 20Q36 44 61 49V20Q94 33 133 41' : 'M16 20Q75 49 149 55V18Q225 25 304 34'}
          className={styles.reviewPath} data-rating={flashcardRating} fill="none" pathLength="1"
        />}
      </svg>
      <div className={styles.reviewBenchControls} role="group" aria-label={copy('给示例回忆评级', 'Rate sample recall')}>
        <button className={styles.specimenControl} type="button" aria-pressed={flashcardRating === 'forgot'} onClick={() => setFlashcardRating('forgot')}>
          {copy('还没稳', 'Still shaky')}
        </button>
        <button className={styles.specimenControl} type="button" aria-pressed={flashcardRating === 'recalled'} onClick={() => setFlashcardRating('recalled')}>
          {copy('拿下了', 'Got it')}
        </button>
      </div>
      <p className={styles.reviewResult} role="status">
        {flashcardRating && <>{copy('答案：2 kHz。', 'Answer: 2 kHz.')} </>}{nextReview}
      </p>
    </div>
  </article>

  <article id="feature-model" tabIndex={-1} className={`${styles.featureCard} ${styles.bentoSpan6}`}>
    <div className={styles.bentoCopy}>
      <h3>{copy('模型切换与自有密钥', 'Model choice and your own key')}</h3>
      <p>{copy('看看同一讲义可以怎样交给不同模型。', 'See how the same lecture can be routed to different models.')}</p>
    </div>
    <fieldset className={styles.choiceBench}>
      <legend className="sr-only">{copy('切换示例模型', 'Select sample model')}</legend>
      <div className={styles.choiceRail}>
        {modelSpecs.map(item => (
          <label key={item.id} className={styles.choiceOption}>
            <input type="radio" name={modelChoiceId} checked={activeModel === item.id} onChange={() => setActiveModel(item.id)} />
            <span>{item.label}</span>
          </label>
        ))}
      </div>
      <div className={styles.routeSample} aria-live="polite" aria-atomic="true">
        <strong>{modelExamples[activeModel]}</strong>
        <p>{activeModelSpec.tag} · {activeModel === 'byok' ? copy('示例 · 自有密钥', 'Sample personal key route') : copy('示例内置线路', 'Sample managed route')}</p>
      </div>
    </fieldset>
  </article>

  <article id="feature-theme" tabIndex={-1} className={`${styles.featureCard} ${styles.bentoSpan6}`}>
    <div className={styles.bentoCopy}>
      <h3>{copy('阅读主题', 'Reading surfaces')}</h3>
      <p>{copy('让同一段讲义在四种纸面上显影。', 'Try the same passage on four paper surfaces.')}</p>
    </div>
    <fieldset className={styles.choiceBench}>
      <legend className="sr-only">{copy('预览阅读画布主题', 'Preview reading surface')}</legend>
      <div className={styles.choiceRail}>
        {surfaceOptions.map(surface => (
          <label key={surface.id} className={styles.choiceOption}>
            <input type="radio" name={surfaceChoiceId} checked={activeSurface === surface.id} onChange={() => setActiveSurface(surface.id)} />
            <span><i className={styles.bentoSwatchDot} data-swatch={surface.id} aria-hidden="true" />{surface.label}</span>
          </label>
        ))}
      </div>
      <div className={styles.bentoMiniReader} data-specimen-theme={activeSurface}>
        <div className={styles.bentoMiniReaderBar}><span>{copy('信号与系统', 'Signals & systems')}</span><span className={styles.monoNum}>P.01</span></div>
        <div className={styles.bentoMiniReaderSheet}>
          <strong>{copy('奈奎斯特采样准则', 'Nyquist criterion')}</strong>
          <p>{copy('采样率须严格大于信号最高频率的两倍。', 'Sample strictly above twice the highest frequency in the signal.')}</p>
        </div>
      </div>
    </fieldset>
  </article>
</div>
```

```css
.features { align-items: stretch; }
.featureCard {
  display: grid;
  grid-template-rows: auto 1fr;
  align-content: start;
  gap: 14px;
  padding: 20px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--paper);
  transition: none;
}
.featureCard:hover { border-color: var(--line); }
.featureCard:focus-within, .featureCard:target { border-color: var(--line-strong); }
.bentoCopy { gap: 4px; padding: 0; }
.featureCard .bentoCopy h3 { font-size: 19px; }
.featureCard p { font-size: 13px; line-height: 1.5; }
.cropBench, .graphBench, .noteBench, .reviewBench, .choiceBench {
  align-self: start;
  min-inline-size: 0;
  padding-top: 12px;
  border: 0;
  border-top: 1px solid var(--line);
}
.cropBench { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 14px; }
.cropBenchDocument { min-width: 0; }
.specimenIndex {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--muted);
  font-size: 12px;
}
.specimenIndex > :last-child { font-family: var(--font-code); }
.specimenControl, .noteSourceControl {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  padding: 4px 7px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--ink-secondary);
  text-align: start;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}
.specimenControl:hover, .noteSourceControl:hover { background: var(--wash); color: var(--ink); }
.specimenControl[aria-pressed="true"] { border-color: var(--accent-ink); color: var(--ink); }
.featureIconPedestal { border: 0; background: transparent; }
.cropBenchFrame {
  display: grid;
  place-items: center;
  min-height: 79px;
  margin-top: 6px;
  border: 1px dashed var(--accent-ink);
  border-radius: 4px;
  background: var(--surface);
  color: var(--ink);
  font-family: var(--font-code);
}
.cropBenchFrame svg { width: min(100%, 260px); height: auto; display: block; }
.cropBenchFrame text { fill: var(--muted); font-size: 8px; }
.specimenLine { stroke: var(--line-strong); stroke-width: 1; }
.specimenAccent { stroke: var(--accent-ink); stroke-width: 1.5; }
.specimenMargin {
  display: grid;
  align-content: start;
  gap: 6px;
  padding-inline-start: 12px;
  border-inline-start: 1px solid var(--accent-ink);
  color: var(--ink);
  font-size: 13px;
}
.graphMap { position: relative; min-height: 142px; background: var(--surface); border-radius: 6px; }
.graphWire { stroke: color-mix(in srgb, var(--ink-secondary) 64%, var(--surface)); stroke-width: 1.25; }
.graphWire[data-connected="true"] { stroke: var(--lumen-cool-ink); stroke-width: 1.6; }
.graphPoint {
  position: absolute;
  transform: translate(-50%, -50%);
  max-width: 44%;
  min-height: 44px;
  padding: 4px 8px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: var(--elevated);
  color: var(--ink-secondary);
  font-size: 12px;
  line-height: 1.25;
  text-wrap: balance;
  cursor: pointer;
}
.graphPoint[data-node="spectrum"] { left: 24%; top: 29%; }
.graphPoint[data-node="nyquist"] { left: 50%; top: 72%; }
.graphPoint[data-node="filter"] { left: 76%; top: 29%; }
.graphPoint[aria-pressed="true"] { border-color: var(--accent-ink); color: var(--ink); font-weight: 600; }
.graphPoint:focus-visible { z-index: 2; }
.graphResult { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 8px; padding-top: 4px; min-height: 3.5em; color: var(--ink-secondary); }
.graphResult > a { display: inline-flex; align-items: center; min-height: 44px; color: var(--accent-ink); text-decoration: underline; text-underline-offset: 3px; }
.noteExtract {
  margin: 0;
  padding: 9px 12px;
  border-inline-start: 1px solid var(--line-strong);
  color: var(--ink);
  font: 400 16px/1.55 var(--font-serif);
}
.noteSourceControl { margin-top: 6px; }
.noteSourceControl > :first-child { color: var(--accent-ink); }
.noteSourceProof { padding: 10px 12px; border-top: 1px solid var(--line); background: var(--surface); font-size: 13px; }
.noteSourceProof p { margin-top: 4px; }
.reviewBench { display: grid; gap: 6px; }
.reviewPlot { width: 100%; max-width: 430px; height: auto; justify-self: start; }
.reviewPath {
  stroke: var(--lumen-aurora-ink);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 1;
  animation: landingReviewTrace 260ms var(--ease) both;
}
.reviewPath[data-rating="forgot"] { stroke: var(--lumen-warm-ink); }
@keyframes landingReviewTrace { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
.reviewBenchControls { display: flex; flex-wrap: wrap; gap: 5px; }
.reviewResult { color: var(--ink-secondary); }
.choiceBench { display: grid; gap: 10px; margin: 0; padding-inline: 0; padding-bottom: 0; }
.choiceRail { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
.choiceOption { position: relative; min-width: 0; cursor: pointer; }
.choiceOption input { position: absolute; width: 1px; height: 1px; padding: 0; margin: 0; opacity: 0; }
.choiceOption > span {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 5px;
  min-height: 44px;
  padding: 4px;
  border: 1px solid transparent;
  border-bottom-color: var(--line);
  color: var(--ink-secondary);
  text-align: center;
  font-size: 12px;
}
.choiceOption input:checked + span { border-bottom-color: var(--accent-ink); color: var(--ink); font-weight: 600; }
.choiceOption input:focus-visible + span { outline: 2px solid var(--focus-ring); outline-offset: -2px; border-radius: 4px; }
.routeSample { display: grid; gap: 4px; padding: 12px; background: var(--surface); border-radius: 6px; font-size: 13px; }
.bentoMiniReader { border-color: transparent; }
.bentoMiniReaderSheet { font-family: var(--font-serif); }
.bentoMiniReaderSheet p { color: var(--spec-sub); }
@media (max-width: 780px) {
  .features { gap: 12px; }
  .featureCard { padding: 14px; }
  .cropBench { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .specimenControl, .noteSourceControl { min-height: 44px; }
  .cropBenchFrame { min-height: 68px; }
  .graphMap { min-height: 136px; }
  .choiceBench:has(.bentoMiniReader) .choiceRail { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (prefers-reduced-motion: reduce) {
  .reviewPath { animation: none; stroke-dashoffset: 0; }
}
```

Leave the existing four `.bentoMiniReader[data-specimen-theme=…]` recipes and swatch colors. Add `color: var(--spec-muted)` to `.bentoMiniReaderBar` if another style imported later changes its contrast. Verify that focus changes alone leave the graph and radio values stable, Arrow keys select a new model/surface in the native group, and the note disclosure returns the visitor to the existing control on collapse. The schedule visualization represents a choice in the same sample drill. Its two example paths and durations are fixtures, with no persistence or provider calls. Remove legacy Bento-only CSS after these replacements, preserving `.features`, `.bentoSpan*`, `.featureCard`, `.bentoCopy`, `.featureIconPedestal`, `.bentoGraphSvg`, `.bentoSwatchDot` variants and `.bentoMiniReader*` consumed by the new markup.

## 6. Magnetic ink press and architectural finish

Add the following module-level helpers after `pointerPosition`. Use `<LandingPrimaryAction>{copy('开始阅读', 'Start reading')}</LandingPrimaryAction>` in the hero and at the close. Remove the old full-width `::after` sweep, primary hover float, arrow translation and dark-only `::after` paint rules. The native outer link stays fixed during movement. Press and keyboard focus work independently of pointer geometry. The effect shifts the label/arrow by at most 3px horizontally and 2px vertically, with a shallow reflected edge under the cursor.

```tsx
function moveInk(event: React.PointerEvent<HTMLAnchorElement>) {
  const position = pointerPosition(event);
  if (!position) return;
  const [x, y] = position;
  const node = event.currentTarget;
  node.style.setProperty('--ink-shift-x', `${(x - 0.5) * 6}px`);
  node.style.setProperty('--ink-shift-y', `${(y - 0.5) * 4}px`);
  node.style.setProperty('--ink-light-x', `${x * 100}%`);
  node.dataset.inkTracking = 'true';
}

function resetInk(event: React.PointerEvent<HTMLAnchorElement>) {
  event.currentTarget.removeAttribute('data-ink-tracking');
}

function LandingPrimaryAction({ children }: { children: React.ReactNode }) {
  return (
    <a className={styles.primaryBtn} href="/login?mode=register"
      onPointerMove={moveInk} onPointerLeave={resetInk} onPointerCancel={resetInk}>
      <span className={styles.inkLabel}>
        {children}<ArrowRight size={15} aria-hidden="true" />
      </span>
    </a>
  );
}
```

Replace the entire `.closing` section and footer with these blocks. Delete `AmbientDustCanvas` and unused icon imports (`ArrowUpRight`, `Cpu` and others found by lint). The end band title, standalone action and link columns share one layout system. The footer brand is an actual large up-link, so no second ghost wordmark is required. Keep the `id="landing-top"` anchor from section 1.

```tsx
<section className={styles.closing} aria-labelledby="closing-title">
  <div className={styles.closingContent}>
    <h2 id="closing-title">{copy('从下一页开始。', 'Start with the next page.')}</h2>
    <p className={styles.closingSub}>
      {copy('带上一份讲义，从原文旁的第一个问题开始。', 'Bring one lecture. Start with one question beside the source.')}
    </p>
  </div>
  <div className={styles.closingActions}>
    <LandingPrimaryAction>{copy('开始阅读', 'Start reading')}</LandingPrimaryAction>
    <a className={styles.closingLogin} href="/login">{copy('已有账号？登录', 'Already have an account? Sign in')}</a>
  </div>
</section>
```

```tsx
<footer className={styles.footer}>
  <div className={styles.footerInner}>
    <div className={styles.footerGrid}>
      <div className={styles.footerBrandCol}>
        <a href="#landing-top" className={styles.footerBrandLockup} aria-label={copy('页边 · 回到顶部', 'Pagewise · Back to top')}>
          <PagewiseLogo size={23} />
          <strong>{copy('页边', 'Pagewise')}</strong>
        </a>
        <p className={styles.footerStatement}>{copy('在讲义旁提问和复习。', 'Read, ask and review beside your lectures.')}</p>
      </div>
      <nav className={styles.footerCol} aria-labelledby="footer-features">
        <h2 id="footer-features" className={styles.footerColTitle}>{copy('产品能力', 'Features')}</h2>
        <ul className={styles.footerLinkList}>
          <li><a href="#feature-crop">{copy('图表与公式框选', 'Visual selections')}</a></li>
          <li><a href="#feature-graph">{copy('知识网络', 'Knowledge network')}</a></li>
          <li><a href="#feature-notes">{copy('可溯源笔记', 'Source-anchored notes')}</a></li>
          <li><a href="#feature-theme">{copy('阅读主题', 'Reading surfaces')}</a></li>
        </ul>
      </nav>
      <nav className={styles.footerCol} aria-labelledby="footer-workflow">
        <h2 id="footer-workflow" className={styles.footerColTitle}>{copy('使用流程', 'Workflow')}</h2>
        <ul className={styles.footerLinkList}>
          <li><a href="#step-import">{copy('导入讲义资料', 'Import lectures')}</a></li>
          <li><a href="#step-ask">{copy('在原文旁提问', 'Ask beside the source')}</a></li>
          <li><a href="#step-review">{copy('连起笔记与复习', 'Connect & review')}</a></li>
          <li><a href="#preview">{copy('工作区试玩', 'Workspace demo')}</a></li>
        </ul>
      </nav>
    </div>
    <div className={styles.footerTerminal}>
      <a href="/login">{t('登录')}</a>
      <a href="/login?mode=register">{copy('注册', 'Sign up')}</a>
      <a className={styles.backToTop} href="#landing-top">
        {copy('回到顶部', 'Back to top')}<ArrowUp size={13} aria-hidden="true" />
      </a>
    </div>
  </div>
</footer>
```

```css
.primaryBtn {
  isolation: isolate;
  border-color: color-mix(in srgb, var(--primary-fill) 80%, var(--ink));
  box-shadow: inset 0 1px 0 color-mix(in srgb, currentColor 16%, transparent);
}
.primaryBtn::before {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  opacity: 0;
  background: radial-gradient(56px 12px at var(--ink-light-x, 50%) 1px,
    color-mix(in srgb, currentColor 27%, transparent), transparent 90%);
  transition: opacity 180ms var(--ease);
  content: '';
}
.inkLabel {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  transform: none;
  transition: transform 180ms var(--ease);
}
.primaryBtn:hover, .secondaryBtn:hover { transform: none; }
.primaryBtn:hover, .navCta:hover {
  background: color-mix(in srgb, var(--primary-fill) 92%, var(--accent-foreground));
}
@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
  .primaryBtn[data-ink-tracking="true"]::before { opacity: 1; }
  .primaryBtn[data-ink-tracking="true"] .inkLabel {
    transform: translate(var(--ink-shift-x), var(--ink-shift-y));
  }
}
:is(.primaryBtn, .secondaryBtn, .navCta):active { transform: none; }
.primaryBtn:active { box-shadow: inset 0 1px 2px color-mix(in srgb, currentColor 30%, transparent); }
.primaryBtn:active .inkLabel { translate: 0 1px; }
.closing {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px;
  align-items: center;
  overflow: visible;
  padding: clamp(36px, 5vw, 72px) 0;
  border-bottom: 0;
  border-radius: 0;
  background: transparent;
}
.closingContent { gap: 10px; max-width: none; }
.closingActions {
  display: grid;
  justify-items: start;
  gap: 4px;
  margin: 0;
  padding-inline-start: 20px;
  border-inline-start: 1px solid var(--line);
}
.closingLogin, .footerTerminal a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--ink-secondary);
  font-size: 13px;
  font-weight: 500;
}
.closingLogin:hover, .footerTerminal a:hover, .footerLinkList a:hover {
  color: var(--ink);
  text-decoration: underline;
  text-underline-offset: 4px;
}
.footer {
  margin-top: 0;
  overflow: visible;
  background: var(--surface);
}
.footerInner {
  width: min(var(--content), calc(100% - 2 * var(--gutters)));
  padding: 34px 0 0;
}
.footerGrid {
  grid-template-columns: 2fr repeat(2, minmax(0, 1fr));
  gap: 16px;
  padding-bottom: 22px;
}
.footerBrandCol { gap: 8px; }
.footerBrandLockup {
  justify-self: start;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
  font-size: clamp(38px, 5vw, 72px);
  font-weight: 700;
  letter-spacing: -0.045em;
  line-height: 1.06;
}
.footerBrandLockup svg { align-self: center; }
.footerStatement { font-size: 14px; }
.footerCol { gap: 4px; }
.footerColTitle { color: var(--ink); font: 600 13px/1.4 var(--font-sans); }
.footerLinkList { gap: 0; }
.footerLinkList a { min-height: 36px; padding-block: 4px; }
.footerTerminal {
  display: flex;
  gap: 18px;
  align-items: center;
  padding-block: 2px calc(4px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--line);
}
.backToTop { margin-inline-start: auto; gap: 6px; }
@media (max-width: 780px) {
  .closing { grid-template-columns: minmax(0, 1fr); gap: 18px; }
  .closingActions { padding: 0; border: 0; }
  .footerGrid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22px 14px; }
  .footerBrandCol { grid-column: 1 / -1; }
  .footerLinkList a { min-height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  .primaryBtn::before, .inkLabel { transition: none; }
  .primaryBtn:active .inkLabel { translate: none; }
}
```

Finish by dropping the original watermark, closing particles, `footerCopyNote`, obsolete navbar separator/section-link rules, unused toolbar CSS, and dead CTA arrow declarations. The real fragment targets are `#sample-source`, `#sample-answer`, `#step-import`, `#step-ask`, `#step-review` and the six `#feature-*` IDs. Verify deep links via direct load as well as footer clicks. Test the menu closed on link selection and Escape, then confirm content receives the new keyboard starting position. If anchoring focuses an entire large region, hide only that programmatic target's outline after testing the next Tab stop. Interactive descendant focus outlines stay visible.

## Guard contract and verification

| Guard from `src/tests/v5-visual-guards.test.mjs` | Recipe constraint |
| --- | --- |
| 1 · Tokenized glass | Existing navbar's `backdrop-filter` and prefixed alias remain exactly `var(--glass-1-filter)`. No new filter declarations for glass and no local glass feature query. |
| 2 · Infinite whitelist | No proposed infinite CSS or Motion repeat. The retained `landing-haze-drift` hook now has a finite, neutral settle. The landing's quiet LumenRing and static `pw-light-rail` context retain existing instrument hooks. |
| 3 · Protected paper | No blur/filter/blend applied to preview paper, reader classes, highlights or canvas. The bounds of the desaturated existing poster are its own image element. |
| 4 · Lumen strokes | Graph and review paths use `--lumen-cool-ink`, `--lumen-warm-ink`, `--lumen-aurora-ink` or neutral structure. Accent controls use `--accent-ink`. |
| 5 · Telemetry strings | The demo keeps `.composer`. Existing component-wide telemetry strings remain outside this recipe. |
| 6 · Masthead token | `--landing-header-h` belongs to this landing page. `--masthead-h` stays centralized in `workspace-nav.css`. |

**Existing landing tests are acceptance contracts.** Keep `data-hero-stage="live-theater"`, `heroOpticalGrid`, `heroLumenHaze`, `@keyframes landing-haze-drift`, 36px LumenRing, the rendered `pw-light-rail`, `featureIconPedestal`, `[P.01]`, `3 天后自动复测`, `conceptLensRail`, `demoFlipStage`, `demoScheduleTrack` and `<AnimatePresence initial={false} mode="wait">`. Keep the three exported scenarios and the native locale buttons, links to login/register, `data-demo-isolated`, both isolation strings, both flip labels and the current input accessible name. `src/tests/v55-w2-auth-landing.test.mjs`, `src/tests/home-and-entry.test.mjs` and `src/tests/v5-t3-home-flow.test.mjs` cover these alongside the six visual guards.

**Verified.** Inspected the baseline dev route with Chromium at 1440×900 light/dark and 390×844 light/dark, including the English hero with the server locale cookie. Confirmed graph focus currently changes selection and the existing recall flip activates in both viewport widths. The focused command below passed 22/22 from `src/`. Running the same mixed test set at the repository root initially failed alias resolution in three test files, so the working directory matters. The six proposed CSS blocks appended to the existing stylesheet in memory also passed 6/6 existing visual guards. The TSX snippets passed syntax and CSS class-reference checks. Rendered results of the recipes remain an implementation acceptance check.

```bash
cd src
node --experimental-strip-types --test tests/v5-visual-guards.test.mjs tests/v55-w2-auth-landing.test.mjs tests/home-and-entry.test.mjs tests/v5-t3-home-flow.test.mjs
npm test
./node_modules/.bin/tsc --noEmit --incremental false
```

| Implementation check | Pass condition |
| --- | --- |
| 1440×900 in both themes, Chinese and English | Main x=140/1300, masthead stays on one baseline at 0, 24 and 48px; hero window x=728; preview margin x=826 within 1 CSS px; crop, margin and recall remain distinct paper levels; first screen has one conversion action and usable local specimen controls. |
| 390×844, both palettes and locales | Rail x=20/370 across sections; both nav/account actions available; menu traps no focus; waveform result reachable in one tap; labels and formula wrap without clipping; product proof and hero CTA available above the first fold in the default locale. |
| Deep links and scroll | Normal history/back, direct fragments, restored scroll, bottom progress 100%; mobile and 200% browser zoom continue in natural flow. No CSS overflow hiding a real control. |
| Pointer and shortcuts | Mouse tilt ±8° maximum about the flat stage, stops over buttons, exits neutral; fixed CTA hitbox with ±3/2px label movement; touch and keyboard use the same actions; tab selection/pressed states and native radio Arrow keys work. |
| Motion preferences | Initial markup is readable with JS blocked or reduced motion. Toggle reduced motion while scrolled and hovering. No scroll translation, tilt, animated stroke, press offset or long exit when reduced. Subsequent input/layout still works. |
| State and accessibility | Switch all hero modes, both crops and every prompt. Check citation focus, note save/revoke, valid and unmatched submissions, flip then both ratings, three graph nodes, note disclosure, four models and four reading surfaces. No external writes, layout clipping, duplicate live announcements or inactive flip focus. Measure readable text contrast at least 4.5:1, focus and relevant state boundaries at least 3:1. |
| Budget | Existing dependencies only. Use the existing still image and CSS/SVG/React. One desktop poster request and one frame-scheduled scroll subscriber. No video download, extra asset fetch or autoplay loop in the proposed landing. |
