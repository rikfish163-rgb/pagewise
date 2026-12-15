'use client';

import { lazy, Suspense, useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useLocale } from './LocaleProvider';
import type { PublicProfile } from './PersonalApi';

const loadPersonalApi = () => import('./PersonalApi');
const LazyPersonalApi = lazy(loadPersonalApi);
type ModelSourceTab = 'default' | 'personal' | 'vault';

function hostOf(base: string) {
  try {
    return new URL(base).hostname;
  } catch {
    return base;
  }
}

export default function PersonalApiTrigger(props: {
  active: PublicProfile | null;
  onChange: (profile: PublicProfile | null) => void;
  siteModelStatus?: 'loading' | 'ready' | 'empty' | 'unavailable';
}) {
  const { t } = useLocale();
  const [mounted, setMounted] = useState(false);
  const [initialTab, setInitialTab] = useState<ModelSourceTab | undefined>(undefined);

  useEffect(() => {
    if (mounted) return;
    const handleOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: ModelSourceTab }>).detail;
      if (detail?.tab === 'default' || detail?.tab === 'personal' || detail?.tab === 'vault') {
        setInitialTab(detail.tab);
      } else {
        setInitialTab(undefined);
      }
      setMounted(true);
    };
    window.addEventListener('pagewise:open-model-source', handleOpen);
    return () => window.removeEventListener('pagewise:open-model-source', handleOpen);
  }, [mounted]);

  if (mounted) {
    return (
      <Suspense
        fallback={
          <button className="bar-control source-trigger" type="button" disabled aria-label={t('模型来源')}>
            <Sparkles size={15} className="pw-warm-icon" />
            <span>{t('模型来源')}</span>
          </button>
        }
      >
        <LazyPersonalApi
          active={props.active}
          onChange={props.onChange}
          autoOpen
          initialTab={initialTab}
          initialSiteModelStatus={props.siteModelStatus && props.siteModelStatus !== 'loading' ? props.siteModelStatus : undefined}
        />
      </Suspense>
    );
  }

  const activeSourceLabel = props.active
      ? props.active.name || hostOf(props.active.base)
      : '';

  return (
    <button
      className="bar-control source-trigger"
      aria-haspopup="dialog"
      type="button"
      aria-label={t('模型来源')}
      title={t('模型来源')}
      onMouseEnter={() => { void loadPersonalApi(); }}
      onFocus={() => { void loadPersonalApi(); }}
      onClick={() => {
        setInitialTab(undefined);
        setMounted(true);
      }}
    >
      <Sparkles size={15} className="pw-warm-icon" />
      {activeSourceLabel ? (
        <span className="source-trigger-active">
          <i className="source-trigger-dot" aria-hidden="true" />
          {activeSourceLabel}
        </span>
      ) : (
        <span>{t('模型来源')}</span>
      )}
    </button>
  );
}
