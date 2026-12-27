'use client';

import { useLocale } from './LocaleProvider';
import { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { creditNumber, hasPricing, type Pricing } from './useStudyCredits';
import './study-account.css';

type ExpenseCall = {
  purpose: string;
  model: string;
  modelSource?: 'reported' | 'requested';
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  costUsd?: number;
  cachedTokens?: number;
  cacheWrite30mTokens?: number;
  cacheWrite12hTokens?: number;
  usagePricing?: {
    usd: number;
    tier: string;
    rateVersion: string;
    rates: { input: number; output: number; cached: number; write30m: number; write12h: number };
  };
  meteredCredits: number;
  chargeable: boolean;
};
type ExpenseDetail = {
  course?: string; documentId?: string; documentName?: string; threadId?: string;
  question?: string; model?: string; page?: number; source?: 'site';
  reason?: string;
  operation?: 'answer' | 'index'; calls?: ExpenseCall[]; creditsPerUsd?: number;
  meteredCredits?: number; cap?: number; sponsoredCredits?: number; creditsCharged?: number;
};

type LedgerEntry = {
  id: string; kind: string; label: string; credits: number; studyDate: string; createdAt: number; sourceId: string;
  detail?: ExpenseDetail | null;
};
type Account = {
  displayName: string | null;
  balance: number;
  availableBalance: number;
  totalEarned: number;
  totalSpent: number;
  pricing?: Pricing;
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

const callsByPurpose: Record<string, string> = { answer: '生成回答', retrieval: '检索项目记忆', index: '整理项目记忆' };
const usdNumber = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 17 });
const tierLabels: Record<string,string> = {default:'标准', fast:'Fast', ultrafast:'Ultrafast', flex:'Flex'};

function CallCharge({ call }: { call: ExpenseCall }) {
  const { t } = useLocale();
  const price=call.usagePricing;
  if(!price&&call.costUsd==null)return <p>{t("未回传费用，本次免计（0 分）")}</p>;
  const usd=price?.usd??call.costUsd??0;
  return <>
    <p>{price
      ? t('按实际用量结算 · {tier}档', { tier: t(tierLabels[price.tier] ?? price.tier) })
      : t('服务商回传费用')}
      {' · '}{t('US${usd} · 折合 {credits} 分', {
        usd: usdNumber.format(usd), credits: creditNumber.format(call.meteredCredits),
      })}
      {!call.chargeable && t(' · 本次免计（0 分）')}
    </p>
    {price&&<p>{t('费率参考（美元／百万 token） · 输入 {input} · 缓存读取 {cached} · 输出 {output}', {
      input: price.rates.input, cached: price.rates.cached, output: price.rates.output,
    })}
      {!!call.cacheWrite30mTokens && t(' · 30 分钟写入 {rate}', { rate: price.rates.write30m })}
      {!!call.cacheWrite12hTokens && t(' · 12 小时写入 {rate}', { rate: price.rates.write12h })}
      {' · '}{t('{version} 版', { version: price.rateVersion })}
    </p>}
  </>;
}

function ExpenseUsage({ entry }: { entry: LedgerEntry }) {
  const { t, locale } = useLocale();
  const tokenCount = (count?: number) => count == null ? t('未回传') : count.toLocaleString(locale);
  const detail = entry.detail;
  const charged = detail?.creditsCharged ?? Math.abs(entry.credits);
  return <div className="study-account__usage">
    <p><strong>{entry.kind === 'site_memory' || detail?.operation === 'index' ? t("记忆整理") : t("站点问答")}</strong>
      {t(" · 使用 ")}{creditNumber.format(charged)}{t(" 积分")}
    </p>
    <p>{detail?.meteredCredits != null && <>{t("计费调用合计 ")}{creditNumber.format(detail.meteredCredits)}{t(" 分")}</>}
      {detail?.sponsoredCredits != null && <>{t(" · 站点承担 ")}{creditNumber.format(detail.sponsoredCredits)}{t(" 分")}</>}
      {detail?.creditsPerUsd != null && <>{t(" · 每美元 ")}{creditNumber.format(detail.creditsPerUsd)}{t(" 分")}</>}
    </p>
    {detail?.calls?.length ? detail.calls.map((call, i) => <div className="study-account__call" key={i}>
      <p><strong>{t(callsByPurpose[call.purpose] ?? call.purpose)}</strong> · {call.model || t("型号未回传")}{call.modelSource === 'requested' && t("（请求型号）")}</p>
      <CallCharge call={call}/>
      <p>{t('Token 用量 · 输入 {input} · 输出 {output} · 合计 {total}', {
        input: tokenCount(call.inputTokens), output: tokenCount(call.outputTokens), total: tokenCount(call.totalTokens),
      })}
        {call.usagePricing&&call.cachedTokens!=null&&t(' · 缓存读取 {count}', { count: tokenCount(call.cachedTokens) })}
        {!!call.cacheWrite30mTokens&&t(' · 30 分钟写入 {rate}', { rate: tokenCount(call.cacheWrite30mTokens) })}
        {!!call.cacheWrite12hTokens&&t(' · 12 小时写入 {rate}', { rate: tokenCount(call.cacheWrite12hTokens) })}
      </p>
    </div>) : <p>{t("这笔记录未提供逐次调用的费用与用量。")}</p>}
  </div>;
}
const studyDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });

export function LedgerRow({ entry, timestamp, onClose }: {
  entry: LedgerEntry; timestamp: Intl.DateTimeFormat; onClose: () => void;
}) {
  const { t } = useLocale();
  const [expanded, setExpanded] = useState(false);
  const usageId = useId();
  const detail = entry.detail;
  const modelExpense = entry.kind === 'site_answer' || entry.kind === 'site_memory';
  const spent = entry.credits < 0 || modelExpense;
  const href = spent ? discussionLink(detail) : null;
  const title = modelExpense
    ? [entry.kind === 'site_memory' || detail?.operation === 'index' ? t('记忆整理') : t('回答'),
        detail?.documentName || detail?.course || detail?.question].filter(Boolean).join(' · ')
    : detail?.question || t(entry.label);

  return (
    <li>
      <div className="study-account__entry">
        <div className="study-account__entry-heading">
          <strong title={title}>{href ? <a href={href} onClick={onClose}>{title}</a> : title}</strong>
          <span className={spent ? 'study-account__debit' : 'study-account__credit'}>
            <span className="study-account__sr">{spent ? t('支出') : t('获得')}</span>
            {spent ? (entry.credits ? '−' : '') : '+'}{creditNumber.format(Math.abs(entry.credits))}<small>{t(' 分')}</small>
          </span>
          {modelExpense && (
            <button className="study-account__receipt" type="button" aria-expanded={expanded} aria-controls={usageId}
              onClick={() => setExpanded(!expanded)}>
              {t('查看用量')}<span className="study-account__sr"> · {title}</span>
            </button>
          )}
        </div>
        <div id={usageId} hidden={modelExpense && !expanded}>
          {modelExpense && detail?.question && <p>{detail.question}</p>}
          {(detail?.course || detail?.documentName) && (
            <p className="study-account__context">{[detail.course, detail.documentName].filter(Boolean).join(' / ')}</p>
          )}
          <p className="study-account__entry-meta">
            <time dateTime={new Date(entry.createdAt).toISOString()}>{timestamp.format(entry.createdAt)}</time>
            {detail?.model && <span>{detail.model}</span>}
            {studyDay.format(entry.createdAt) !== entry.studyDate && <span>{t('计分日 {0}', { 0: entry.studyDate })}</span>}
          </p>
          {detail?.reason && <p className="study-account__context">{t("调整原因 · {0}", { 0: detail.reason })}</p>}
          {modelExpense && <ExpenseUsage entry={entry} />}
        </div>
      </div>
    </li>
  );
}

export default function StudyAccount({ onClose, showAdmin = false }: {
  onClose: () => void; showAdmin?: boolean;
}) {
  const { t, locale } = useLocale();
  const timestamp = new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const ledgerHeading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const closingRef = useRef(false);
  const [closing, setClosing] = useState(false);
  const titleId = useId(), descriptionId = useId(), rulesId = useId(), ledgerId = useId(), pricingId = useId();
  const [account, setAccount] = useState<Account | null>(null);
  // Only successful navigation changes the cursor stack, so retry never skips records.
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retryCursors, setRetryCursors] = useState<(string | null)[]>([null]);

  function requestClose() {
    if (closingRef.current) return;
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      onClose();
      return;
    }
    closingRef.current = true;
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onClose();
    }, 130);
  }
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
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      request.current?.abort();
      element?.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  return <dialog ref={dialog} className="study-account" data-closing={closing || undefined} aria-labelledby={titleId} aria-describedby={descriptionId}
    onCancel={event => { event.preventDefault(); requestClose(); }}
    onClick={event => { if (event.target === event.currentTarget) {
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) requestClose();
    } }}>
    <header className="study-account__header">
      <div><h2 id={titleId}>{account?.displayName || t("个人账户")}</h2><p id={descriptionId}>{t("积分余额、收支与使用规则")}</p></div>
      <button ref={closeButton} type="button" className="study-account__close" aria-label={t("关闭个人账户")} onClick={requestClose}><X size={18} aria-hidden="true" /></button>
    </header>
    <div className="study-account__scroll">
      <nav className="study-account__auth" aria-label={t("账户操作")}>
        <a href="/login">{t("登录方式")}</a>
        {showAdmin && <a href="/admin/credits">{t("积分管理")}</a>}
        <form method="post" action="/api/auth/logout"><button type="submit">{t("退出登录")}</button></form>
      </nav>
      <div className="study-account__toolbar"><span>{t("学习积分")}</span><button type="button" disabled={loading} onClick={() => void load()}>{loading ? t("正在读取…") : t("刷新至最新")}</button></div>
      <p className="study-account__sr" role="status">{loading ? t("正在读取账户和积分记录。") : account && !error ? t("已显示第 {0} 页，{1} 笔记录。", { 0: cursors.length, 1: account.ledger.length }) : ''}</p>
      {error && <div className="study-account__error" role="alert"><p>{t(error)}</p>{account && <p>{t("未切换页面，以下仍为上次读取的第 {0} 页记录。", { 0: cursors.length })}</p>}<button type="button" onClick={() => void load(retryCursors, !!account)} disabled={loading}>{t("重试读取")}</button></div>}
      {!account && loading && <p className="study-account__empty">{t("正在读取此账户的学习积分…")}</p>}
      {account && <div aria-busy={loading}>
        <section className="study-account__balance" aria-label={t("积分概览")}>
          <dl><div><dt>{t("积分余额")}</dt><dd>{creditNumber.format(account.balance)}<span>{t("分")}</span></dd></div></dl>
          <dl className="study-account__totals"><div><dt>{t("累计获得")}</dt><dd>{creditNumber.format(account.totalEarned)}<span>{t("分")}</span></dd></div><div><dt>{t("累计支出")}</dt><dd>{creditNumber.format(account.totalSpent)}<span>{t("分")}</span></dd></div></dl>

          {account.availableBalance < account.balance && <p className="study-account__note">{t("可用 {0} 分，处理中暂占 {1} 分。", { 0: creditNumber.format(account.availableBalance), 1: creditNumber.format(account.balance - account.availableBalance) })}</p>}
          <div className="study-account__rewards">
            <div className="study-account__today"><span>{t("今日奖励 ")}<strong>{creditNumber.format(account.today.earned)} / {creditNumber.format(account.today.dailyLimit)}</strong>{t(" 分")}</span><time dateTime={account.today.date}>{account.today.date}</time></div>
            <div className="study-account__meter" role="progressbar" aria-label={t("每日奖励进度")}
              aria-valuenow={account.today.earned} aria-valuemax={account.today.dailyLimit}>
              <span style={{ width: `${100 * account.today.earned / account.today.dailyLimit}%` }} />
            </div>
            <p>{t("每日奖励按北京时间 00:00 刷新")}</p>
            <p>{hasPricing(account.pricing)
              ? t("按实际用量结算，单次问答最多 {answer} 积分，深度整理每批最多 {memory} 积分。", {
                answer:creditNumber.format(account.pricing.answerCap),memory:creditNumber.format(account.pricing.memoryCap),
              }) : t("当前额度说明暂不可用。")} {t("个人 API 不消耗站点额度。")}</p>
          </div>
          {account.availableBalance < 0.001 && <p className="study-account__low-balance">{t("积分不足以使用站点额度回答。可先获得学习奖励，或切换个人 API 继续学习。")}</p>}
        </section>
        <section className="study-account__ledger" aria-labelledby={ledgerId}>
          <div className="study-account__section-heading"><h3 id={ledgerId} ref={ledgerHeading} tabIndex={-1}>{t("收支明细")}</h3><span>{t("按时间倒序（本地时间）")}</span></div>
          {account.ledger.length ? <ol key={cursors[cursors.length - 1] || 'latest'}>
            {account.ledger.map(entry => <LedgerRow key={entry.id} entry={entry} timestamp={timestamp} onClose={requestClose} />)}
          </ol> : <div className="study-account__empty"><p>{cursors.length > 1 ? t("这一页没有记录") : t("还没有收支记录")}</p><p>{cursors.length > 1 ? t("返回上一页，或刷新至最新记录。") : t("参与讲义问答或整理笔记后，学习奖励会记录在这里。")}</p></div>}
          <nav className="study-account__pagination" aria-label={t("收支明细分页")}>
            <button type="button" disabled={loading || cursors.length === 1} onClick={() => void load(cursors.slice(0, -1), true)}>{t("上一页")}</button>
            <span>{t("第 {0} 页", { 0: cursors.length })}</span>
            <button type="button" disabled={loading || !account.nextCursor} onClick={() => { if (account.nextCursor) void load([...cursors, account.nextCursor], true); }}>{t("下一页")}</button>
          </nav>
          {!account.nextCursor && account.ledger.length > 0 && <p className="study-account__note">{t("已到最早一笔记录。")}</p>}
        </section>
        <details className="study-account__disclosure">
          <summary id={pricingId}>{t("积分使用规则")}</summary>
          <div className="study-account__disclosure-body" aria-labelledby={pricingId}>
            {hasPricing(account.pricing) ? <p>{t("按实际用量结算（每 1 美元折合 {0} 积分），单次问答最多 {1} 积分，深度整理每批最多 {2} 积分。", { 0: creditNumber.format(account.pricing.creditsPerUsd), 1: creditNumber.format(account.pricing.answerCap), 2: creditNumber.format(account.pricing.memoryCap) })}</p> : <p>{t("当前额度说明暂不可用。")}</p>}
            <p>{t("按实际用量结算，超出预估部分由平台承担。")}</p>
            <p>{t("使用个人 API 时不消耗站内额度。")}</p>
          </div>
        </details>
        <details className="study-account__disclosure">
          <summary id={rulesId}>{t("免费获得积分")}</summary>
          <div className="study-account__disclosure-body" aria-labelledby={rulesId}>
            <ul className="study-account__reward-list">{account.rules.map(rule => <li key={rule.kind}>
              <div><strong>{t(rule.label)}</strong><p>{t("每日最多 {0} 次 · {1}", { 0: rule.dailyLimit, 1: rule.earnedToday ? t('今日已获得') : t('今日尚未获得') })}</p></div>
              <span className="study-account__credit">+{creditNumber.format(rule.credits)}<small>{t(" 分")}</small></span>
            </li>)}</ul>
            <p className="study-account__note">{t("每个账户一次性获赠 200 分。每日奖励按北京时间 00:00 重置。")}</p>
            <p className="study-account__note">{t("空白或未修改的笔记不计入奖励。")}</p>
          </div>
        </details>
      </div>}
    </div>
    <footer className="study-account__footer"><button type="button" onClick={requestClose}>{t("返回学习")}</button></footer>
  </dialog>;
}
