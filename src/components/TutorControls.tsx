'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { DEFAULT_TUTOR_MODEL, DEFAULT_REASONING_EFFORT, REASONING_LABELS, TUTOR_MODELS, compatTutorModel, isOpenAiCatalogModel, reconcileTutorSettings, resolveTutorSettings, type TutorSettings, type ReasoningEffort, type TutorSpeed, type TutorModel, type TutorModelDiscovery } from '@/lib/tutor-models';
import ComposerModelPicker from './ComposerModelPicker';
import { useLocale } from './LocaleProvider';
import './tutor-controls.css';

const storageKey='pagewise:tutor-settings:v1';
const speedLabels:Record<TutorSpeed,string>={auto:'项目默认',standard:'标准',fast:'Fast',ultrafast:'Ultrafast'};
export type TutorAvailability = {
  models:readonly TutorModel[];
  status:TutorModelDiscovery['status']|'loading';
  rawStatus:TutorModelDiscovery['status']|'unconfigured'|'loading';
  message:string;
  ready:boolean;
  reload:()=>void;
};

export function useTutorSettings(options?: { defaultModel?: string; fallbackModels?: readonly TutorModel[] }){
  const defaultModel=options?.defaultModel || DEFAULT_TUTOR_MODEL;
  const [settings,setSettings]=useState<TutorSettings>({model:defaultModel,reasoningEffort:DEFAULT_REASONING_EFFORT});
  const currentSettings=useRef(settings);
  const [discovery,setDiscovery]=useState<(TutorModelDiscovery|{status:'loading';models:TutorModel[];message:string}) & { rawStatus: TutorModelDiscovery['status'] | 'unconfigured' | 'loading' }>({status:'loading',rawStatus:'loading',models:[],message:'正在查询可用模型…'});
  const request=useRef<AbortController|null>(null);
  const change=useCallback((value:TutorSettings,persist=true)=>{
    currentSettings.current=value;
    setSettings(value);
    if(persist) {
      try {localStorage.setItem(storageKey,JSON.stringify(value));} catch { /* Storage is optional. */ }
    }
  },[]);
  const reload=useCallback(async()=>{
    request.current?.abort();
    const controller=new AbortController();request.current=controller;
    setDiscovery({status:'loading',rawStatus:'loading',models:[],message:'正在查询可用模型…'});
    try {
      const response=await fetch('/api/study/models',{cache:'no-store',signal:controller.signal});
      const data=await response.json() as Omit<TutorModelDiscovery,'status'> & { status: TutorModelDiscovery['status'] | 'unconfigured' };
      if(!['ready','empty','unconfigured','unavailable'].includes(data.status)||!Array.isArray(data.models))throw new Error('invalid metadata');
      if(controller.signal.aborted)return;
      const normalized = data.status==='unconfigured'
        ? {...data,status:'empty' as const,rawStatus:'unconfigured' as const}
        : {...data,status:data.status,rawStatus:data.status};
      setDiscovery(normalized);
      if(normalized.status==='ready'){
        const current=currentSettings.current;
        const next=reconcileTutorSettings(current,normalized.models);
        if(next)change(next,next.model!==current.model);
      }
    } catch {
      if(!controller.signal.aborted)setDiscovery({status:'unavailable',rawStatus:'unavailable',models:[],message:'暂无法查询模型权限，可尝试目录中的模型。'});
    }
  },[change]);
  useEffect(()=>{
    try {
      const value=JSON.parse(localStorage.getItem(storageKey)||'null');
      if(value) {
        const migrateModel=!isOpenAiCatalogModel(defaultModel)
          && typeof value.model==='string' && isOpenAiCatalogModel(value.model);
        const resolved=resolveTutorSettings(value, { allowCustomModel: true, defaultModel, preferDefaultForLegacyOpenAi: true });
        const next=migrateModel ? reconcileTutorSettings(resolved,[compatTutorModel(defaultModel)])??resolved : resolved;
        // Hydrate only non-sensitive display preferences after the server render.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        change(next,migrateModel);
      }
    } catch { /* Storage is optional, including in restricted browsers. */ }
    void reload();
    return ()=>request.current?.abort();
  },[change,defaultModel,reload]);
  const availability:TutorAvailability={
    ...discovery,
    // A restricted Models permission is not a denied Responses permission.
    // Keep documented choices usable and explicitly mark them as unverified.
    models:discovery.status==='unavailable'
      ? options?.fallbackModels ?? TUTOR_MODELS.map(model=>model.snapshots.includes(settings.model)?{...model,id:settings.model}:model)
      : discovery.models,
    ready:discovery.status==='ready'||discovery.status==='unavailable',
    reload:()=>{void reload();},
  };
  return [settings,change,availability] as const;
}

export function TutorControls({ value, onChange, availability, onOpenModelSource }: {
  value: TutorSettings;
  onChange: (settings: TutorSettings) => void;
  availability: TutorAvailability;
  onOpenModelSource?: () => void;
}) {
  const { t } = useLocale();
  const settings = useRef<HTMLDetailsElement>(null);
  const statusId = useId();
  const premiumId = useId();
  const openModelSource = () => {
    if (onOpenModelSource) {
      onOpenModelSource();
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('pagewise:open-model-source', { detail: { tab: 'personal' } }));
    }
  };
  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      const details = settings.current;
      if (details?.open && !event.composedPath().includes(details)) details.open = false;
    }
    document.addEventListener('pointerdown', closeOutside, true);
    return () => document.removeEventListener('pointerdown', closeOutside, true);
  }, []);

  const { models, status, ready } = availability;
  const selected = models.find(model => model.id === value.model);
  const premium = value.speed === 'fast' || value.speed === 'ultrafast';
  const premiumMessage = t('该档按 API 加价计费，实际档位以回复为准。');

  return (
    <div className="tutor-controls" role="group" aria-label={t('下次提问设置')}>
      <div className="tutor-control-row">
        <ComposerModelPicker label={t('模型')} value={selected?.id ?? null} disabled={!ready}
          options={models.map(model => ({
            value: model.id,
            label: model.label + (model.deprecated ? t('（已弃用）') : ''),
            description: t(model.description),
          }))}
          placeholder={status === 'loading' ? t('查询中…') : t('暂无可用模型')}
          note={status === 'unavailable' ? t(' · 待核实') : undefined}
          describedBy={status === 'ready' ? undefined : statusId}
          onChange={model => {
            const next = reconcileTutorSettings({ ...value, model }, models);
            if (next) onChange(next);
          }}
        />
        <details ref={settings} className="tutor-settings" onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }} onKeyDown={event => {
          if (event.key === 'Escape' && event.currentTarget.open) {
            event.stopPropagation();
            event.currentTarget.open = false;
            event.currentTarget.querySelector('summary')?.focus();
          }
        }}>
          <summary title={status === 'unavailable' ? t(availability.message) : undefined}>
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>{t('设置')}</span>
            {status === 'unavailable' && <i className="tutor-settings-dot" aria-hidden="true" />}
          </summary>
          <div className="tutor-settings-panel">
            <label><span>{t('思考强度')}</span>
              <select aria-label={t('思考强度')} disabled={!ready || !selected}
                value={selected ? value.reasoningEffort : ''}
                onChange={event => onChange({ ...value, reasoningEffort: event.target.value as ReasoningEffort })}>
                {!selected && <option value="">—</option>}
                {selected?.reasoningEfforts.map(effort => <option key={effort} value={effort}>{t(REASONING_LABELS[effort])}</option>)}
              </select>
            </label>
            <label><span>{t('速度')}</span>
              <select aria-label={t('速度')} disabled={!ready || !selected}
                value={selected ? value.speed ?? 'auto' : ''} title={premium ? premiumMessage : undefined}
                aria-describedby={premium ? premiumId : undefined}
                onChange={event => onChange({ ...value, speed: event.target.value as TutorSpeed })}>
                {!selected && <option value="">—</option>}
                {selected?.speeds.map(speed => <option key={speed} value={speed}>{t(speedLabels[speed])}</option>)}
              </select>
            </label>
            {premium && <small id={premiumId}>{premiumMessage}</small>}
            {status === 'unavailable' && <div className="tutor-model-status" role="status">
              <span id={statusId}>{t(availability.message)}</span>
              <div className="tutor-model-status-actions">
                <button type="button" className="tutor-model-cta" onClick={openModelSource}>{t('配置模型来源')}</button>
                <button type="button" onClick={availability.reload}>{t('重查')}</button>
              </div>
            </div>}
          </div>
        </details>
      </div>
      {(status === 'empty' || status === 'loading') && <div className="tutor-model-status" role="status">
        <span id={statusId}>{t(availability.message)}</span>
        {status !== 'loading' && (
          <div className="tutor-model-status-actions">
            <button type="button" className="tutor-model-cta" onClick={openModelSource}>{t('配置模型来源')}</button>
            <button type="button" onClick={availability.reload}>{t('重查')}</button>
          </div>
        )}
      </div>}
    </div>
  );
}
