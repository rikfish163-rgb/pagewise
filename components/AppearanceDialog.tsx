'use client';

import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  FileText,
  ImagePlus,
  Layers,
  Leaf,
  Monitor,
  Moon,
  Palette,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  accentLabels,
  backgroundLabels,
  fontLabels,
  localFontName,
  surfaceLabels,
  styleDescriptions,
  styleLabels,
  styleOptions,
  type StylePreset,
  type Accent,
  type BackgroundPreset,
  type SurfaceStyle,
} from '../lib/appearance';
import {
  WALLPAPER_BLUR_RANGE,
  WALLPAPER_DIM_RANGE,
  type WallpaperFit,
} from '../lib/wallpaper-store';
import { useLocale } from './LocaleProvider';
import { useTheme } from './ThemeProvider';
import LanguageSwitcher from './LanguageSwitcher';
import './appearance.css';

const modes = [
  { value: 'system', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
] as const;

const presetBackgrounds: BackgroundPreset[] = ['paper', 'white', 'black', 'linen', 'mist', 'sage', 'dusk', 'grid'];

const surfaceDescriptions: Record<SurfaceStyle, string> = {
  balanced: '层次柔和，清晰耐读',
  crisp: '高对比实底，纯专注',
  frosted: '细腻毛玻璃，映出氛围',
};

const fitChoices: ReadonlyArray<{ value: WallpaperFit; label: string }> = [
  { value: 'cover', label: '铺满裁切' },
  { value: 'contain', label: '完整显示' },
];

export default function AppearanceDialog({ onClose }: { onClose: () => void }) {
  const { t } = useLocale();
  const {
    appearance,
    resolved,
    setAppearance,
    resetAppearance,
    theme,
    setTheme,
    wallpaperMeta,
    wallpaperUrl,
    wallpaperLoading,
    wallpaperError,
    uploadWallpaper,
    updateWallpaper,
    removeWallpaper,
  } = useTheme();
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const checkId = useRef(0);
  const [name, setName] = useState(appearance.localFont);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [uploadErr, setUploadErr] = useState('');

  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element?.showModal();
    return () => {
      element?.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  function cancelCheck() {
    checkId.current++;
    setChecking(false);
    setError('');
  }

  async function useLocalFont(event: FormEvent) {
    event.preventDefault();
    cancelCheck();
    const family = localFontName(name);
    if (!family) {
      setError('请输入有效的本机字体名称。');
      return;
    }
    const id = checkId.current;
    const isCurrent = () => checkId.current === id && dialog.current?.open;
    setChecking(true);
    try {
      await new FontFace('Pagewise local font check', 'local(' + JSON.stringify(family) + ')').load();
      if (isCurrent()) setAppearance({ font: 'local', localFont: family });
    } catch {
      if (isCurrent()) setError('浏览器未能读取这款字体，请检查名称或选择预设。');
    } finally {
      if (isCurrent()) setChecking(false);
    }
  }

  async function handleWallpaperFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setUploadErr('');
    try {
      await uploadWallpaper(file);
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : '壁纸保存失败，请重试。');
    }
  }

  function triggerWallpaperPicker() {
    setUploadErr('');
    fileInput.current?.click();
  }

  function selectCustomBackground() {
    setUploadErr('');
    if (wallpaperUrl && wallpaperMeta) {
      setAppearance({ background: 'custom' });
    } else {
      triggerWallpaperPicker();
    }
  }

  function selectStyle(style: StylePreset) {
    const preset = styleOptions.find(option => option.value === style);
    if (!preset) return;
    setAppearance({
      style,
      accent: preset.accent,
      font: preset.font,
      background: preset.background,
      surface: preset.surface,
    });
  }

  const activeDim = wallpaperMeta?.dim ?? WALLPAPER_DIM_RANGE.default;
  const activeBlur = wallpaperMeta?.blur ?? WALLPAPER_BLUR_RANGE.default;
  const activeFit: WallpaperFit = wallpaperMeta?.fit ?? 'cover';
  const hasCustomImage = Boolean(wallpaperUrl && wallpaperMeta);
  const showCustomControls = resolved.background === 'custom' || hasCustomImage;
  const displayWallpaperError = uploadErr || wallpaperError;

  const previewStyle = hasCustomImage && resolved.background === 'custom'
    ? ({
        '--preview-wallpaper-image': `url("${wallpaperUrl}")`,
        '--preview-wallpaper-dim': String(activeDim),
        '--preview-wallpaper-blur': `${activeBlur}px`,
        '--preview-wallpaper-fit': activeFit,
      } as CSSProperties)
    : undefined;

  return (
    <dialog
      ref={dialog}
      className="appearance-sheet"
      aria-labelledby="appearance-title"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const r = event.currentTarget.getBoundingClientRect();
        if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) {
          onClose();
        }
      }}
    >
      <header className="appearance-head">
        <div>
          <h2 id="appearance-title">{t('外观与背景')}</h2>
          <p className="appearance-subtitle">{t('定制主题、纸面氛围、本地壁纸与阅读材质')}</p>
        </div>
        <button
          className="appearance-close"
          type="button"
          aria-label={t('关闭外观设置')}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </header>

      {/* Pinned Live Mini-Workspace Preview (stays visible while scrolling controls) */}
      <div className="appearance-preview-bar">
        <div
          className="appearance-preview"
          role="group"
          aria-label={t('排版预览')}
          data-preview-bg={resolved.background}
          data-preview-surface={resolved.surface}
          data-preview-style={resolved.style}
          data-has-wallpaper={hasCustomImage && resolved.background === 'custom' ? 'true' : undefined}
          style={previewStyle}
        >
          <div className="appearance-preview__backdrop" aria-hidden="true" />
          <div className="appearance-preview__veil" aria-hidden="true" />
          <div className="appearance-preview__frame">
            <div className="appearance-preview__card">
              <div className="appearance-preview__top">
                <span className="appearance-preview__badge">
                  <Sparkles size={11} aria-hidden="true" />
                  <span>
                    {t(backgroundLabels[resolved.background])} · {t(surfaceLabels[resolved.surface])}
                  </span>
                </span>
                <span className="appearance-preview__pill">{t('继续阅读')}</span>
              </div>
              <strong>{t('采样与混叠')}</strong>
              <p>{t('以 44.1 kHz 采样，每秒记录 44,100 个样本。')}</p>
            </div>
            <div className="appearance-preview__page" aria-hidden="true">
              <FileText size={13} />
              <span />
              <span />
              <span />
            </div>
          </div>
        </div>
      </div>

      <div className="appearance-content">

        {/* Theme Mode */}
        <fieldset className="appearance-field">
          <legend>{t('外观主题')}</legend>
          <div className="theme-choices">
            {modes.map(({ value, label, icon: Icon }) => (
              <label key={value}>
                <input
                  type="radio"
                  name="color-mode"
                  value={value}
                  checked={theme === value}
                  onChange={() => setTheme(value)}
                />
                <Icon size={15} aria-hidden="true" />
                <span>{t(label)}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {/* Ten reference systems from the visual study */}
        <fieldset className="appearance-field appearance-field--style">
          <legend className="appearance-legend-icon">
            <Palette size={14} aria-hidden="true" />
            <span>{t('设计风格')}</span>
          </legend>
          <p className="style-field-note">{t('选择一套完整的品牌语言，字体、色板、材质和阅读密度会一起切换。')}</p>
          <div className="style-choices">
            {styleOptions.map(option => {
              const style = option.value;
              return <label key={style} className="style-choice">
                <input
                  type="radio"
                  name="design-style"
                  value={style}
                  checked={resolved.style === style}
                  onChange={() => selectStyle(style)}
                />
                <span className="style-choice__sample" data-style-preview={style} aria-hidden="true">
                  <span>{style.slice(0, 1).toUpperCase()}</span>
                  <i />
                  <i />
                </span>
                <span className="style-choice__copy">
                  <strong>{t(styleLabels[style])}</strong>
                  <small>{t(styleDescriptions[style])}</small>
                </span>
                <Check className="style-choice__check" size={15} aria-hidden="true" />
              </label>;
            })}
          </div>
        </fieldset>

        {/* Accent Ink */}
        <fieldset className="appearance-field">
          <legend>{t('强调色')}</legend>
          <div className="accent-choices">
            {(Object.keys(accentLabels) as Accent[]).map(accent => (
              <label key={accent}>
                <input
                  type="radio"
                  name="accent"
                  value={accent}
                  checked={resolved.accent === accent}
                  onChange={() => setAppearance({ accent })}
                />
                <span className="ink-swatch" data-ink={accent}>
                  <Check size={12} aria-hidden="true" />
                </span>
                <span>{t(accentLabels[accent])}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {/* Background & Custom Local Wallpaper */}
        <fieldset className="appearance-field">
          <div className="appearance-section-head">
            <legend>{t('背景与壁纸')}</legend>
            <button
              type="button"
              className="appearance-upload-inline"
              onClick={triggerWallpaperPicker}
              disabled={wallpaperLoading}
            >
              <Upload size={13} aria-hidden="true" />
              <span>{t(hasCustomImage ? '更换壁纸' : '上传本地图片')}</span>
            </button>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
            className="appearance-file-input"
            aria-label={t('上传本地图片')}
            onChange={handleWallpaperFile}
          />
          <div className="bg-choices">
            {presetBackgrounds.map(preset => (
              <label key={preset} className="bg-choice">
                <input
                  type="radio"
                  name="background-preset"
                  value={preset}
                  checked={resolved.background === preset}
                  onChange={() => {
                    setUploadErr('');
                    setAppearance({ background: preset });
                  }}
                />
                <span className="bg-swatch" data-bg={preset}>
                  <span className="bg-swatch__check" aria-hidden="true">
                    <Check size={11} />
                  </span>
                </span>
                <span className="bg-choice__label">{t(backgroundLabels[preset])}</span>
              </label>
            ))}
            <button
              type="button"
              className={`bg-choice bg-choice--custom${resolved.background === 'custom' ? ' is-active' : ''}`}
              aria-pressed={resolved.background === 'custom'}
              onClick={selectCustomBackground}
              disabled={wallpaperLoading}
            >
              <span
                className="bg-swatch bg-swatch--custom"
                style={hasCustomImage ? { backgroundImage: `url("${wallpaperUrl}")` } : undefined}
              >
                {!hasCustomImage && <ImagePlus size={18} aria-hidden="true" />}
                {resolved.background === 'custom' && (
                  <span className="bg-swatch__check" aria-hidden="true">
                    <Check size={11} />
                  </span>
                )}
              </span>
              <span className="bg-choice__label">{t(backgroundLabels.custom)}</span>
            </button>
          </div>

          {displayWallpaperError && (
            <p className="appearance-alert" role="alert">
              {t(displayWallpaperError)}
            </p>
          )}

          {showCustomControls && (
            <div className="wallpaper-panel">
              <div className="wallpaper-panel__header">
                <div className="wallpaper-panel__meta">
                  <strong>{hasCustomImage ? wallpaperMeta?.name : t('尚未上传本地壁纸')}</strong>
                  <span>
                    {wallpaperLoading
                      ? t('正在处理图片…')
                      : hasCustomImage && wallpaperMeta
                        ? `${wallpaperMeta.width} × ${wallpaperMeta.height}`
                        : t('支持 PNG、JPG、WebP、AVIF，最大 12 MiB')}
                  </span>
                </div>
                <div className="wallpaper-panel__actions">
                  <button
                    type="button"
                    className="wallpaper-btn"
                    onClick={triggerWallpaperPicker}
                    disabled={wallpaperLoading}
                  >
                    <Upload size={13} aria-hidden="true" />
                    <span>{t(hasCustomImage ? '更换图片' : '选择图片')}</span>
                  </button>
                  {hasCustomImage && (
                    <button
                      type="button"
                      className="wallpaper-btn wallpaper-btn--danger"
                      onClick={() => {
                        setUploadErr('');
                        void removeWallpaper();
                      }}
                      disabled={wallpaperLoading}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      <span>{t('清除壁纸')}</span>
                    </button>
                  )}
                </div>
              </div>

              {hasCustomImage && (
                <div className="wallpaper-sliders">
                  <label className="wallpaper-slider">
                    <span className="wallpaper-slider__label">
                      <span>{t('遮罩浓度')}</span>
                      <strong>{Math.round(activeDim * 100)}%</strong>
                    </span>
                    <input
                      type="range"
                      min={WALLPAPER_DIM_RANGE.min}
                      max={WALLPAPER_DIM_RANGE.max}
                      step={0.01}
                      value={activeDim}
                      aria-label={t('遮罩浓度')}
                      onChange={event => {
                        void updateWallpaper({ dim: Number(event.currentTarget.value) });
                      }}
                    />
                  </label>
                  <label className="wallpaper-slider">
                    <span className="wallpaper-slider__label">
                      <span>{t('背景虚化')}</span>
                      <strong>{activeBlur} px</strong>
                    </span>
                    <input
                      type="range"
                      min={WALLPAPER_BLUR_RANGE.min}
                      max={WALLPAPER_BLUR_RANGE.max}
                      step={1}
                      value={activeBlur}
                      aria-label={t('背景虚化')}
                      onChange={event => {
                        void updateWallpaper({ blur: Number(event.currentTarget.value) });
                      }}
                    />
                  </label>
                  <div className="wallpaper-fit-row">
                    <span>{t('画面适配')}</span>
                    <div className="wallpaper-fit-toggle" role="group" aria-label={t('画面适配')}>
                      {fitChoices.map(option => (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={activeFit === option.value}
                          onClick={() => {
                            void updateWallpaper({ fit: option.value });
                          }}
                        >
                          {t(option.label)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <p className="wallpaper-note">
                {t('壁纸仅保存在本机浏览器，PDF/PPTX 讲义页始终保持高对比实底。')}
              </p>
            </div>
          )}
        </fieldset>

        {/* Surface Material */}
        <fieldset className="appearance-field">
          <legend className="appearance-legend-icon">
            <Layers size={14} aria-hidden="true" />
            <span>{t('界面材质')}</span>
          </legend>
          <div className="surface-choices">
            {(Object.keys(surfaceLabels) as SurfaceStyle[]).map(surface => (
              <label key={surface} className="surface-choice">
                <input
                  type="radio"
                  name="surface-style"
                  value={surface}
                  checked={resolved.surface === surface}
                  onChange={() => setAppearance({ surface })}
                />
                <span className="surface-choice__head">
                  <strong>{t(surfaceLabels[surface])}</strong>
                  <Check size={14} aria-hidden="true" />
                </span>
                <small>{t(surfaceDescriptions[surface])}</small>
              </label>
            ))}
          </div>
        </fieldset>

        {/* Background Motion Toggle */}
        <div className="appearance-toggle-row">
          <div className="appearance-toggle-copy">
            <span className="appearance-toggle-title">
              <Leaf size={14} aria-hidden="true" />
              <strong>{t('首页飘叶动效')}</strong>
            </span>
            <p>{t('在宽屏学习首页显示轻柔落叶，阅读讲义时自动静止。')}</p>
          </div>
          <label className="appearance-switch">
            <input
              type="checkbox"
              checked={resolved.motion === 'on'}
              aria-label={t('首页飘叶动效')}
              onChange={event =>
                setAppearance({ motion: event.currentTarget.checked ? 'on' : 'off' })
              }
            />
            <span className="appearance-switch__track" aria-hidden="true" />
          </label>
        </div>

        {/* Interface Font & Local Font */}
        <fieldset className="appearance-field">
          <legend>{t('界面字体')}</legend>
          <div className="font-choices">
            {(Object.keys(fontLabels) as (keyof typeof fontLabels)[]).map(font => (
              <label className="font-choice" key={font} data-sample={font}>
                <input
                  type="radio"
                  name="interface-font"
                  value={font}
                  checked={resolved.font === font}
                  onChange={() => {
                    cancelCheck();
                    setAppearance({ font });
                  }}
                />
                <span>{t(fontLabels[font])}</span>
                <Check size={15} aria-hidden="true" />
              </label>
            ))}
          </div>
          <details className="local-font" open={resolved.font === 'local' ? true : undefined}>
            <summary>
              <span>
                {t('自定义字体')}
                {resolved.font === 'local' && <b> · {resolved.localFont}</b>}
              </span>
              <ChevronDown size={15} />
            </summary>
            <form onSubmit={useLocalFont}>
              <label htmlFor="local-font-name">{t('本机字体名称')}</label>
              <div>
                <input
                  id="local-font-name"
                  value={name}
                  maxLength={80}
                  placeholder={t('输入本机已安装的字体名')}
                  onChange={event => {
                    cancelCheck();
                    setName(event.target.value);
                  }}
                />
                <button type="submit" disabled={checking || !name.trim()}>
                  {t(checking ? '检查中…' : '应用')}
                </button>
              </div>
              {error && <p role="alert">{t(error)}</p>}
            </form>
          </details>
        </fieldset>

        {/* Interface Language */}
        <div className="appearance-language">
          <span>{t('界面语言')}</span>
          <LanguageSwitcher />
        </div>
      </div>

      <footer className="appearance-foot">
        <button
          type="button"
          onClick={() => {
            cancelCheck();
            setUploadErr('');
            setName('');
            resetAppearance();
          }}
        >
          {t('恢复默认外观')}
        </button>
        <button type="button" onClick={onClose}>
          {t('完成')}
        </button>
      </footer>
    </dialog>
  );
}
