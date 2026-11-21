'use client';

import { useEffect, useState } from 'react';
import { DEFAULT_TUTOR_MODEL, DEFAULT_REASONING_EFFORT, REASONING_EFFORTS, TUTOR_MODELS, resolveTutorSettings, type TutorModelId, type TutorSettings, type ReasoningEffort } from '@/lib/tutor-models';
import './tutor-controls.css';

const initial:TutorSettings={model:DEFAULT_TUTOR_MODEL,reasoningEffort:DEFAULT_REASONING_EFFORT};
const storageKey='pagewise:tutor-settings:v1';
const labels:Record<ReasoningEffort,string>={none:'无',low:'低',medium:'中',high:'高',xhigh:'极高'};

export function useTutorSettings(){
  const [settings,setSettings]=useState<TutorSettings>(initial);
  useEffect(()=>{
    try {
      const value=JSON.parse(localStorage.getItem(storageKey)||'null');
      if(value) {
        // Hydrate only non-sensitive display preferences after the server render.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSettings(resolveTutorSettings(value));
      }
    } catch { /* Storage is optional, including in restricted browsers. */ }
  },[]);
  function change(value:TutorSettings){
    setSettings(value);
    try {localStorage.setItem(storageKey,JSON.stringify(value));} catch { /* Still applies to this session. */ }
  }
  return [settings,change] as const;
}

export function TutorControls({value,onChange}:{value:TutorSettings;onChange:(s:TutorSettings)=>void}){
  return <div className="tutor-controls" role="group" aria-label="下次提问设置">
    <label><span>模型</span><select aria-label="模型" value={value.model} onChange={e=>onChange({...value,model:e.target.value as TutorModelId})}>
      {TUTOR_MODELS.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}
    </select></label>
    <label><span>思考强度</span><select aria-label="思考强度" value={value.reasoningEffort} onChange={e=>onChange({...value,reasoningEffort:e.target.value as ReasoningEffort})}>
      {REASONING_EFFORTS.map(e=><option key={e} value={e}>{labels[e]}</option>)}
    </select></label>
  </div>;
}
