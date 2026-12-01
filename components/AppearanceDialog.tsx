'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, ChevronDown, Monitor, Moon, Sun, X } from 'lucide-react';
import { accentLabels, defaultAppearance, fontLabels, localFontName, type Accent } from '../lib/appearance';
import { useLocale } from './LocaleProvider';
import { useTheme } from './ThemeProvider';
import LanguageSwitcher from './LanguageSwitcher';
import './appearance.css';

const modes = [
  { value: 'system', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
] as const;

export default function AppearanceDialog({ onClose }: { onClose: () => void }) {
  const { t } = useLocale();
  const { appearance, setAppearance, theme, setTheme } = useTheme();
  const dialog = useRef<HTMLDialogElement>(null);
  const checkId = useRef(0);
  const [name, setName] = useState(appearance.localFont);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');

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
    if (!family) { setError('请输入有效的本机字体名称。'); return; }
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

  return <dialog ref={dialog} className="appearance-sheet" aria-labelledby="appearance-title"
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const r = event.currentTarget.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) onClose();
    }}>
    <header className="appearance-head">
      <h2 id="appearance-title">{t('外观')}</h2>
      <button className="appearance-close" type="button" aria-label={t('关闭外观设置')} onClick={onClose}><X size={19}/></button>
    </header>
    <div className="appearance-content">
      <div className="type-specimen" role="group" aria-label={t('排版预览')}>
        <strong>{t('采样与混叠')}</strong>
        <p>{t('以 44.1 kHz 采样，每秒记录 44,100 个样本。')}</p>
      </div>
      <fieldset className="appearance-field">
        <legend>{t('界面字体')}</legend>
        <div className="font-choices">
          {(Object.keys(fontLabels) as (keyof typeof fontLabels)[]).map(font =>
            <label className="font-choice" key={font} data-sample={font}>
              <input type="radio" name="interface-font" value={font} checked={appearance.font === font}
                onChange={() => { cancelCheck(); setAppearance({ font }); }}/>
              <span>{t(fontLabels[font])}</span><Check size={15} aria-hidden="true"/>
            </label>)}
        </div>
        <details className="local-font" open={appearance.font === 'local' ? true : undefined}>
          <summary><span>{t('自定义字体')}{appearance.font === 'local' && <b> · {appearance.localFont}</b>}</span><ChevronDown size={15}/></summary>
          <form onSubmit={useLocalFont}>
            <label htmlFor="local-font-name">{t('本机字体名称')}</label>
            <div><input id="local-font-name" value={name} maxLength={80} placeholder={t('输入本机已安装的字体名')}
              onChange={event => { cancelCheck(); setName(event.target.value); }} />
              <button type="submit" disabled={checking || !name.trim()}>{t(checking ? '检查中…' : '应用')}</button></div>
            {error && <p role="alert">{t(error)}</p>}
          </form>
        </details>
      </fieldset>
      <fieldset className="appearance-field"><legend>{t('外观主题')}</legend>
        <div className="theme-choices">{modes.map(({ value, label, icon: Icon }) => <label key={value}>
          <input type="radio" name="color-mode" value={value} checked={theme === value} onChange={() => setTheme(value)}/>
          <Icon size={15} aria-hidden="true"/><span>{t(label)}</span>
        </label>)}</div>
      </fieldset>
      <fieldset className="appearance-field"><legend>{t('强调色')}</legend>
        <div className="accent-choices">{(Object.keys(accentLabels) as Accent[]).map(accent => <label key={accent}>
          <input type="radio" name="accent" value={accent} checked={appearance.accent === accent} onChange={() => setAppearance({ accent })}/>
          <span className="ink-swatch" data-ink={accent}><Check size={12} aria-hidden="true"/></span><span>{t(accentLabels[accent])}</span>
        </label>)}</div>
      </fieldset>
      <div className="appearance-language"><span>{t('界面语言')}</span><LanguageSwitcher/></div>
    </div>
    <footer className="appearance-foot"><button type="button" onClick={() => {
      cancelCheck(); setName(''); setAppearance(defaultAppearance); setTheme('system');
    }}>{t('恢复默认外观')}</button><button type="button" onClick={onClose}>{t('完成')}</button></footer>
  </dialog>;
}
