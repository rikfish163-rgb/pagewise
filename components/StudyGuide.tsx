'use client';

import {useEffect, useRef, useState} from 'react';
import {BookOpen, Check, ChevronLeft, ChevronRight, FileText, FolderOpen, GraduationCap, NotebookPen, Scan, X} from 'lucide-react';
import {useLocale} from './LocaleProvider';
import './study-guide.css';

type GuideStatus = {pending:boolean; error:string};
export function GuideWelcome({pending,error,onStart,onSkip}:GuideStatus & {onStart:()=>void; onSkip:()=>void}) {
  const {t}=useLocale();
  return <section className="guide-welcome" aria-labelledby="guide-welcome-title">
    <div className="guide-book" aria-hidden="true"><BookOpen size={32}/></div>
    <h2 id="guide-welcome-title">{t('从一份讲义开始')}</h2>
    <p>{t('用《采样与混叠》练习选字、看图提问，再把理解存成笔记。演示使用预置回答，免费体验。')}</p>
    <div className="guide-actions">
      <button className="guide-primary" onClick={onStart} disabled={pending}>{t('打开示例并跟练')}</button>
      <button className="guide-plain" onClick={onSkip} disabled={pending}>{t('跳过引导')}</button>
    </div>
    {error&&<p role="alert">{t(error)}</p>}
  </section>;
}

const lessons = [
  {id:'import', title:'把第一份资料放进项目', tip:'实际使用时，点首页的「导入资料」，选择 PDF 或 PPTX，再填入项目名。这里用已备好的讲义演示。', action:'模拟导入'},
  {id:'organize', title:'整理课程资料', tip:'首页可以新建项目。点资料旁的菜单，可以移动到别的项目、置顶或删除。先练习置顶这份讲义。', action:'置顶示范资料'},
  {id:'page', title:'翻到第二页，看两条曲线', tip:'点下一页，观察同一组采样点怎样落在两条不同的曲线上。阅读器也支持输入页码和点缩略图跳转。', action:'下一页'},
  {id:'display', title:'切换阅读版式', tip:'点「文字阅读」可单独读正文。要看曲线时切回原文；「显示」里还能缩放，以及切换单页和连续阅读。', action:'文字阅读'},
  {id:'select', title:'选中一句话', tip:'在原文上拖选一句话，再点「提问」。试着拖过下方文字，或点按钮看选中效果。', action:'演示选字'},
  {id:'crop', title:'把图也带进问题', tip:'在阅读器切到「框选图片」，拖出包含两条曲线的矩形。可以把同页文字和图一起交给模型。', action:'演示框图'},
  {id:'model', title:'确认提问用哪个模型', tip:'发送前可以展开模型设置，选择型号和思考强度。使用站点模型时查看本次积分上限；个人 API 使用自己的额度。', action:'查看示范报价'},
  {id:'ask', title:'围绕选区提问', tip:'选好材料后，在讨论栏输入问题并发送，也可以点「解释一下」。实际提问前可查看模型来源和积分报价。', action:'发送示范问题'},
  {id:'follow', title:'沿着回答继续问', tip:'在回答里选一句话，点「引用到追问」，可以针对这句话继续提问。试着引用刚才的解释。', action:'引用到追问'},
  {id:'source', title:'从回答返回原文', tip:'回答下方的引用页可以点击。点 P2 回到这条结论的出处，再用「返回刚才的位置」继续阅读。', action:'P2 · 查看出处'},
  {id:'note', title:'把理解写进笔记', tip:'点回答旁的「存入笔记」，选择一条已有笔记或新建笔记。保存后可从笔记里的来源回到讲义。', action:'存入示范笔记'},
  {id:'edit', title:'写下自己的理解', tip:'从顶部打开笔记本，编辑正文会自动保存。试着在练习区补充一句话，预览笔记里的内容。', action:'预览示范笔记'},
  {id:'find', title:'找回刚才学过的内容', tip:'首页的搜索可以查资料、提问和笔记。试着用「混叠」找回刚才的笔记。', action:'搜索示范资料'},
  {id:'credits', title:'看懂积分记录', tip:'点「我的账户」可以看余额、收入和支出。每个账号有 200 分初始赠分；正式使用站点模型后，可以在明细里核对扣分。', action:'查看示范明细'},
  {id:'review', title:'用一道题检查理解', tip:'在首页打开「复习」，选一个学过的主题开始自测。先想想答案，再翻开下方提示。', action:'查看自测提示'},
] as const;

type Point = {x:number;y:number};
function PagePreview({page,crop=false,onCrop}:{page:number;crop?:boolean;onCrop?:()=>void}) {
  const {t}=useLocale();
  const [selection,setSelection]=useState<{start:Point;end:Point}|null>(null);
  const start=useRef<Point|null>(null);
  function point(event:React.PointerEvent<HTMLDivElement>):Point{
    const box=event.currentTarget.getBoundingClientRect();
    const percent=(n:number)=>Math.max(0,Math.min(100,n*100));
    return {x:percent((event.clientX-box.left)/box.width),y:percent((event.clientY-box.top)/box.height)};
  }
  return <div className="guide-paper" data-croppable={!!onCrop}
    onPointerDown={event=>{
      if(!onCrop||crop||event.button!==0)return;
      start.current=point(event);
      setSelection({start:start.current,end:start.current});
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event=>{if(start.current)setSelection({start:start.current,end:point(event)});}}
    onPointerCancel={()=>{start.current=null;setSelection(null);}}
    onPointerUp={event=>{
      if(!start.current)return;
      const end=point(event),from=start.current;
      start.current=null;
      if(Math.abs(end.x-from.x)<4||Math.abs(end.y-from.y)<4){setSelection(null);return;}
      setSelection({start:from,end});onCrop?.();
    }}>
    {/* Static renders of the actual bundled lecture preserve its diagrams and typography. */}
    <img draggable={false} src={'/guide/lesson-'+page+'.webp'} width={960} height={659} alt={t('《采样与混叠》第 {n} 页',{n:page})}/>
    {selection?<span className="guide-selection-box" style={{inset:'auto',animation:'none',
      left:Math.min(selection.start.x,selection.end.x)+'%',top:Math.min(selection.start.y,selection.end.y)+'%',
      width:Math.abs(selection.end.x-selection.start.x)+'%',height:Math.abs(selection.end.y-selection.start.y)+'%'}}/>:
      crop&&<span className="guide-selection-box" />}
  </div>;
}

export default function StudyGuide({pending,error,onExit,onFinish}:GuideStatus & {onExit:()=>void; onFinish:()=>void}) {
  const {t}=useLocale();
  const dialog=useRef<HTMLDialogElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const nextButton=useRef<HTMLButtonElement>(null);
  const [index,setIndex]=useState(0);
  const [done,setDone]=useState(false);
  const [noteText,setNoteText]=useState('');
  const [questionIndex,setQuestionIndex]=useState(0);
  const [query,setQuery]=useState('');
  const entry=lessons[index];
  const last=index===lessons.length-1;
  const questions=[t('为什么这些点能连出两条不同的曲线？'),t('提高采样率有什么帮助？')];
  const excerpt=t('两条曲线经过完全相同的采样点，仅凭这些点无法区分原信号。');
  const answer=t('每次采样只记录那个时刻的值。两条曲线在采样时刻相交，即使中间走向不同，记录下来的点也一样。');
  const practiceAnswer=questionIndex===0?answer:t('提高采样率可以记录更多中间时刻，帮助区分原来看起来相同的曲线。');
  const searchText=query.trim()||t('混叠');
  const noteTitle=t('混叠为什么会发生');
  useEffect(()=>{
    const node=dialog.current;
    node?.showModal();
    return ()=>node?.close();
  },[]);
  useEffect(()=>{heading.current?.focus();},[index]);
  function demonstrate(){
    setDone(true);
    requestAnimationFrame(()=>nextButton.current?.focus());
  }
  function move(i:number){
    setIndex(i);setDone(false);
    if(dialog.current)dialog.current.scrollTop=0;
  }
  return <dialog ref={dialog} className="study-guide" aria-labelledby="guide-title"
    onCancel={event=>{event.preventDefault();if(!pending)onExit();}}>
    <header className="guide-top"><span><GraduationCap size={18}/>{t('新手引导')}</span>
      <button type="button" className="guide-icon" aria-label={t('退出引导')} disabled={pending} onClick={onExit}><X size={18}/></button>
    </header>
    <div className="guide-progress" aria-hidden="true">{lessons.map((s,i)=><i key={s.id} data-active={i<=index}/>)}</div>
    <section className="guide-body" key={entry.id}>
      <small>{t('第 {n} 步，共 {total} 步',{n:index+1,total:lessons.length})}</small>
      <h2 ref={heading} tabIndex={-1} id="guide-title">{t(entry.title)}</h2><p>{t(entry.tip)}</p>
      <div className="guide-stage">
        <div className="guide-stage-title"><BookOpen size={15}/>{t('练习区 · 采样与混叠')}</div>
        <div className="guide-scene" aria-live="polite">
        {entry.id==='import'&&<div className="guide-item"><FolderOpen/><div><small>{t('信号与系统')}</small><strong>{t('采样与混叠.pdf')}</strong><span>{done?t('已加入示范项目'):t('已选择文件 · PDF')}</span></div>{done&&<Check/>}</div>}
        {entry.id==='organize'&&<div className="guide-item"><FolderOpen/><div><small>{t('信号与系统')}</small><strong>{t('采样与混叠.pdf')}</strong><span>{done?t('已置顶'):t('最近资料')}</span></div></div>}
        {entry.id==='page'&&<PagePreview page={done?2:1}/>}
        {entry.id==='display'&&(done?<blockquote><small>{t('第 2 页 · 文字阅读')}</small>{excerpt}</blockquote>:<PagePreview page={2}/>)}
        {entry.id==='model'&&<div className="guide-item"><GraduationCap/><div><small>{t('模型来源')}</small><strong>{t('站点模型')}</strong>{done&&<span>{t('示教使用预置回答 · 本次 0 分。实际提问按页面报价结算。')}</span>}</div></div>}
        {entry.id==='select'&&<blockquote onPointerUp={()=>{if(window.getSelection()?.toString().trim())demonstrate();}}>
          <small>{t('第 2 页 · 原文')}</small><span className={done?'guide-mark':''}>{excerpt}</span>
          {done&&<footer>{t('已选为提问材料')}</footer>}</blockquote>}
        {entry.id==='crop'&&<><PagePreview page={2} crop={done} onCrop={demonstrate}/>{done&&<div className="guide-chip"><Scan size={15}/>{t('第 2 页截图已加入示范问题')}</div>}</>}
        {entry.id==='ask'&&<><label className="guide-input">{t('示范问题')}<select value={questionIndex} disabled={done} onChange={e=>setQuestionIndex(Number(e.target.value))}>{questions.map((q,i)=><option key={q} value={i}>{q}</option>)}</select></label>
          {done&&<div className="guide-reply"><small>{t('预置示范回答')}</small>{practiceAnswer}</div>}</>}
        {entry.id==='follow'&&<div className="guide-reply"><small>{done?t('已加入追问'):t('预置示范回答')}</small><span className={done?'guide-mark':''}>{practiceAnswer}</span>{done&&<strong>{t('能举一个具体的例子吗？')}</strong>}</div>}
        {entry.id==='source'&&(done?<PagePreview page={2}/>:<div className="guide-reply"><small>{t('本轮引用 · P2')}</small>{practiceAnswer}</div>)}
        {entry.id==='note'&&<div className="guide-item"><NotebookPen/><div><small>{done?t('已保存到示范笔记本'):t('笔记预览')}</small><strong>{noteTitle}</strong><span>{excerpt}</span>{done&&<small>{t('来源：《采样与混叠》第 2 页')}</small>}</div></div>}
        {entry.id==='edit'&&<div className="guide-input"><strong>{noteTitle}</strong>{done?<p>{noteText.trim()||excerpt}</p>:<label>{t('笔记正文')}<textarea value={noteText} onChange={e=>setNoteText(e.target.value)} placeholder={excerpt}/></label>}</div>}
        {entry.id==='credits'&&<div className="guide-item"><FileText/><div><small>{t('积分余额')}</small><strong>200.000</strong>{done&&<span>{t('首次登录赠送')} +200.000</span>}</div></div>}
        {entry.id==='find'&&<><label className="guide-input">{t('搜索资料库')}<input type="search" value={query} placeholder={t('混叠')} onChange={e=>{setQuery(e.target.value);setDone(false);}}/></label>{done&&<div className="guide-item"><FileText/><div>{(noteTitle+excerpt+noteText).toLowerCase().includes(searchText.toLowerCase())?<><small>{t('笔记')}</small><strong>{noteTitle}</strong></>:t('没有匹配的笔记，试试「混叠」。')}</div></div>}</>}
        {entry.id==='review'&&<div className="guide-reply"><small>{t('自测')}</small><strong>{t('怎样区分采样前的两条曲线？')}</strong>{done&&<><PagePreview page={3}/><p>{t('只看这组点无法区分。可以提高采样率，并在采样前滤除过高的频率。')}</p></>}</div>}
        </div>
        <button className="guide-demo-action" type="button" onClick={demonstrate} disabled={done}>{done?<Check size={16}/>:<ChevronRight size={16}/>} {t(entry.action)}</button>
      </div>
    </section>
    {error&&<p role="alert" className="guide-error">{t(error)}</p>}
    <footer className="guide-bottom">
      {index>0?<button className="guide-plain" type="button" disabled={pending} onClick={()=>move(index-1)}><ChevronLeft size={15}/>{t('上一步')}</button>:<button className="guide-plain" type="button" onClick={onExit} disabled={pending}>{t('跳过引导')}</button>}
      {last&&done&&<button className="guide-plain" type="button" disabled={pending} onClick={onExit}>{t('回到首页')}</button>}
      <button ref={nextButton} type="button" className="guide-primary" disabled={!done||pending} onClick={()=>last?onFinish():move(index+1)}>{last?t('完成并打开阅读器'):t('下一步')}</button>
    </footer>
  </dialog>;
}
