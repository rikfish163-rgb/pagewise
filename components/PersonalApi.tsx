'use client';
import {useRef,useState} from 'react';
import type { PersonalProfile } from '../server/personal-api';
export type PublicProfile=Omit<PersonalProfile,'key'>;
async function config(method:string,body?:object,path=''):Promise<PublicProfile|null>{
 const r=await fetch('/api/study/personal-api'+path,{method,cache:'no-store',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const v=await r.json() as {error?:string;profile:PublicProfile|null};
 if(!r.ok)throw Error(v.error||'配置未能保存。');return v.profile;
}
export default function PersonalApi({active,onChange}:{active:PublicProfile|null;onChange:(p:PublicProfile|null)=>void}){
 const form=useRef<HTMLFormElement>(null);
 const [models,setModels]=useState<string[]>([]),[checking,check]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null);
 const [saved,setSaved]=useState<PublicProfile|null>(null),[editing,edit]=useState(false),[busy,wait]=useState(false),[error,fail]=useState('');
 async function run(task:()=>Promise<void>){wait(true);fail('');try{await task();}catch(e){fail(e instanceof Error?e.message:'操作失败，请重试。');}finally{wait(false);}}
 async function list(){
  if(!form.current)return;const f=new FormData(form.current);
  if(!f.get('base')||!f.get('key')){fail('先填写地址和密钥，再读取模型列表。');return;}
  await run(async()=>{const r=await fetch('/api/study/personal-api/models',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(f))});const data=await r.json() as {error?:string;models?:string[]};
  if(!r.ok||!data.models?.length)throw Error(data.error||'未读到模型列表，可以手填模型 ID。');setModels(data.models);});
 }
 function close(){dialog.current?.close();edit(false);}
 function choose(p:PublicProfile|null){onChange(p);close();}
 return <><button className="source-trigger" type="button" onClick={()=>{dialog.current?.showModal();setSaved(null);edit(false);void run(async()=>setSaved(await config('GET')));}}>{active?'自带 API':'模型来源'}</button>
 <dialog ref={dialog} className="source-dialog" onClose={()=>edit(false)} aria-labelledby="source-title">
 <header><h2 id="source-title">模型来源</h2><button type="button" aria-label="关闭模型来源" onClick={close}>×</button></header>
 {error&&<p role="alert">{error}</p>}
 {!editing?<><button disabled={busy} className="source-choice" onClick={()=>choose(null)}><strong>站点默认</strong><small>使用页边提供的模型和额度</small></button>
 {saved&&<button disabled={busy} className="source-choice" onClick={()=>choose(saved)}><strong>{saved.name||saved.model}</strong><small>{saved.base} · {saved.model} · {saved.vision?'图片已验证':'图片未验证'}</small></button>}
 {saved&&<div><button className="list-models" disabled={busy} onClick={()=>void run(async()=>{const p=await config('POST',{revision:saved.revision},'/vision');setSaved(p);if(active?.revision===saved.revision)onChange(p);})}>{busy?'检测中…':'重新测试图片输入'}</button><p>发送一张测试色卡，按一次请求计费。</p></div>}
 <div className="source-actions"><button disabled={busy} onClick={()=>{setModels([]);edit(true);}}>{saved?'更换配置':'配置自带 API'}</button>{saved&&<button disabled={busy} onClick={()=>void run(async()=>{await config('DELETE');setSaved(null);onChange(null);})}>移除配置</button>}</div></>:
 <form ref={form} onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void run(async()=>{check(true);try{const p=await config('POST',{name:f.get('name'),base:f.get('base'),model:f.get('model'),key:f.get('key'),protocol:f.get('protocol')});if(p)choose(p);}finally{check(false);}});}}>
 <fieldset disabled={busy}><label>名称（可选）<input name="name" maxLength={60} defaultValue={saved?.name} placeholder="例如：我的学习模型"/></label>
 <label>Base URL<input onChange={()=>setModels([])} name="base" defaultValue={saved?.base} required type="url" placeholder="https://api.example.com/v1"/></label>
 <fieldset className="protocol"><legend>接口格式</legend>{(['chat','responses'] as const).map(x=><label key={x}><input type="radio" name="protocol" value={x} defaultChecked={(saved?.protocol||'chat')===x}/>{x==='chat'?'OpenAI 兼容':'OpenAI Responses'}</label>)}</fieldset>
 
 <label>API Key<input onChange={()=>setModels([])} name="key" required type="password" autoComplete="new-password" placeholder="仅保存在你的服务端配置中"/></label>
 <label>模型 ID<input name="model" list="personal-model-options" defaultValue={saved?.model} required placeholder="手填或从读取的列表中选择"/></label><datalist id="personal-model-options">{models.map(m=><option value={m} key={m}/>)}</datalist>
 <button type="button" className="list-models" onClick={()=>void list()}>{models.length?'已读取 '+models.length+' 个模型':'读取模型列表'}</button>
 <p>保存时会发送一张随机色卡做一次图片识别测试，可能产生少量费用。只有答对才启用框图，不使用你的讲义。</p>
 <p>选区、问题、对话上文和相关课程记忆会发往此地址，按该服务商的规则计费。</p>
 <div className="source-actions"><button type="button" disabled={busy} onClick={()=>edit(false)}>返回</button><button type="submit" disabled={busy}>{checking?'正在测试图片…':'保存并使用'}</button></div></fieldset></form>}
 </dialog></>;
}
