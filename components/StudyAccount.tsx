'use client';

import { useEffect, useId, useRef, useState } from 'react';
import './study-account.css';

type Account = {
  displayName: string | null;
  balance: number;
  totalEarned: number;
  today: { date: string; earned: number; dailyLimit: number };
  timezone: string;
  modelAccess: 'unrestricted';
  rules: { kind: string; label: string; credits: number; dailyLimit: number; earnedToday: boolean }[];
  ledger: { id: string; kind: string; label: string; credits: number; studyDate: string; createdAt: number; sourceId: string }[];
  ledgerLimit: number;
};

const number = new Intl.NumberFormat('zh-CN');
const studyDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });
const timestamp = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});

export default function StudyAccount({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  const titleId = useId(), descriptionId = useId(), rulesId = useId(), ledgerId = useId();
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/study/account', { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error(response.status === 401 ? '登录状态已失效，请重新登录后查看。' : '账户暂时无法读取，请重试。');
      const data: Account = await response.json();
      if (!controller.signal.aborted) setAccount(data);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '账户暂时无法读取，请重试。');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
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
    onKeyDown={event => {
      if (event.key !== 'Tab') return;
      const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) {
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    } }}>
    <header className="study-account__header">
      <div><h2 id={titleId}>{account?.displayName || '个人账户'}</h2><p id={descriptionId}>学习积分与明细</p></div>
      <button ref={closeButton} type="button" className="study-account__close" aria-label="关闭个人账户" onClick={() => onClose()}><span aria-hidden="true">×</span></button>
    </header>
    <div className="study-account__scroll">
      <div className="study-account__toolbar"><span>学习积分</span><button type="button" disabled={loading} onClick={() => void load()}>{loading ? '正在读取…' : '刷新记录'}</button></div>
      <p className="study-account__sr" role="status">{loading ? '正在读取账户和积分记录。' : account && !error ? '账户和积分记录已更新。' : ''}</p>
      {error && <div className="study-account__error" role="alert"><p>{error}</p>{account && <p>以下为上次读取的记录。</p>}<button type="button" onClick={() => void load()} disabled={loading}>重新读取</button></div>}
      {!account && loading && <p className="study-account__empty">正在读取此账户的学习积分…</p>}
      {account && <>
        <div aria-busy={loading}><section className="study-account__balance" aria-label="积分概览">
          <dl><div><dt>当前积分</dt><dd>{number.format(account.balance)}<span>分</span></dd></div>{account.totalEarned !== account.balance && <div className="study-account__lifetime"><dt>累计获得</dt><dd>{number.format(account.totalEarned)} 分</dd></div>}</dl>
          <div className="study-account__today"><span>今日已获得 <strong>{number.format(account.today.earned)} / {number.format(account.today.dailyLimit)}</strong> 分</span><time dateTime={account.today.date}>{account.today.date}</time></div>
          <p className="study-account__note">{account.modelAccess === 'unrestricted' && '积分不限制模型使用。'}每日额度按北京时间（UTC+8）00:00 重置。</p>
        </section>
        <section className="study-account__rules" aria-labelledby={rulesId}>
          <h3 id={rulesId}>积分如何获得</h3>
          <ul>{account.rules.map(rule => <li key={rule.kind}>
            <div><strong>{rule.label}</strong><p>每日最多 {rule.dailyLimit} 次 <span className={rule.earnedToday ? 'study-account__earned' : ''}>{rule.earnedToday ? '今日已获得' : '今日尚未获得'}</span></p></div>
            <span className="study-account__credit">+{number.format(rule.credits)}<small> 分</small></span>
          </li>)}</ul>
          <p className="study-account__note">登录、阅读、上传不计分；空白或未修改的笔记、未成功保存的操作不计分。</p>
        </section>
        <section className="study-account__ledger" aria-labelledby={ledgerId}>
          <div className="study-account__section-heading"><h3 id={ledgerId}>积分明细</h3><span>最近 {account.ledgerLimit} 笔</span></div>
          {account.ledger.length ? <ol>{account.ledger.map(entry => <li key={entry.id}>
            <div><strong>{entry.label}</strong><p><time dateTime={new Date(entry.createdAt).toISOString()}>{timestamp.format(entry.createdAt)} 入账</time>{studyDay.format(entry.createdAt) !== entry.studyDate && <span>（计分日 <time dateTime={entry.studyDate}>{entry.studyDate}</time>）</span>}</p></div>
            <span className="study-account__credit">{entry.credits > 0 ? '+' : ''}{number.format(entry.credits)}<small> 分</small></span>
          </li>)}</ol> : <div className="study-account__empty"><p>还没有积分记录</p><p>完成一次问答，或修改并保存非空笔记后，回来看看。</p></div>}
          <p className="study-account__note">明细时间均为北京时间；余额包含全部历史记录。</p>
        </section></div>
      </>}
    </div>
    <footer className="study-account__footer"><button type="button" onClick={() => onClose()}>返回学习</button></footer>
  </dialog>;
}
