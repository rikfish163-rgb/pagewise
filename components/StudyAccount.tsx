'use client';

import { useEffect, useId, useRef, useState } from 'react';
import './study-account.css';

type LedgerEntry = {
  id: string; kind: string; label: string; credits: number; studyDate: string; createdAt: number; sourceId: string;
  detail?: { course?: string; documentId?: string; documentName?: string; threadId?: string; question?: string; model?: string; page?: number; source?: 'site' } | null;
};
type Account = {
  displayName: string | null;
  balance: number;
  availableBalance: number;
  totalEarned: number;
  totalSpent: number;
  siteQuestionCost: number;
  today: { date: string; earned: number; dailyLimit: number };
  timezone: string;
  rules: { kind: string; label: string; credits: number; dailyLimit: number; earnedToday: boolean }[];
  ledger: LedgerEntry[];
  nextCursor?: string;
};

function discussionLink(detail: LedgerEntry['detail']) {
  if (!detail?.documentId || !detail.threadId) return null;
  const query = new URLSearchParams({ document: detail.documentId, discussion: detail.threadId });
  if (detail.page && Number.isSafeInteger(detail.page) && detail.page > 0) query.set('page', String(detail.page));
  return `/?${query}#reader`;
}

const number = new Intl.NumberFormat('zh-CN');
const studyDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });
const timestamp = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});

export default function StudyAccount({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const ledgerHeading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);
  const titleId = useId(), descriptionId = useId(), rulesId = useId(), ledgerId = useId(), pricingId = useId();
  const [account, setAccount] = useState<Account | null>(null);
  // Only successful navigation changes the cursor stack, so retry never skips records.
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retryCursors, setRetryCursors] = useState<(string | null)[]>([null]);

  async function load(target: (string | null)[] = [null], focusLedger = false) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const timeout = window.setTimeout(() => controller.abort('timeout'), 20000);
    setLoading(true); setError(''); setRetryCursors(target);
    try {
      const cursor = target[target.length - 1];
      const response = await fetch(`/api/study/account${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, {
        credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
      });
      if (!response.ok) throw new Error(response.status === 401 ? '登录状态已失效，请重新登录后查看。' : '账户暂时无法读取，请重试。');
      const data: Account = await response.json();
      if (!controller.signal.aborted) {
        setAccount(data); setCursors(target);
        if (focusLedger) window.requestAnimationFrame(() => {
          if (controller.signal.aborted) return;
          ledgerHeading.current?.focus({ preventScroll: true });
          ledgerHeading.current?.scrollIntoView({ block: 'start' });
        });
      }
    } catch (reason) {
      if (request.current === controller && (!controller.signal.aborted || controller.signal.reason === 'timeout')) {
        setError(controller.signal.reason === 'timeout' ? '读取超时，请检查网络后重试。' : reason instanceof Error ? reason.message : '账户暂时无法读取，请重试。');
      }
    } finally {
      window.clearTimeout(timeout);
      if (request.current === controller && (!controller.signal.aborted || controller.signal.reason === 'timeout')) setLoading(false);
    }
  }

  useEffect(() => {
    const element = dialog.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    element?.showModal();
    closeButton.current?.focus();
    document.body.style.overflow = 'hidden';
    const initialLoad = window.setTimeout(() => void load(), 0);
    return () => {
      window.clearTimeout(initialLoad);
      request.current?.abort();
      element?.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  return <dialog ref={dialog} className="study-account" aria-labelledby={titleId} aria-describedby={descriptionId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) {
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    } }}>
    <header className="study-account__header">
      <div><h2 id={titleId}>{account?.displayName || '个人账户'}</h2><p id={descriptionId}>积分余额、收支与使用规则</p></div>
      <button ref={closeButton} type="button" className="study-account__close" aria-label="关闭个人账户" onClick={onClose}><span aria-hidden="true">×</span></button>
    </header>
    <div className="study-account__scroll">
      <div className="study-account__toolbar"><span>学习积分</span><button type="button" disabled={loading} onClick={() => void load()}>{loading ? '正在读取…' : '刷新至最新'}</button></div>
      <p className="study-account__sr" role="status">{loading ? '正在读取账户和积分记录。' : account && !error ? `已显示第 ${cursors.length} 页，${account.ledger.length} 笔记录。` : ''}</p>
      {error && <div className="study-account__error" role="alert"><p>{error}</p>{account && <p>未切换页面，以下仍为上次读取的第 {cursors.length} 页记录。</p>}<button type="button" onClick={() => void load(retryCursors, !!account)} disabled={loading}>重试读取</button></div>}
      {!account && loading && <p className="study-account__empty">正在读取此账户的学习积分…</p>}
      {account && <div aria-busy={loading}>
        <section className="study-account__balance" aria-label="积分概览">
          <dl><div><dt>积分余额</dt><dd>{number.format(account.balance)}<span>分</span></dd></div></dl>
          <dl className="study-account__totals"><div><dt>累计获得</dt><dd>{number.format(account.totalEarned)}<span>分</span></dd></div><div><dt>累计支出</dt><dd>{number.format(account.totalSpent)}<span>分</span></dd></div></dl>

          {account.availableBalance < account.balance && <p className="study-account__note">可用 {number.format(account.availableBalance)} 分，回答处理中暂占 {number.format(account.balance - account.availableBalance)} 分。</p>}
          {(account.availableBalance ?? account.balance) < account.siteQuestionCost && <p className="study-account__low-balance">积分不足以使用站点额度回答。可先获得学习奖励，或切换个人 API、Magpie、本地模型等来源继续学习。</p>}
        </section>
        <section className="study-account__ledger" aria-labelledby={ledgerId}>
          <div className="study-account__section-heading"><h3 id={ledgerId} ref={ledgerHeading} tabIndex={-1}>收支明细</h3><span>北京时间 · 新到旧</span></div>
          {account.ledger.length ? <ol key={cursors[cursors.length - 1] || 'latest'}>{account.ledger.map(entry => {
            const spent = entry.credits < 0;
            const detail = entry.detail;
            const href = spent ? discussionLink(detail) : null;
            return <li key={entry.id}>
              <div className="study-account__entry">
                <div className="study-account__entry-heading"><strong>{href ? <a href={href} onClick={onClose}>{detail?.question || entry.label}</a> : detail?.question || entry.label}</strong><span className={spent ? 'study-account__debit' : 'study-account__credit'}><span className="study-account__sr">{spent ? '支出' : '获得'}</span>{spent ? '−' : '+'}{number.format(Math.abs(entry.credits))}<small> 分</small></span></div>
                {(detail?.course || detail?.documentName) && <p className="study-account__context">{[detail.course, detail.documentName].filter(Boolean).join(' / ')}</p>}
                <p className="study-account__entry-meta"><time dateTime={new Date(entry.createdAt).toISOString()}>{timestamp.format(entry.createdAt)}</time>{detail?.model && <span>{detail.model}</span>}{studyDay.format(entry.createdAt) !== entry.studyDate && <span>计分日 {entry.studyDate}</span>}</p>
              </div>
            </li>;
          })}</ol> : <div className="study-account__empty"><p>{cursors.length > 1 ? '这一页没有记录' : '还没有收支记录'}</p><p>{cursors.length > 1 ? '返回上一页，或刷新至最新记录。' : '完成问答或修改并保存非空笔记后，可在这里查看学习奖励。'}</p></div>}
          <nav className="study-account__pagination" aria-label="收支明细分页">
            <button type="button" disabled={loading || cursors.length === 1} onClick={() => void load(cursors.slice(0, -1), true)}>上一页</button>
            <span>第 {cursors.length} 页</span>
            <button type="button" disabled={loading || !account.nextCursor} onClick={() => { if (account.nextCursor) void load([...cursors, account.nextCursor], true); }}>下一页</button>
          </nav>
          {!account.nextCursor && account.ledger.length > 0 && <p className="study-account__note">已到最早一笔记录。</p>}
        </section>
        <details className="study-account__disclosure">
          <summary id={pricingId}>积分使用规则</summary>
          <div className="study-account__disclosure-body" aria-labelledby={pricingId}>
            <p>站点额度回答每次 {number.format(account.siteQuestionCost)} 分，成功保存后扣除；同一请求重试不重复扣分。</p>
            <p>个人 API、Magpie、本地模型与记忆来源不扣本站积分。个人 API 或 Magpie 对应的服务商可能另行收费。</p>
          </div>
        </details>
        <details className="study-account__disclosure">
          <summary id={rulesId}>免费获得积分</summary>
          <div className="study-account__disclosure-body" aria-labelledby={rulesId}>
            <div className="study-account__today"><span>今日奖励 <strong>{number.format(account.today.earned)} / {number.format(account.today.dailyLimit)}</strong> 分</span><time dateTime={account.today.date}>{account.today.date}</time></div>
            <ul className="study-account__reward-list">{account.rules.map(rule => <li key={rule.kind}>
              <div><strong>{rule.label}</strong><p>每日最多 {rule.dailyLimit} 次 · {rule.earnedToday ? '今日已获得' : '今日尚未获得'}</p></div>
              <span className="study-account__credit">+{number.format(rule.credits)}<small> 分</small></span>
            </li>)}</ul>
            <p className="study-account__note">每个账户一次性获赠 10 分。每日奖励按北京时间 00:00 重置。</p>
            <p className="study-account__note">阅读、上传、空白或未修改的笔记不计分。</p>
          </div>
        </details>
      </div>}
    </div>
    <footer className="study-account__footer"><button type="button" onClick={onClose}>返回学习</button></footer>
  </dialog>;
}
