'use client';

import { useEffect, useRef } from 'react';
import { Check, Leaf, Monitor, Moon, Sun, X } from 'lucide-react';
import { backgroundLabels, type BackgroundPreset } from '../lib/appearance';
import { useLocale } from './LocaleProvider';
import { useTheme } from './ThemeProvider';
import LanguageSwitcher from './LanguageSwitcher';
import './appearance.css';

const modes = [
  { value: 'system', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
] as const;

const canvasOptions: ReadonlyArray<{ value: BackgroundPreset; note: string }> = [
  { value: 'paper', note: '随主题自动适配' },
  { value: 'white', note: '高亮度纯白底色' },
  { value: 'black', note: 'OLED 纯黑底色' },
];

export default function AppearanceDialog({ onClose }: { onClose: () => void }) {
  const { t } = useLocale();
  const { resolved, setAppearance, resetAppearance, theme, setTheme } = useTheme();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element?.showModal();
    return () => {
      element?.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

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
          <h2 id="appearance-title">{t('外观设置')}</h2>
          <p className="appearance-subtitle">{t('选择明暗主题、画布底色与界面语言')}</p>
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

      <div className="appearance-content">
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

        <fieldset className="appearance-field">
          <legend>{t('画布底色')}</legend>
          <div className="bg-choices">
            {canvasOptions.map(({ value, note }) => (
              <label key={value} className="bg-choice">
                <input
                  type="radio"
                  name="background-preset"
                  value={value}
                  checked={resolved.background === value}
                  onChange={() => setAppearance({ background: value })}
                />
                <span className="bg-swatch" data-bg={value} aria-hidden="true">
                  <Check size={12} className="bg-swatch__check" />
                </span>
                <span className="bg-choice__copy">
                  <strong>{t(backgroundLabels[value])}</strong>
                  <small>{t(note)}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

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
              onChange={event => setAppearance({ motion: event.currentTarget.checked ? 'on' : 'off' })}
            />
            <span className="appearance-switch__track" aria-hidden="true" />
          </label>
        </div>

        <div className="appearance-language">
          <span>{t('界面语言')}</span>
          <LanguageSwitcher />
        </div>
      </div>

      <footer className="appearance-foot">
        <button type="button" className="appearance-reset" onClick={resetAppearance}>
          {t('恢复默认外观')}
        </button>
        <button type="button" className="appearance-done" onClick={onClose}>
          {t('完成')}
        </button>
      </footer>
    </dialog>
  );
}
