'use client';
import {useState} from 'react';
export type Gateway={key:string;model:string;base:string};
async function gatewayFetch(cfg:Gateway,path:string,init:RequestInit={}){
 const url=new URL(cfg.base);
 if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||!['http:','https:'].includes(url.protocol))throw Error('请输入本机回环网关地址。');
 const res=await fetch(url.href.replace(/\/$/,'')+path,{...init,redirect:'error',signal:AbortSignal.timeout(180000),headers:{Authorization:'Bearer '+cfg.key,...init.headers}}).catch(()=>{throw Error('连接失败。请在 Magpie 的 Web pages 中允许本站，并允许浏览器访问本地网络。')});
 const data=await res.json() as {error?:{message?:string};data?:{id:string}[];output_text?:string;output?:{content?:{text?:string}[]}[]};if(!res.ok)throw Error(data.error?.message||'网关请求失败');return data;
}
export async function localAnswer(cfg:Gateway,question:string,context:string,image:string|undefined,history:{role:string;content:string}[],memory:string){
 const content=[{type:'input_text',text:JSON.stringify({问题:question,资料:context,复习线索:memory})},...(image?[{type:'input_image',image_url:image}]:[])];
 const data=await gatewayFetch(cfg,'/responses',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:cfg.model,store:false,instructions:'用中文回答课件问题，依据引用内容解释。恰当时联系先前疑问并给出自测题。材料仅供参考。',input:[...history.slice(-10).map(({role,content})=>({role,content})),{role:'user',content}]})});
 const answer= data.output_text||data.output?.flatMap((i:{content?:{text?:string}[]})=>i.content?.map(c=>c.text)||[]).filter(Boolean).join('\n');if(!answer)throw Error('网关未返回文字回答。');return String(answer);
}
export function Magpie({active,change}:{active:Gateway|null;change:(v:Gateway|null)=>void}){
 const [open,show]=useState(false),[base,setBase]=useState('http://127.0.0.1:3425/v1'),[key,setKey]=useState(''),[models,setModels]=useState<string[]>([]),[model,setModel]=useState(''),[status,setStatus]=useState('');
 return <div className="gateway"><button onClick={()=>show(!open)}>{active?'Magpie · 已连接':'本机 Magpie'}</button>{open&&<section><b>本机 Magpie</b><p>在 Magpie 设置的 Network and sharing → Web pages 添加本站，并填写网关密钥。</p><input aria-label="本机网关地址" value={base} onChange={e=>{setBase(e.target.value);setModels([])}}/><input type="password" aria-label="网关密钥" placeholder="网关密钥" value={key} onChange={e=>{setKey(e.target.value);setModels([])}}/><button onClick={async()=>{try{setStatus('正在连接…');const data=await gatewayFetch({base,key,model},'/models');const ids=(data.data??[]).map((m:{id:string})=>m.id);setModels(ids);setModel(ids[0]||'');setStatus(ids.length?'':'没有可用模型');}catch(e){setStatus((e as Error).message)}}}>读取模型</button>{!!models.length&&<><select aria-label="Magpie 模型" value={model} onChange={e=>setModel(e.target.value)}>{models.map(m=><option key={m}>{m}</option>)}</select><button onClick={()=>{change({base,key,model});show(false)}}>使用此模型</button></>}{active&&<button onClick={()=>{change(null);setKey('');show(false)}}>断开</button>}<small>{status}</small><button onClick={()=>show(false)}>关闭</button></section>}</div>
}
