'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Mail, X } from 'lucide-react';
import type { DigestDelivery, DigestSettings, StudyDigest } from '../lib/daily-digest';
import { subscribeClientClock } from '../lib/dev-clock';
import './daily-digest.css';

export type DailyDigestModalProps = {
  open?: boolean;
  onClose: () => void;
  onNavigateDeepLink?: (docId:string,page:number,threadId?:string) => void;
};

type Overview = {
  settings:DigestSettings; digest:StudyDigest; deliveries:DigestDelivery[]; local:boolean; resend:boolean;
};
const labels = { auto:'自动选择', gmail_api:'Gmail API', resend:'Resend', local_eml:'本地 .eml' };
const status = { sent:'已投递', failed:'投递失败', queued:'等待确认' };

async function digestRequest<T>(suffix = '', body?:object, signal?:AbortSignal) {
  const response = await fetch('/api/study/digest' + suffix, {
    cache:'no-store', signal,
    ...(body && { method:'POST',headers:{ 'Content-Type':'application/json' },body:JSON.stringify(body) }),
  });
  const result = await response.json() as T & {error?:string};
  if (!response.ok) throw new Error(result.error || '无法获取日报');
  return result;
}

export default function DailyDigestModal({ open = true, ...props }:DailyDigestModalProps) {
  return open ? <DigestDialog {...props}/> : null;
}

function DigestDialog({onClose,onNavigateDeepLink}:DailyDigestModalProps) {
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
        setMessage(delivery.transport === 'local_eml' ? '已生成本地邮件，未向外部邮箱发送。' :
          labels[delivery.transport] + ' 已接收邮件');
        setHistory(true);
      } else setMessage('日报设置已保存');
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存或投递失败');
    } finally {
      setRevision(n => n+1);
      setBusy(false);
    }
  }

  const d = overview?.digest;
  const transport = settings?.gmailTransport === 'auto'
    ? token || (settings.hasGmailToken && !clear) ? 'gmail_api' : overview?.resend ? 'resend' : overview?.local ? 'local_eml' : undefined
    : settings?.gmailTransport;
  return <dialog ref={dialog} className="digest-dialog" aria-labelledby="digest-title" onCancel={onClose}>
    <header>
      <h2 id="digest-title">学习日报</h2>
      <button type="button" aria-pressed={!history} onClick={() => setHistory(false)}>今日预览</button>
      <button type="button" aria-pressed={history} onClick={() => setHistory(true)}>投递记录</button>
      <button type="button" aria-label="关闭" onClick={onClose}><X size={18}/></button>
    </header>
    {error && <p role="alert">{error} <button type="button" onClick={() => {
      setError(''); setRevision(n=>n+1);
    }}>刷新</button></p>}
    {message && <p role="status">{message}</p>}
    {!overview && !error && <p role="status">正在汇总学习记录…</p>}
    {history && overview && <div className="digest-history">
      {!overview.deliveries.length && <p>还没有投递记录。</p>}
      {overview.deliveries.map((receipt,i) => <details key={receipt.id} open={i === 0}>
        <summary>{receipt.digestDate} <b>{labels[receipt.transport]}</b> {status[receipt.status]}</summary>
        <p>{receipt.recipientEmail} · {new Date(receipt.sentAt).toLocaleString()} · {receipt.deepLinkCount} 个来源</p>
        <p>消息 ID　{receipt.providerMessageId ?? receipt.id}</p>
        {receipt.errorMessage && <p role="alert">{receipt.errorMessage}</p>}
        {receipt.rawMime && <a download={'Pagewise-' + receipt.digestDate + '.eml'}
          href={'data:message/rfc822;charset=utf-8,'+encodeURIComponent(receipt.rawMime)}>下载本地 .eml</a>}
        <iframe sandbox="allow-top-navigation-by-user-activation" title={receipt.subject}
          srcDoc={receipt.htmlBody.replace('<head>','<head><base target="_top">')}/>
      </details>)}
    </div>}
    {!history && d && settings && <div className="digest-columns">
      <article>
        <h3>{d.digestDate}</h3>
        <dl>
          {([['阅读页数',d.pagesReadCount],['专注分钟',d.validFocusMinutes],['离开分钟',d.afkPausedMinutes]] as const)
            .map(([name,n]) => <div key={name}><dt>{name}</dt><dd>{n}</dd></div>)}
        </dl>
        <p>复习 {d.reviewedFlashcardsCount} 张，其中新卡 {d.newFlashcardsCount} 张。</p>
        {([['攻克薄弱点',d.conqueredWeakSpots],['新增笔记',d.newTraceableNotes],['明日复习',d.tomorrowDueQueue]] as const)
          .map(([name,items]) => <section key={name}>
            <h4>{name} · {items.length}</h4>
            {!items.length && <small>暂无记录</small>}
            {items.map(item => <a key={item.id} href={item.deepLink} onClick={e => {
              if (!onNavigateDeepLink || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
              const params = new URL(e.currentTarget.href).searchParams;
              e.preventDefault();
              onNavigateDeepLink(params.get('document')!,Number(params.get('page')),params.get('discussion') ?? undefined);
              onClose();
            }}>
              <strong>{item.title}</strong>
              <small>{item.detail}</small>
              <span>{item.course} · 第 {item.page} 页 <ArrowUpRight size={13}/></span>
            </a>)}
          </section>)}
      </article>
      <form onSubmit={e => { e.preventDefault(); void submit(false); }}>
        <fieldset disabled={busy}>
          <legend>投递设置</legend>
          <label>收件邮箱<input type="email" required value={settings.recipientEmail}
            onChange={e => setSettings({...settings,recipientEmail:e.target.value})}/></label>
          <label><input type="checkbox" checked={settings.enabled}
            onChange={e => setSettings({...settings,enabled:e.target.checked})}/> 每晚定时发送</label>
          <label>发送时间<select value={settings.sendHour} onChange={e => setSettings({...settings,sendHour:Number(e.target.value)})}>
            {Array.from({length:24},(_,n) => <option key={n} value={n}>{String(n).padStart(2,'0')}:00</option>)}
          </select></label>
          <label>时区<input required value={settings.timezone} onChange={e => setSettings({...settings,timezone:e.target.value})}/></label>
          <label>投递通道<select value={settings.gmailTransport}
            onChange={e => setSettings({...settings,gmailTransport:e.target.value as DigestSettings['gmailTransport']})}>
            {Object.entries(labels).filter(([key]) => key !== 'local_eml' || overview.local)
              .map(([key,title]) => <option key={key} value={key}>{title}</option>)}
          </select></label>
          <label>Gmail OAuth 访问令牌（可选）
            <input type="password" autoComplete="off" value={token} disabled={clear}
              placeholder={settings.hasGmailToken ? '已配置，留空保留' : '留空使用服务器配置'} onChange={e => setToken(e.target.value)}/>
          </label>
          {settings.hasGmailToken && <label><input type="checkbox" checked={clear} onChange={e => setClear(e.target.checked)}/> 移除个人令牌</label>}
          <button type="submit">保存设置</button>
          <small>{transport === 'local_eml' ? '仅生成本地邮件，不会发送到邮箱。' :
            transport ? '本次使用 ' + labels[transport] : '请先配置投递通道'}</small>
          <button type="button" className="digest-send" disabled={!transport}
            onClick={e => { if (e.currentTarget.form?.reportValidity()) void submit(true); }}>
            <Mail size={15}/>{busy ? '处理中…' : transport === 'local_eml' ? '立即生成本地邮件' : '立即生成并投递到 Gmail'}
          </button>
        </fieldset>
      </form>
    </div>}
  </dialog>;
}
