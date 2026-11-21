'use client';
import {useState} from 'react';
import type {StudyDoc} from '../lib/workspace-model';
type Change={course?:string;pinned?:boolean;visit?:boolean};
type Props={docs:StudyDoc[];current:string;open:(doc:StudyDoc)=>void;organize:(d:StudyDoc,v:Change)=>void;remove:(d:StudyDoc)=>void;drop:(f:File,course?:string)=>void};
export default function Shelf({docs,current,open,organize,remove,drop}:Props){
 const [view,setView]=useState('recent'),[menu,setMenu]=useState(''),[target,setTarget]=useState('');
 const sorted=[...docs].sort((a,b)=>(b.visited||0)-(a.visited||0));
 const groups:{name:string;docs:StudyDoc[];project?:boolean}[]=[];
 if(sorted.some(d=>d.pinned))groups.push({name:'已置顶',docs:sorted.filter(d=>d.pinned)});
 if(view==='recent')groups.push({name:'最近访问',docs:sorted.filter(d=>!d.pinned)});
 else for(const course of new Set(sorted.map(d=>d.course)))groups.push({name:course,docs:sorted.filter(d=>d.course===course),project:true});
 function receive(e:React.DragEvent,course?:string){e.preventDefault();e.stopPropagation();const f=e.dataTransfer.files[0];if(f){drop(f,course);return}const d=docs.find(d=>d.id===e.dataTransfer.getData('text/x-pagewise'));if(d&&course)organize(d,{course});}
 return <div className="shelf-content" onDragOver={e=>e.preventDefault()} onDrop={e=>receive(e)}><div className="shelf-views">{[['recent','最近'],['projects','项目']].map(([id,label])=><button aria-pressed={id===view} key={id} onClick={()=>setView(id)}>{label}</button>)}</div>{groups.map(g=><section className="shelf-group" key={g.name+String(g.project)} onDragOver={e=>e.preventDefault()} onDrop={e=>receive(e,g.project?g.name:undefined)}><h2>{g.name}</h2>{g.docs.map(d=><div key={d.id}><div className={'shelf-row '+(d.id===current?'current':'')} draggable={d.id!=='sample'} onDragStart={e=>e.dataTransfer.setData('text/x-pagewise',d.id)}><button onClick={()=>open(d)} title={d.name}>{d.name}</button>{d.id!=='sample'&&<button aria-label={'整理 '+d.name} onClick={()=>{setMenu(menu===d.id?'':d.id);setTarget(d.course)}}>···</button>}</div>{menu===d.id&&<div className="shelf-menu"><button onClick={()=>{organize(d,{pinned:!d.pinned});setMenu('')}}>{d.pinned?'取消置顶':'置顶资料'}</button><label>移动到项目<input list="shelf-projects" value={target} maxLength={100} onChange={e=>setTarget(e.target.value)}/></label><button disabled={!target.trim()} onClick={()=>{organize(d,{course:target.trim()});setMenu('')}}>移动</button><button onClick={()=>{remove(d);setMenu('')}}>删除</button></div>}</div>)}</section>)}<datalist id="shelf-projects">{[...new Set(docs.map(d=>d.course))].map(c=><option key={c}>{c}</option>)}</datalist></div>
}
