'use client';
import { useEffect, useRef } from 'react';
import './desk-divider.css';

const preference='pagewise:discussion-width';
const minimum=280;
type Drag={pointer:number; x:number; width:number};

/** Width belongs to the reading desk, not to a document or a discussion. */
export default function DeskDivider(){
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const handle=ref.current!, desk=handle.parentElement!, panel=desk.querySelector<HTMLElement>('.margin-panel')!;
    let drag:Drag|null=null;
    const width=()=>Math.round(panel.getBoundingClientRect().width);
    function maximum(){
      const css=getComputedStyle(desk);
      return Math.max(minimum,desk.clientWidth-parseFloat(css.getPropertyValue('--shelf'))-parseFloat(css.getPropertyValue('--page-floor')));
    }
    function setWidth(px:number){
      desk.style.setProperty('--panel-width',Math.min(maximum(),Math.max(minimum,Math.round(px)))+'px');
    }
    function save(reset=false){
      try{if(reset)localStorage.removeItem(preference);else localStorage.setItem(preference,String(width()));}catch{/* session still works */}
    }
    try {const px=Number(localStorage.getItem(preference));if(Number.isFinite(px)&&px>=minimum)desk.style.setProperty('--panel-width',px+'px');}catch{/* no storage */}
    const observer=new ResizeObserver(()=>{
      if(!handle.getClientRects().length)return;
      handle.setAttribute('aria-valuemax',String(maximum()));
      handle.setAttribute('aria-valuenow',String(width()));
      handle.setAttribute('aria-valuetext',width()+' 像素');
    });observer.observe(panel);observer.observe(desk);
    function down(e:PointerEvent){
      if(!e.isPrimary||e.button!==0)return;
      e.preventDefault();handle.focus({preventScroll:true});handle.setPointerCapture(e.pointerId);
      drag={pointer:e.pointerId,x:e.clientX,width:width()};desk.dataset.resizing='true';
    }
    function move(e:PointerEvent){if(drag?.pointer===e.pointerId)setWidth(drag.width+drag.x-e.clientX);}
    function end(e:PointerEvent){
      if(drag?.pointer!==e.pointerId)return;
      drag=null;delete desk.dataset.resizing;save();
    }
    function key(e:KeyboardEvent){
      const step=e.shiftKey?64:16;
      const target=e.key==='ArrowLeft'?width()+step:e.key==='ArrowRight'?width()-step:e.key==='Home'?minimum:e.key==='End'?maximum():null;
      if(target===null)return;
      e.preventDefault();setWidth(target);save();
    }
    function reset(){desk.style.removeProperty('--panel-width');save(true);}
    handle.addEventListener('pointerdown',down);handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',end);handle.addEventListener('lostpointercapture',end);
    handle.addEventListener('keydown',key);handle.addEventListener('dblclick',reset);
    return ()=>{observer.disconnect();delete desk.dataset.resizing;handle.removeEventListener('pointerdown',down);handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',end);handle.removeEventListener('lostpointercapture',end);handle.removeEventListener('keydown',key);handle.removeEventListener('dblclick',reset);};
  },[]);
  return <div ref={ref} role="separator" aria-label="调整讲义和讨论栏宽度" aria-controls="discussion-panel" aria-orientation="vertical" aria-valuemin={minimum} aria-valuenow={360} tabIndex={0} title="拖动调整列宽，双击恢复默认" className="desk-divider"/>;
}
