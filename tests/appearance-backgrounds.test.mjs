import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  accentLabels,
  backgroundLabels,
  defaultAppearance,
  defaultBackground,
  defaultMotion,
  defaultSurface,
  normalizeAppearance,
  readAppearance,
  resolvedAppearance,
  serializeAppearance,
  styleOptions,
  surfaceLabels,
} from '../lib/appearance.ts';
import {
  WALLPAPER_BLUR_RANGE,
  WALLPAPER_DIM_RANGE,
  WALLPAPER_MAX_EDGE,
  WALLPAPER_MAX_INPUT_BYTES,
  clampWallpaperBlur,
  clampWallpaperDim,
  clearWallpaper,
  computeTargetDimensions,
  defaultWallpaperSettings,
  isWallpaperStoreSupported,
  loadWallpaper,
  normalizeWallpaperFit,
  normalizeWallpaperSettings,
  recommendedDimForLuminance,
  updateWallpaperSettings,
  validateWallpaperFile,
} from '../lib/wallpaper-store.ts';

const globalsCss = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const workspaceThemeCss = readFileSync(new URL('../app/workspace-theme.css', import.meta.url), 'utf8');
const appearanceDialogTsx = readFileSync(new URL('../components/AppearanceDialog.tsx', import.meta.url), 'utf8');
const appearanceCss = readFileSync(new URL('../components/appearance.css', import.meta.url), 'utf8');
const layoutTsx = readFileSync(new URL('../app/layout.tsx', import.meta.url), 'utf8');
const themeProviderTsx = readFileSync(new URL('../components/ThemeProvider.tsx', import.meta.url), 'utf8');

test('readAppearance omits legacy default background and surface keys and keeps absent motion implicit', () => {
  const withDefaults = {
    font: 'local',
    accent: 'pine',
    localFont: 'Noto Sans CJK SC',
    background: defaultBackground,
    surface: defaultSurface,
  };
  const parsed = readAppearance(JSON.stringify(withDefaults));
  assert.deepEqual(parsed, { font: 'local', accent: 'pine', localFont: 'Noto Sans CJK SC' });
  assert.equal('background' in parsed, false);
  assert.equal('surface' in parsed, false);
  assert.equal('motion' in parsed, false);
});

test('cookie round-trip preserves non-default background, surface, motion, and curated accents', () => {
  for (const accent of Object.keys(accentLabels)) {
    for (const background of Object.keys(backgroundLabels)) {
      const input = {
        font: 'serif',
        accent,
        localFont: '',
        background,
        surface: 'frosted',
        motion: 'off',
      };
      const encoded = serializeAppearance(input);
      const parsed = readAppearance(encoded);
      const expected = {
        font: 'serif',
        accent,
        localFont: '',
        ...(background !== 'paper' ? { background } : {}),
        surface: 'frosted',
        motion: 'off',
      };
      assert.deepEqual(parsed, expected);
    }
  }

  for (const surface of Object.keys(surfaceLabels)) {
    const encoded = serializeAppearance({
      font: 'sans',
      accent: 'amber',
      localFont: '',
      background: 'dusk',
      surface,
      motion: 'on',
    });
    const parsed = readAppearance(encoded);
    assert.deepEqual(parsed, {
      font: 'sans',
      accent: 'amber',
      localFont: '',
      background: 'dusk',
      ...(surface !== 'balanced' ? { surface } : {}),
      motion: 'on',
    });
    assert.equal(resolvedAppearance(parsed).motion, 'on');
  }
});

test('invalid background, surface, motion, and accent values fall back safely without dropping valid fields', () => {
  for (const bad of ['__proto__', 'constructor', 'toString', 'neon', '', null, 42, {}]) {
    const parsed = readAppearance(
      JSON.stringify({
        font: 'wenkai',
        accent: 'slate',
        localFont: '',
        background: bad,
        surface: bad,
        motion: bad,
      }),
    );
    assert.deepEqual(parsed, { font: 'wenkai', accent: 'slate', localFont: '' });
  }

  const mixed = readAppearance(
    JSON.stringify({
      font: 'sans',
      accent: 'bogus',
      background: 'mist',
      surface: 'crisp',
      motion: 'off',
    }),
  );
  assert.deepEqual(mixed, {
    font: 'sans',
    accent: 'blue',
    localFont: '',
    background: 'mist',
    surface: 'crisp',
    motion: 'off',
  });

  assert.deepEqual(normalizeAppearance(null), defaultAppearance);
  assert.deepEqual(normalizeAppearance([]), defaultAppearance);
});

test('resolvedAppearance supplies complete defaults and keeps explicit overrides', () => {
  assert.equal(defaultMotion, 'on');
  assert.equal(defaultAppearance.motion, 'on', 'resetting appearance must turn motion back on');
  assert.deepEqual(resolvedAppearance(defaultAppearance), {
    font: 'sans',
    accent: 'blue',
    localFont: '',
    style: 'apple',
    background: 'paper',
    surface: 'crisp',
    motion: 'on',
  });

  assert.deepEqual(
    resolvedAppearance({
      font: 'google',
      accent: 'amber',
      localFont: '',
      background: 'custom',
      surface: 'crisp',
      motion: 'off',
    }),
    {
      font: 'google',
      accent: 'amber',
      localFont: '',
      style: 'apple',
      background: 'custom',
      surface: 'crisp',
      motion: 'off',
    },
  );
});

test('an unstyled legacy appearance still resolves to a complete style without persisting one', () => {
  const legacy = readAppearance(JSON.stringify({ font: 'sans', accent: 'blue', localFont: '' }));
  assert.equal('style' in legacy, false, 'legacy cookies must not gain a style key');
  assert.deepEqual(resolvedAppearance(legacy), {
    font: 'sans',
    accent: 'blue',
    localFont: '',
    style: 'apple',
    background: 'paper',
    surface: 'crisp',
    motion: 'on',
  });
});

test('a saved style survives the cookie round trip and rejects unknown or prototype names', () => {
  for (const option of styleOptions) {
    const input = { font: 'figtree', accent: 'amber', localFont: '', style: option.value };
    const parsed = readAppearance(serializeAppearance(input));
    assert.equal(parsed.style, option.value);
  }
  for (const bad of ['__proto__', 'constructor', 'toString', 'neon', '', null, 42, {}]) {
    const parsed = readAppearance(JSON.stringify({ font: 'sans', accent: 'pine', localFont: '', style: bad }));
    assert.equal('style' in parsed, false, `${String(bad)} must not become a style`);
    assert.equal(parsed.accent, 'pine', 'a rejected style keeps the valid accent');
  }
});

test('every style resolves to its own background and material unless the user overrides them', () => {
  for (const option of styleOptions) {
    const resolved = resolvedAppearance({ font: 'sans', accent: 'clay', localFont: '', style: option.value });
    assert.equal(resolved.background, option.background);
    assert.equal(resolved.surface, option.surface);
    assert.equal(resolved.style, option.value);
  }
  const overridden = resolvedAppearance({
    font: 'sans', accent: 'clay', localFont: '', style: 'nvidia', background: 'mist', surface: 'frosted',
  });
  assert.equal(overridden.background, 'mist');
  assert.equal(overridden.surface, 'frosted');
});

test('the shipped style sheet defines every preset in light and dark and keeps the reader page opaque', () => {
  const designPresetsCss = readFileSync(new URL('../app/design-presets.css', import.meta.url), 'utf8');
  for (const option of styleOptions) {
    assert.match(designPresetsCss, new RegExp(`^:root\\[data-style="${option.value}"\\] \\{`, 'm'), `${option.value} needs a light preset`);
    assert.match(designPresetsCss, new RegExp(`^:root\\[data-theme="dark"\\]\\[data-style="${option.value}"\\]`, 'm'), `${option.value} needs a dark preset`);
    assert.match(appearanceCss, new RegExp(`data-style-preview="${option.value}"`), `${option.value} needs a picker swatch`);
  }
  assert.match(appearanceDialogTsx, /name="design-style"/);
  assert.match(layoutTsx, /data-style=\{resolved\.style\}/);
  for (const prop of ['style']) {
    assert.match(themeProviderTsx, new RegExp(`root\\.dataset\\.${prop}\\s*=`), `ThemeProvider must sync dataset.${prop}`);
  }
  assert.doesNotMatch(designPresetsCss, /\.reader-page\s*\{[^}]*background:\s*(?!#ffffff)/, 'presets must not restyle the document page');
});

test('wallpaper settings clamp dim, blur, and fit into safe readability bounds', () => {
  assert.equal(clampWallpaperDim(0), WALLPAPER_DIM_RANGE.min);
  assert.equal(clampWallpaperDim(-0.5), WALLPAPER_DIM_RANGE.min);
  assert.equal(clampWallpaperDim(0.99), WALLPAPER_DIM_RANGE.max);
  assert.equal(clampWallpaperDim(0.423), 0.42);
  assert.equal(clampWallpaperDim(Number.NaN), WALLPAPER_DIM_RANGE.default);
  assert.equal(clampWallpaperDim('invalid', 0.5), 0.5);

  assert.equal(clampWallpaperBlur(-4), WALLPAPER_BLUR_RANGE.min);
  assert.equal(clampWallpaperBlur(99), WALLPAPER_BLUR_RANGE.max);
  assert.equal(clampWallpaperBlur(7.6), 8);
  assert.equal(clampWallpaperBlur(undefined), WALLPAPER_BLUR_RANGE.default);

  assert.equal(normalizeWallpaperFit('cover'), 'cover');
  assert.equal(normalizeWallpaperFit('contain'), 'contain');
  assert.equal(normalizeWallpaperFit('stretch'), 'cover');
  assert.equal(normalizeWallpaperFit(null, 'contain'), 'contain');

  assert.deepEqual(
    normalizeWallpaperSettings({ dim: 0.9, blur: -2, fit: 'contain' }, defaultWallpaperSettings),
    { dim: 0.75, blur: 0, fit: 'contain' },
  );
  assert.deepEqual(
    normalizeWallpaperSettings({ blur: 12 }, { dim: 0.5, blur: 4, fit: 'contain' }),
    { dim: 0.5, blur: 12, fit: 'contain' },
  );
});

test('wallpaper dimension scaling, luminance hint, and file validation enforce constraints', () => {
  assert.deepEqual(computeTargetDimensions(1920, 1080), { width: 1920, height: 1080 });
  assert.deepEqual(computeTargetDimensions(5120, 2880), { width: WALLPAPER_MAX_EDGE, height: 1440 });
  assert.deepEqual(computeTargetDimensions(1500, 3000), { width: 1280, height: WALLPAPER_MAX_EDGE });

  assert.ok(recommendedDimForLuminance(0.85, 'dark') > WALLPAPER_DIM_RANGE.default);
  assert.ok(recommendedDimForLuminance(0.15, 'light') > WALLPAPER_DIM_RANGE.default);
  assert.equal(recommendedDimForLuminance(0.8, 'light'), WALLPAPER_DIM_RANGE.default);
  assert.equal(recommendedDimForLuminance(0.2, 'dark'), WALLPAPER_DIM_RANGE.default);

  assert.equal(validateWallpaperFile({ type: 'image/png', size: 1024 }).ok, true);
  assert.equal(validateWallpaperFile({ type: 'image/webp', size: WALLPAPER_MAX_INPUT_BYTES }).ok, true);
  assert.equal(validateWallpaperFile({ type: 'image/jpeg', size: WALLPAPER_MAX_INPUT_BYTES + 1 }).ok, false);
  assert.equal(validateWallpaperFile({ type: 'application/pdf', size: 1024 }).ok, false);
  assert.equal(validateWallpaperFile({ type: 'image/svg+xml', size: 1024 }).ok, false);
  assert.equal(validateWallpaperFile({ type: 'image/png', size: 0 }).ok, false);
});

test('wallpaper store degrades safely in SSR / environments without IndexedDB', async () => {
  assert.equal(isWallpaperStoreSupported(), false);
  assert.equal(await loadWallpaper(), null);
  assert.equal(await updateWallpaperSettings({ dim: 0.5 }), null);
  await assert.doesNotReject(() => clearWallpaper());
});

test('CSS defines all background presets, custom wallpaper veil, surface modes, and reader readability guarantees', () => {
  for (const preset of ['white', 'black', 'linen', 'mist', 'sage', 'dusk', 'grid']) {
    assert.match(globalsCss, new RegExp(`data-background="${preset}"`));
    assert.match(globalsCss, new RegExp(`data-theme="dark"\\]\\[data-background="${preset}"`));
  }
  assert.match(globalsCss, /data-background="custom"\]\[data-wallpaper-ready="true"\]/);
  assert.match(globalsCss, /--wallpaper-veil/);
  assert.match(globalsCss, /--swatch-amber/);
  assert.match(globalsCss, /--swatch-slate/);
  for (const token of ['--bevel-card', '--bevel-pill', '--bevel-button', '--shadow-sheet', '--shadow-island']) {
    assert.match(globalsCss, new RegExp(`${token}:`), `globals.css must define ${token}`);
  }
  for (const surface of ['balanced', 'crisp', 'frosted']) {
    assert.match(globalsCss, new RegExp(`data-surface="${surface}"`));
  }
  assert.match(globalsCss, /@supports not \(backdrop-filter:/);
  assert.match(workspaceThemeCss, /\.workspace \.reader-page\s*\{[^}]*background:\s*#ffffff;[^}]*opacity:\s*1;/);
  assert.match(workspaceThemeCss, /box-shadow:\s*var\(--shadow-sheet\)/);
  assert.match(workspaceThemeCss, /@supports not \(backdrop-filter:/);
});

test('AppearanceDialog pins live preview above scrollable controls with full preset/surface styling and root attrs intact', () => {
  const previewIdx = appearanceDialogTsx.indexOf('className="appearance-preview-bar"');
  const contentIdx = appearanceDialogTsx.indexOf('className="appearance-content"');
  assert.ok(previewIdx !== -1 && contentIdx !== -1 && previewIdx < contentIdx, 'live preview bar must stay pinned outside scrollable .appearance-content');

  assert.match(appearanceCss, /\.appearance-preview-bar\s*\{[^}]*flex:\s*none;/);
  assert.match(appearanceCss, /\.appearance-content\s*\{[^}]*flex:\s*1;[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/);

  for (const preset of ['white', 'black', 'linen', 'mist', 'sage', 'dusk', 'grid']) {
    assert.match(appearanceCss, new RegExp(`data-preview-bg="${preset}"`));
    assert.match(appearanceCss, new RegExp(`data-theme="dark"\\]\\s+\\.appearance-preview\\[data-preview-bg="${preset}"\\]`));
  }
  assert.match(appearanceCss, /data-theme="dark"\]\s+\.appearance-preview\[data-preview-bg="paper"\]/);
  assert.match(appearanceCss, /data-preview-surface="crisp"/);
  assert.match(appearanceCss, /data-preview-surface="frosted"/);

  for (const attr of ['data-typeface', 'data-accent', 'data-background', 'data-surface', 'data-background-motion']) {
    assert.match(layoutTsx, new RegExp(`${attr}=`), `app/layout.tsx must keep ${attr}`);
  }
  for (const prop of ['typeface', 'accent', 'background', 'surface', 'backgroundMotion']) {
    assert.match(themeProviderTsx, new RegExp(`root\\.dataset\\.${prop}\\s*=`), `ThemeProvider must sync dataset.${prop}`);
  }
});
