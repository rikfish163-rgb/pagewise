'use client';

import { lazy, Suspense, useState } from 'react';
import { Plug } from 'lucide-react';
import { useLocale } from './LocaleProvider';
import type { PublicProfile } from './PersonalApi';

const loadPersonalApi = () => import('./PersonalApi');
const LazyPersonalApi = lazy(loadPersonalApi);

function hostOf(base: string) {
  try {
    return new URL(base).hostname;
  } catch {
    return base;
  }
}

// Remove optional legacy props when Workspace stops passing the old connection state.
export default function PersonalApiTrigger<Gateway>(props: {
  connection?: Gateway | null;
  gatewayActive?: boolean;
  onGateway?: (connection: Gateway | null) => void;
  onApplyGateway?: (connection: Gateway | null) => void;
  active: PublicProfile | null;
  onChange: (profile: PublicProfile | null) => void;
}) {
  const { t } = useLocale();
  const [mounted, setMounted] = useState(false);

  if (mounted) {
    return (
      <Suspense
        fallback={
          <button className="bar-control source-trigger" type="button" disabled aria-label={t('模型来源')}>
            <Plug size={16} />
            <span>{t('模型来源')}</span>
          </button>
        }
      >
        <LazyPersonalApi active={props.active} onChange={props.onChange} autoOpen />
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
      onClick={() => setMounted(true)}
    >
      <Plug size={16} />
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
