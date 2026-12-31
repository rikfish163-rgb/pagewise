'use client';

import { useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { Check, Keyboard, Leaf, Link2, Monitor, Moon, Sparkles, Sun, X } from 'lucide-react';
import { backgroundLabels, type BackgroundPreset } from '../lib/appearance';
import {
  useNoteAiSettings,
  type NoteAiModelOption,
} from '../lib/note-ai-settings';
import {
  isSingleKeyShortcutsDisabled,
  setSingleKeyShortcutsDisabled,
  subscribeSingleKeyShortcuts,
} from '../lib/shortcuts-model';
import { useLocale } from './LocaleProvider';
import { useTheme } from './ThemeProvider';
import LanguageSwitcher from './LanguageSwitcher';
import { SpringLayoutGroup, SpringPill } from './SpringPill';
import './appearance.css';

const subscribePlatform = () => () => {};
const getIsMacPlatform = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform);
const getIsMacPlatformServer = () => true;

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

export type AppearanceDialogProps = {
  onClose: () => void;
  noteAiModels?: readonly NoteAiModelOption[];
  noteAiSourceLabel?: string;
  noteAiFallbackModel?: string;
  restoreFocusOnClose?: boolean;
  onOpenSync?: () => void;
};

export default function AppearanceDialog({
  onClose,
  noteAiModels = [],
  noteAiSourceLabel,
  noteAiFallbackModel,
  restoreFocusOnClose = true,
  onOpenSync,
}: AppearanceDialogProps) {
  const { t } = useLocale();
  const { resolved, setAppearance, resetAppearance, theme, setTheme } = useTheme();
  const [noteAi, setNoteAi] = useNoteAiSettings();
  const singleKeyDisabled = useSyncExternalStore(
    subscribeSingleKeyShortcuts,
    isSingleKeyShortcutsDisabled,
    () => false,
  );
  const isMacPlatform = useSyncExternalStore(subscribePlatform, getIsMacPlatform, getIsMacPlatformServer);
  const dialog = useRef<HTMLDialogElement>(null);
  const modelSelectId = useId();
  const noteAiToggleId = useId();
  const leavesToggleId = useId();
  const shortcutToggleId = useId();
  const themeGroupId = useId();
  const routeModeGroupId = useId();

  useEffect(() => {
    const element = dialog.current;
    const trigger = restoreFocusOnClose && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element?.showModal();
    return () => {
      element?.close();
      if (!trigger?.isConnected) return;
      const closedDetails = trigger.closest<HTMLDetailsElement>('details:not([open])');
      if (closedDetails) {
        closedDetails.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true });
        return;
      }
      if (trigger.getClientRects().length > 0) {
        trigger.focus({ preventScroll: true });
      } else {
        document.querySelector<HTMLElement>('.bar-avatar-menu > summary')?.focus({ preventScroll: true });
      }
    };
  }, [restoreFocusOnClose]);

  const manualModelMatched = Boolean(noteAi.model && noteAiModels.some(item => item.id === noteAi.model));
  const selectedManualModel = noteAi.model ?? noteAiFallbackModel ?? noteAiModels[0]?.id ?? '';
  const sourceCaption = noteAiSourceLabel || t('当前模型来源');

  return (
    <dialog
      ref={dialog}
      role="dialog"
      aria-modal="true"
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
          <h2 id="appearance-title">{t('偏好设置')}</h2>
          <p className="appearance-subtitle">{t('管理 AI 整理笔记、明暗主题与画布外观')}</p>
        </div>
        <button
          className="appearance-close"
          type="button"
          aria-label={t('关闭偏好设置')}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </header>

      <div className="appearance-content">
        <fieldset className="appearance-field">
          <legend>{t('外观主题')}</legend>
          <div className="theme-choices">
            <SpringLayoutGroup id={themeGroupId}>
              {modes.map(({ value, label, icon: Icon }) => (
                <label key={value}>
                  {theme === value && <SpringPill layoutId={`${themeGroupId}-pill`} className="theme-choice-pill" />}
                  <input
                    type="radio"
                    name="color-mode"
                    value={value}
                    aria-label={t(label)}
                    checked={theme === value}
                    onChange={() => setTheme(value)}
                  />
                  <Icon size={15} aria-hidden="true" />
                  <span>{t(label)}</span>
                </label>
              ))}
            </SpringLayoutGroup>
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
                  aria-label={t(backgroundLabels[value])}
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
          <label className="appearance-toggle-copy is-shortcut-toggle" htmlFor={shortcutToggleId}>
            <span className="appearance-toggle-title">
              <Keyboard size={14} aria-hidden="true" />
              <strong>{t('禁用单键快捷键')}</strong>
            </span>
            <span className="appearance-toggle-desc">{t('关闭 ?、/、C、O、+、-、0、1-4 等单键快捷键，避免与输入法或读屏导航冲突（保留 ⌘K 与 Esc）。').replace('⌘K', isMacPlatform ? '⌘K' : 'Ctrl+K')}</span>
          </label>
          <label className="appearance-switch" htmlFor={shortcutToggleId}>
            <input
              id={shortcutToggleId}
              type="checkbox"
              checked={singleKeyDisabled}
              aria-label={t('禁用单键快捷键')}
              onChange={event => setSingleKeyShortcutsDisabled(event.currentTarget.checked)}
            />
            <span className="appearance-switch__track" aria-hidden="true" />
          </label>
        </div>

        <div className="appearance-toggle-row appearance-sync-row">
          <div className="appearance-toggle-copy is-static">
            <span className="appearance-toggle-title">
              <Link2 size={14} aria-hidden="true" />
              <strong>{t('同步与集成')}</strong>
            </span>
            <span className="appearance-toggle-desc">{t('连接 Obsidian 本地笔记库或 Notion 工作区，双向同步学习笔记。')}</span>
          </div>
          <button
            type="button"
            className="appearance-sync-btn"
            onClick={() => {
              onClose();
              if (onOpenSync) onOpenSync();
              else if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('pagewise:open-sync-toolbox'));
              }
            }}
          >
            {t('配置同步')}
          </button>
        </div>

        <details className="appearance-advanced">
          <summary className="appearance-advanced__summary">
            <span className="appearance-toggle-title">
              <Sparkles size={14} aria-hidden="true" />
              <strong>{t('AI 整理笔记与路由设置')}</strong>
            </span>
          </summary>
          <section className="appearance-note-ai" aria-label={t('AI 整理笔记设置')}>
            <div className="appearance-toggle-row is-embedded">
              <label className="appearance-toggle-copy" htmlFor={noteAiToggleId}>
                <span className="appearance-toggle-title">
                  <Sparkles size={14} aria-hidden="true" />
                  <strong>{t('AI 整理笔记')}</strong>
                </span>
                <span className="appearance-toggle-desc">
                  {noteAi.enabled
                    ? t('存入笔记时可用 AI 梳理结构与要点。')
                    : t('关闭后直接保存原文。')}
                </span>
              </label>
              <label className="appearance-switch" htmlFor={noteAiToggleId}>
                <input
                  id={noteAiToggleId}
                  type="checkbox"
                  checked={noteAi.enabled}
                  aria-label={t('AI 整理笔记')}
                  onChange={event => setNoteAi({ enabled: event.currentTarget.checked })}
                />
                <span className="appearance-switch__track" aria-hidden="true" />
              </label>
            </div>

            {noteAi.enabled && (
              <div className="note-ai-route-box">
                <div className="note-ai-route-modes" role="radiogroup" aria-label={t('整理模型选择方式')}>
                  <SpringLayoutGroup id={routeModeGroupId}>
                    <label>
                      {noteAi.modelMode === 'auto' && <SpringPill layoutId={`${routeModeGroupId}-pill`} className="note-ai-route-pill" />}
                      <input
                        type="radio"
                        name="note-ai-model-mode"
                        value="auto"
                        aria-label={t('智能路由')}
                        checked={noteAi.modelMode === 'auto'}
                        onChange={() => setNoteAi({ modelMode: 'auto' })}
                      />
                      <span>{t('智能路由')}</span>
                    </label>
                    <label>
                      {noteAi.modelMode === 'manual' && <SpringPill layoutId={`${routeModeGroupId}-pill`} className="note-ai-route-pill" />}
                      <input
                        type="radio"
                        name="note-ai-model-mode"
                        value="manual"
                        aria-label={t('手动指定模型')}
                        checked={noteAi.modelMode === 'manual'}
                        disabled={noteAiModels.length === 0 && !selectedManualModel}
                        onChange={() => {
                          const nextModel = selectedManualModel || noteAiModels[0]?.id;
                          if (nextModel) setNoteAi({ modelMode: 'manual', model: nextModel });
                        }}
                      />
                      <span>{t('手动指定模型')}</span>
                    </label>
                  </SpringLayoutGroup>
                </div>

                {noteAi.modelMode === 'auto' ? (
                  <p className="note-ai-route-hint">
                    {t('按内容复杂度在「{0}」中自动选用合适的模型。', { 0: sourceCaption })}
                  </p>
                ) : (
                  <div className="note-ai-manual-picker">
                    <label htmlFor={modelSelectId}>{t('笔记整理模型（{0}）', { 0: sourceCaption })}</label>
                    <select
                      id={modelSelectId}
                      aria-label={t('笔记整理模型')}
                      value={selectedManualModel}
                      disabled={noteAiModels.length === 0}
                      onChange={event => setNoteAi({ modelMode: 'manual', model: event.currentTarget.value })}
                    >
                      {!manualModelMatched && noteAi.model && (
                        <option value={noteAi.model}>{noteAi.model} ({t('非当前来源')})</option>
                      )}
                      {noteAiModels.map(item => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                    {noteAiModels.length > 0 && !manualModelMatched && noteAi.model && (
                      <p className="note-ai-route-warn" role="status">
                        {t('所选模型在「{0}」中暂不可用，将自动切换为默认模型。', { 0: sourceCaption })}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </details>

        <details className="appearance-advanced">
          <summary className="appearance-advanced__summary">
            <span className="appearance-toggle-title">
              <Leaf size={14} aria-hidden="true" />
              <strong>{t('氛围彩蛋 · 首页飘叶')}</strong>
            </span>
          </summary>
          <div className="appearance-toggle-row is-embedded">
            <label className="appearance-toggle-copy" htmlFor={leavesToggleId}>
              <span className="appearance-toggle-title">
                <Leaf size={14} aria-hidden="true" />
                <strong>{t('首页飘叶动效')}</strong>
              </span>
              <span className="appearance-toggle-desc">{t('在宽屏学习首页显示轻柔落叶，阅读讲义时自动静止。')}</span>
            </label>
            <label className="appearance-switch" htmlFor={leavesToggleId}>
              <input
                id={leavesToggleId}
                type="checkbox"
                checked={resolved.motion === 'on'}
                aria-label={t('首页飘叶动效')}
                onChange={event => setAppearance({ motion: event.currentTarget.checked ? 'on' : 'off' })}
              />
              <span className="appearance-switch__track" aria-hidden="true" />
            </label>
          </div>
        </details>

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
