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

test('readAppearance omits default background, surface, and motion keys for backward compatibility', () => {
  const withDefaults = {
    font: 'local',
    accent: 'pine',
    localFont: 'Noto Sans CJK SC',
    background: defaultBackground,
    surface: defaultSurface,
    motion: defaultMotion,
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
    });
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
    accent: 'clay',
    localFont: '',
    background: 'mist',
    surface: 'crisp',
    motion: 'off',
  });

  assert.deepEqual(normalizeAppearance(null), defaultAppearance);
  assert.deepEqual(normalizeAppearance([]), defaultAppearance);
});

test('resolvedAppearance always supplies complete defaults and keeps explicit overrides', () => {
  assert.deepEqual(resolvedAppearance(defaultAppearance), {
    font: 'sans',
    accent: 'clay',
    localFont: '',
    background: 'paper',
    surface: 'balanced',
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
      background: 'custom',
      surface: 'crisp',
      motion: 'off',
    },
  );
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
  for (const preset of ['linen', 'mist', 'sage', 'dusk', 'grid']) {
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
  assert.match(workspaceThemeCss, /\.workspace \.reader-page/);
  assert.match(workspaceThemeCss, /box-shadow:\s*var\(--shadow-sheet\)/);
  assert.match(workspaceThemeCss, /@supports not \(backdrop-filter:/);
});

test('AppearanceDialog pins live preview above scrollable controls with full preset/surface styling and root attrs intact', () => {
  const previewIdx = appearanceDialogTsx.indexOf('className="appearance-preview-bar"');
  const contentIdx = appearanceDialogTsx.indexOf('className="appearance-content"');
  assert.ok(previewIdx !== -1 && contentIdx !== -1 && previewIdx < contentIdx, 'live preview bar must stay pinned outside scrollable .appearance-content');

  assert.match(appearanceCss, /\.appearance-preview-bar\s*\{[^}]*flex:\s*none;/);
  assert.match(appearanceCss, /\.appearance-content\s*\{[^}]*flex:\s*1;[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/);

  for (const preset of ['linen', 'mist', 'sage', 'dusk', 'grid']) {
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
