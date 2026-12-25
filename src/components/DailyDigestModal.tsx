'use client';

import { useLocale } from './LocaleProvider';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Copy, Mail, X } from 'lucide-react';
import { digestMarkdown, digestSections, type DigestDelivery, type DigestSettings, type DigestTransport, type StudyDigest } from '../lib/daily-digest';
import { parseWorkspaceRoute } from '../lib/workspace-route';
import { subscribeClientClock } from '../lib/dev-clock';
import MarkdownAnswer from './MarkdownAnswer';
import './daily-digest.css';

export type DailyDigestModalProps = {
  open?: boolean;
  onClose: () => void;
  onNavigateDeepLink?: (docId:string,page:number,threadId?:string,highlightId?:string) => void;
  insights?: import('@/lib/v4-memory-contract').MemoryInsightsResponse | null;
  onLaunchFlow?: (req: import('@/lib/v4-memory-contract').FlowLaunchRequest) => void;
};

type Overview = {
  settings:DigestSettings; digest:StudyDigest; deliveries:DigestDelivery[]; local:boolean; resend:boolean;
};
const TRANSPORT_ORDER: DigestTransport[] = ['auto', 'gmail_api', 'resend', 'local_eml'];
const status = { sent:'已发送', failed:'发送失败', queued:'等待发送' };
const HAS_MATH_RE = /(?<!\\)\$|\\\(|\\\[/;

function renderTransportLabel(kind: DigestTransport, locale: string, t: (key: string) => string): string {
  if (kind === 'auto') return t('自动选择');
  if (kind === 'gmail_api') return t('Gmail 邮箱');
  if (kind === 'resend') return locale === 'en' ? 'System delivery' : '系统代发';
  return t('导出本地提醒邮件 (.eml)');
}

async function digestRequest<T>(suffix = '', body?:object, signal?:AbortSignal) {
  const response = await fetch('/api/study/digest' + suffix, {
    cache:'no-store', signal:signal ? AbortSignal.any([signal,AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    ...(body && { method:'POST',headers:{ 'Content-Type':'application/json' },body:JSON.stringify(body) }),
  });
  const result = await response.json() as T & {error?:string};
  if (!response.ok) throw new Error(result.error || '无法获取日报');
  return result;
}

export default function DailyDigestModal({ open = true, ...props }:DailyDigestModalProps) {
  return open ? <DigestDialog {...props}/> : null;
}

function DigestPreview({html,subject}:{html:string;subject:string}) {
  const [preview,setPreview]=useState('');
  useEffect(()=>{
    let current=true;
    void import('dompurify').then(({default:purifier})=>{
      const safe=purifier.sanitize(html,{
        ALLOWED_TAGS:['div','h1','h2','h3','p','strong','span','a','table','tbody','tr','td','br'],
        ALLOWED_ATTR:['href','style','role'],
      });
      if(current)setPreview(safe);
    });
    return ()=>{current=false;};
  },[html]);
  return <iframe title={subject} sandbox="allow-top-navigation-by-user-activation"
    srcDoc={`<!doctype html><meta charset="utf-8"><base target="_top"><body>${preview}</body>`}/>;
}

function DigestDialog({onClose,onNavigateDeepLink}:DailyDigestModalProps) {
  const { t, locale } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const [overview,setOverview] = useState<Overview>();
  const [history,setHistory] = useState(false);
  const [settings,setSettings] = useState<DigestSettings>();
  const [token,setToken] = useState('');
  const [clear,setClear] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  const [revision,setRevision] = useState(0);

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const unsubscribe = subscribeClientClock(() => setRevision(n => n + 1));
    return () => { node.close(); unsubscribe(); };
  },[]);
  useEffect(() => {
    const controller = new AbortController();
    digestRequest<Overview>('',undefined,controller.signal).then(result => {
      setOverview(result);
      setSettings(s => s ?? result.settings);
    }).catch(() => { if (!controller.signal.aborted) setError('日报读取失败，请重试'); });
    return () => controller.abort();
  },[revision]);

  async function submit(send:boolean) {
    if (busy || !settings) return;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const saved = await digestRequest<{ settings:DigestSettings }>('/settings',{
        ...settings, gmailOAuth:clear ? null : token.trim() ? {accessToken:token.trim()} : undefined,
      });
      setSettings(saved.settings);
      setToken('');
      setClear(false);
      if (send) {
        const {delivery} = await digestRequest<{delivery:DigestDelivery}>('/send',{});
        setMessage(delivery.transport === 'local_eml' ? '已生成邮件预览文件，未发往外部邮箱。' :
          t('{provider} 已接收邮件',{provider:renderTransportLabel(delivery.transport, locale, t)}));
        setHistory(true);
      } else setMessage('日报设置已保存');
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存或发送失败');
    } finally {
      setRevision(n => n+1);
      setBusy(false);
    }
  }

  const d = overview?.digest;
  async function copyMarkdown() {
    if (!d) return;
    setMessage('');
    setError('');
    try {
      await navigator.clipboard.writeText(digestMarkdown(d));
      setMessage('已复制 Markdown，含原页链接');
    } catch {
      setError('无法复制，请允许浏览器访问剪贴板后重试');
    }
  }
  const transport = settings?.gmailTransport === 'auto'
    ? token || (settings.hasGmailToken && !clear) ? 'gmail_api' : overview?.resend ? 'resend' : overview?.local ? 'local_eml' : undefined
    : settings?.gmailTransport;
  const isLocalEml = transport === 'local_eml';
  const gmailField = settings && <>
    <label>{t('Gmail 授权令牌（选填）')}
      <input type="password" autoComplete="off" value={token} disabled={clear}
        placeholder={settings.hasGmailToken ? t('已配置，留空保留') : t('留空使用服务器配置')} onChange={e => setToken(e.target.value)}/>
    </label>
    {settings.hasGmailToken && <label><input type="checkbox" checked={clear} onChange={e => setClear(e.target.checked)}/> {t('移除个人令牌')}</label>}
  </>;

  return <dialog ref={dialog} className="digest-dialog" aria-labelledby="digest-title" onCancel={onClose}>
    <header>
      <h2 id="digest-title">{t('学习日报')}</h2>
      <button type="button" aria-pressed={!history} onClick={() => setHistory(false)}>{t('今日预览')}</button>
      <button type="button" aria-pressed={history} onClick={() => setHistory(true)}>{t('发送记录')}</button>
      <button type="button" aria-label={t('关闭')} onClick={onClose}><X size={18}/></button>
    </header>
    {error && <p role="alert">{t(error)} <button type="button" onClick={() => {
      setError(''); setRevision(n=>n+1);
    }}>{t('刷新')}</button></p>}
    {message && <p role="status">{t(message)}</p>}
    {!overview && !error && <p role="status">{t('正在汇总学习记录…')}</p>}
    {history && overview && <div className="digest-history">
      {!overview.deliveries.length && <p>{t('还没有发送记录。')}</p>}
      {overview.deliveries.map((receipt,i) => <details key={receipt.id} open={i === 0}>
        <summary>{receipt.digestDate} <b>{renderTransportLabel(receipt.transport, locale, t)}</b> {t(receipt.transport==='local_eml'&&receipt.status==='sent'?'已生成预览（未发往邮箱）':status[receipt.status])}</summary>
        <p>{receipt.recipientEmail} · {new Date(receipt.sentAt).toLocaleString()} · {t('{count} 个来源',{count:receipt.deepLinkCount})}</p>
        <p>{t('邮件编号')} {receipt.providerMessageId ?? receipt.id}</p>
        {receipt.errorMessage && <p role="alert">{t(receipt.errorMessage)}</p>}
        {receipt.rawMime && <a download={'Pagewise-' + receipt.digestDate + '.eml'}
          href={'data:message/rfc822;charset=utf-8,'+encodeURIComponent(receipt.rawMime)}>{t('下载邮件文件 (.eml)')}</a>}
        <DigestPreview html={receipt.htmlBody} subject={receipt.subject}/>
      </details>)}
    </div>}
    {!history && d && settings && <div className="digest-columns">
      <article>
        <div className="digest-preview-heading">
          <h3>{d.digestDate}</h3>
          <button type="button" className="digest-copy" onClick={copyMarkdown}><Copy size={15}/>{t('复制 Markdown')}</button>
        </div>
        <dl>
          {([['阅读页数',d.pagesReadCount],['专注分钟',d.validFocusMinutes],['已离开（分钟）',d.afkPausedMinutes]] as const)
            .map(([name,n]) => <div key={name}><dt>{t(name)}</dt><dd>{n}</dd></div>)}
        </dl>
        <p>{t('复习 {count} 张，其中新卡 {new} 张。',{count:d.reviewedFlashcardsCount,new:d.newFlashcardsCount})}</p>
        {d.focusByCourse.map(({course,activeSeconds})=><p key={course} className="digest-course">
          {course || t('自由学习')} · {t('{n} 分 {s} 秒',{n:Math.floor(activeSeconds/60),s:activeSeconds%60})}
        </p>)}
        {digestSections(d)
          .map(([name,items]) => <section key={name}>
            <h4>{t(name)} · {items.length}</h4>
            {!items.length && <small>{t('暂无记录')}</small>}
            {items.map(item => {
              const detailText = items === d.tomorrowDueQueue ? t(item.detail) : item.detail;
              const titleHasMath = HAS_MATH_RE.test(item.title);
              const detailHasMath = items !== d.tomorrowDueQueue && HAS_MATH_RE.test(detailText);
              return <a key={item.id} href={item.deepLink} onClick={e => {
                if (!onNavigateDeepLink || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
                const route = parseWorkspaceRoute(new URL(e.currentTarget.href).search);
                if (!route.document || !route.page) return;
                e.preventDefault();
                onNavigateDeepLink(route.document,route.page,route.discussion,route.highlight);
                onClose();
              }}>
                {titleHasMath
                  ? <strong className="digest-title-math"><MarkdownAnswer content={item.title} /></strong>
                  : <strong>{item.title}</strong>}
                {detailHasMath
                  ? <div className="digest-detail"><MarkdownAnswer content={detailText} /></div>
                  : <small>{detailText}</small>}
                <span>
                  {item.course}
                  {item.documentName ? ` · 《${item.documentName}》` : ''}
                  {' · '}
                  <span className="digest-page">{t('第 {page} 页',{page:item.page})}<ArrowUpRight size={13}/></span>
                </span>
              </a>;
            })}
          </section>)}
      </article>
      <form onSubmit={e => { e.preventDefault(); void submit(false); }}>
        <fieldset disabled={busy}>
          <legend>{t('发送设置')}</legend>
          <label>{t('发送方式')}<select value={settings.gmailTransport}
            onChange={e => setSettings({...settings,gmailTransport:e.target.value as DigestSettings['gmailTransport']})}>
            {TRANSPORT_ORDER.filter(key => key !== 'local_eml' || overview.local)
              .map(key => <option key={key} value={key}>{renderTransportLabel(key, locale, t)}</option>)}
          </select></label>
          {isLocalEml && (
            <p className="digest-local-note" role="note">{t('仅生成可下载的邮件文件，不会发往外部邮箱。')}</p>
          )}
          <label>{t('收件邮箱')}<input type="email" required value={settings.recipientEmail}
            placeholder="student@example.org"
            onChange={e => setSettings({...settings,recipientEmail:e.target.value})}/></label>
          {!isLocalEml && <>
            <label><input type="checkbox" checked={settings.enabled}
              onChange={e => setSettings({...settings,enabled:e.target.checked})}/> {t('每天定时发送')}</label>
            <label>{t('发送时间')}<select value={settings.sendHour} onChange={e => setSettings({...settings,sendHour:Number(e.target.value)})}>
              {Array.from({length:24},(_,n) => <option key={n} value={n}>{String(n).padStart(2,'0')}:00</option>)}
            </select></label>
          </>}
          <label>{t('时区')}<input required value={settings.timezone} onChange={e => setSettings({...settings,timezone:e.target.value})}/></label>
          <details className="digest-gmail-fold">
            <summary>{t('高级设置 · Gmail')}</summary>
            <div className="digest-gmail-fold-body">{gmailField}</div>
          </details>
          <button type="submit">{t('保存设置')}</button>
          {!isLocalEml && (
            <small>{transport ? t('本次使用 {provider}',{provider:renderTransportLabel(transport, locale, t)}) : t('请先选择发送方式')}</small>
          )}
          <button type="button" className={isLocalEml ? 'digest-export' : 'digest-send'} disabled={!transport}
            onClick={e => { if (e.currentTarget.form?.reportValidity()) void submit(true); }}>
            <Mail size={15}/>{busy ? t('处理中…') : isLocalEml ? t('导出本地提醒邮件 (.eml)') : t('立即生成并发送')}
          </button>
        </fieldset>
      </form>
    </div>}
  </dialog>;
}
