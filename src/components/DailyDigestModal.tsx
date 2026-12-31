'use client';

import { useLocale } from './LocaleProvider';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { ArrowLeft, ArrowUpRight, BookOpen, Copy, History, Mail, Settings, Sparkles, X } from 'lucide-react';
import {
  buildDigestReflection,
  digestMarkdown,
  digestSections,
  type DigestDelivery,
  type DigestSettings,
  type DigestTransport,
  type StudyDigest,
  type StudyDigestItem,
} from '../lib/daily-digest';
import { buildAutoPilotFlowPlan } from '../lib/auto-pilot-flow';
import { parseWorkspaceRoute } from '../lib/workspace-route';
import { subscribeClientClock } from '../lib/dev-clock';
import type { FlowLaunchRequest, MemoryInsightsResponse } from '../lib/v4-memory-contract';
import GrowthConstellationHero from './GrowthConstellationHero';
import MarkdownAnswer from './MarkdownAnswer';
import './daily-digest.css';

export type DailyDigestModalProps = {
  open?: boolean;
  onClose: () => void;
  onNavigateDeepLink?: (docId: string, page: number, threadId?: string, highlightId?: string) => void;
  insights?: MemoryInsightsResponse | null;
  onLaunchFlow?: (req: FlowLaunchRequest) => void;
};

type Overview = {
  settings: DigestSettings;
  digest: StudyDigest;
  deliveries: DigestDelivery[];
  local: boolean;
  resend: boolean;
};

type DrawerView = 'preview' | 'settings' | 'history';

const TRANSPORT_ORDER: DigestTransport[] = ['auto', 'gmail_api', 'resend', 'local_eml'];
const status = { sent: '已发送', failed: '发送失败', queued: '等待发送' };
const HAS_MATH_RE = /(?<!\\)\$|\\\(|\\\[/;
const COUNT_UP_DURATION_MS = 480;
const EXIT_DURATION_MS = 120;
const PANEL_ENTER_TRANSITION = { duration: 0.16, ease: [0.22, 1, 0.36, 1] as const };
const PANEL_EXIT_TRANSITION = { duration: 0.12, ease: [0.4, 0, 1, 1] as const };

function renderTransportLabel(kind: DigestTransport, locale: string, t: (key: string) => string): string {
  if (kind === 'auto') return t('自动选择');
  if (kind === 'gmail_api') return t('Gmail 邮箱');
  if (kind === 'resend') return locale === 'en' ? 'System delivery' : '系统代发';
  return t('导出本地提醒邮件 (.eml)');
}

async function digestRequest<T>(suffix = '', body?: object, signal?: AbortSignal) {
  const response = await fetch('/api/study/digest' + suffix, {
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const result = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(result.error || '无法获取日报');
  return result;
}

/**
 * SSR-safe 480ms tabular-nums count-up.
 * Renders the exact target value on SSR & initial hydration (zero mismatch),
 * and animates smoothly on the client via requestAnimationFrame unless reduced motion is requested.
 */
function CountUpValue({ value }: { value: number }) {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef<number | null>(null);

  useEffect(() => {
    const startVal = fromRef.current ?? 0;
    fromRef.current = value;
    if (
      typeof window === 'undefined' ||
      value === startVal ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      const raf = window.requestAnimationFrame(() => setDisplay(value));
      return () => window.cancelAnimationFrame(raf);
    }

    let frameId = 0;
    let startTime = 0;
    const step = (ts: number) => {
      if (!startTime) startTime = ts;
      const progress = Math.min(1, (ts - startTime) / COUNT_UP_DURATION_MS);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(startVal + (value - startVal) * eased);
      setDisplay(next);
      if (progress < 1) {
        frameId = window.requestAnimationFrame(step);
      }
    };
    frameId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frameId);
  }, [value]);

  return <>{display}</>;
}

export default function DailyDigestModal({ open = true, ...props }: DailyDigestModalProps) {
  return open ? <DigestDialog {...props} /> : null;
}

function DigestPreview({ html, subject }: { html: string; subject: string }) {
  const [preview, setPreview] = useState('');
  useEffect(() => {
    let current = true;
    void import('dompurify').then(({ default: purifier }) => {
      const safe = purifier.sanitize(html, {
        ALLOWED_TAGS: ['div', 'h1', 'h2', 'h3', 'p', 'strong', 'span', 'a', 'table', 'tbody', 'tr', 'td', 'br'],
        ALLOWED_ATTR: ['href', 'style', 'role'],
      });
      if (current) setPreview(safe);
    });
    return () => {
      current = false;
    };
  }, [html]);
  return (
    <iframe
      title={subject}
      sandbox="allow-top-navigation-by-user-activation"
      srcDoc={`<!doctype html><meta charset="utf-8"><base target="_top"><body>${preview}</body>`}
    />
  );
}

function DigestDialog({
  onClose,
  onNavigateDeepLink,
  insights,
  onLaunchFlow,
}: DailyDigestModalProps) {
  const { t, locale } = useLocale();
  const reducedMotion = useReducedMotion();
  const dialog = useRef<HTMLDialogElement>(null);
  const scrollPane = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  const [closing, setClosing] = useState(false);
  const [overview, setOverview] = useState<Overview>();
  const [view, setView] = useState<DrawerView>('preview');
  const [settings, setSettings] = useState<DigestSettings>();
  const [token, setToken] = useState('');
  const [clear, setClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0);

  const requestClose = useCallback((after?: () => void) => {
    if (closing) return;
    const prefersReduced =
      reducedMotion ||
      (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (prefersReduced) {
      after?.();
      onClose();
      return;
    }
    setClosing(true);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      after?.();
      onClose();
    }, EXIT_DURATION_MS);
  }, [closing, onClose, reducedMotion]);

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const unsubscribe = subscribeClientClock(() => setRevision((n) => n + 1));
    return () => {
      if (closeTimer.current !== null) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
      node.close();
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (scrollPane.current) scrollPane.current.scrollTop = 0;
  }, [view]);

  useEffect(() => {
    const controller = new AbortController();
    digestRequest<Overview>('', undefined, controller.signal)
      .then((result) => {
        setOverview(result);
        setLoadFailed(false);
        setSettings((s) => s ?? result.settings);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoadFailed(true);
          setError('日报读取失败，请重试');
        }
      });
    return () => controller.abort();
  }, [revision]);

  async function submit(send: boolean) {
    if (busy || !settings) return;
    setBusy(true);
    setMessage('');
    setError('');
    setLoadFailed(false);
    try {
      const saved = await digestRequest<{ settings: DigestSettings }>('/settings', {
        ...settings,
        gmailOAuth: clear ? null : token.trim() ? { accessToken: token.trim() } : undefined,
      });
      setSettings(saved.settings);
      setToken('');
      setClear(false);
      if (send) {
        const { delivery } = await digestRequest<{ delivery: DigestDelivery }>('/send', {});
        setMessage(
          delivery.transport === 'local_eml'
            ? (locale === 'en' ? 'Generated local email file (.eml).' : '已生成本地邮件文件 (.eml)。')
            : t('{provider} 已接收邮件', { provider: renderTransportLabel(delivery.transport, locale, t) }),
        );
        setView('history');
      } else {
        setMessage('日报设置已保存');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存或发送失败');
    } finally {
      setRevision((n) => n + 1);
      setBusy(false);
    }
  }

  const d = overview?.digest;

  const warmupPlan = useMemo(() => {
    if (!insights) return null;
    const plan = buildAutoPilotFlowPlan({
      insights,
      flashcards: [],
      budgetMinutes: 3,
      courseScope: insights.course ?? null,
    });
    return plan.steps.length > 0 ? plan : null;
  }, [insights]);
  const warmupLaunchRequest = useMemo(() => {
    if (!warmupPlan) return null;
    const topicKeys = [...new Set(warmupPlan.steps.map(step => step.topicKey).filter((key): key is string => Boolean(key)))];
    return {
      course: insights?.course ?? null,
      budgetMinutes: 3 as const,
      ...(topicKeys.length > 0 ? { topicKeys } : {}),
      ...(warmupPlan.steps[0]?.id ? { entryStepId: warmupPlan.steps[0].id } : {}),
    };
  }, [insights?.course, warmupPlan]);
  const lastLectureItem = useMemo(() => {
    if (!d) return undefined;
    const sourceItems = [
      ...d.weakSpots,
      ...d.conqueredWeakSpots,
      ...d.newTraceableNotes,
      ...d.tomorrowDueQueue,
    ].filter(item => item.deepLink);
    return sourceItems[sourceItems.length - 1];
  }, [d]);

  const nonEmptySections = useMemo(
    () => (d ? digestSections(d).filter(([, items]) => items.length > 0) : []),
    [d],
  );

  function openItemDeepLink(item: StudyDigestItem) {
    if (!onNavigateDeepLink) return;
    const route = parseWorkspaceRoute(new URL(item.deepLink, window.location.origin).search);
    if (!route.document || !route.page) return;
    requestClose(() => onNavigateDeepLink(route.document!, route.page!, route.discussion, route.highlight));
  }

  async function copyMarkdown() {
    if (!d) return;
    setMessage('');
    setError('');
    setLoadFailed(false);
    try {
      await navigator.clipboard.writeText(digestMarkdown(d));
      setMessage(locale === 'en' ? 'Copied Markdown with source links' : '已复制 Markdown，含原页链接');
    } catch {
      setError(
        locale === 'en'
          ? 'Could not copy. Allow clipboard access and try again.'
          : '无法复制，请允许浏览器访问剪贴板后重试',
      );
    }
  }

  const transport =
    settings?.gmailTransport === 'auto'
      ? token || (settings.hasGmailToken && !clear)
        ? 'gmail_api'
        : overview?.resend
          ? 'resend'
          : overview?.local
            ? 'local_eml'
            : undefined
      : settings?.gmailTransport;
  const isLocalEml = transport === 'local_eml';
  const isExplicitLocalEml = settings?.gmailTransport === 'local_eml';
  const gmailField = settings && (
    <>
      <label>
        {t('Gmail 授权令牌（选填）')}
        <input
          type="password"
          autoComplete="off"
          value={token}
          disabled={clear}
          placeholder={settings.hasGmailToken ? t('已配置，留空保留') : t('留空使用服务器配置')}
          onChange={(e) => setToken(e.target.value)}
        />
      </label>
      {settings.hasGmailToken && (
        <label className="digest-check">
          <input type="checkbox" checked={clear} onChange={(e) => setClear(e.target.checked)} />
          {t('移除个人令牌')}
        </label>
      )}
    </>
  );

  const reflection = d ? buildDigestReflection(d) : null;
  const enPlural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const reflectionText = reflection
    ? reflection.kind === 'conquered'
      ? locale === 'en'
        ? `Steady progress today: ${enPlural(reflection.pages, 'page', 'pages')} read, ${reflection.minutes} min focused, and ${enPlural(reflection.conquered, 'weak spot', 'weak spots')} conquered.`
        : t('今天稳步推进 {pages} 页、专注 {minutes} 分钟，并点亮了 {conquered} 个已攻克难点。', {
            pages: reflection.pages,
            minutes: reflection.minutes,
            conquered: reflection.conquered,
          })
      : reflection.kind === 'steady'
        ? locale === 'en'
          ? `Consistent rhythm today: ${enPlural(reflection.pages, 'page', 'pages')} read, ${reflection.minutes} min focused, and ${enPlural(reflection.flashcards, 'flashcard', 'flashcards')} reviewed.`
          : t('今天保持了稳定节奏：阅读 {pages} 页、专注 {minutes} 分钟，复习 {flashcards} 张闪卡。', {
              pages: reflection.pages,
              minutes: reflection.minutes,
              flashcards: reflection.flashcards,
            })
        : reflection.kind === 'light'
          ? reflection.notes > 0
            ? locale === 'en'
              ? `Light progress today with ${enPlural(reflection.pages, 'page', 'pages')} and ${enPlural(reflection.notes, 'new note', 'new notes')}—every small step counts.`
              : t('今天轻度推进了 {pages} 页与 {notes} 条新笔记，小步向前也算数。', {
                  pages: reflection.pages,
                  notes: reflection.notes,
                })
            : locale === 'en'
              ? `Light progress today: ${enPlural(reflection.pages, 'page', 'pages')} read—every small step counts.`
              : t('今天轻度推进了 {pages} 页，小步向前也算数。', {
                  pages: reflection.pages,
                })
          : d?.focusByCourse.some(f => f.activeSeconds > 0)
            ? locale === 'en'
              ? 'Focus activity is underway today. Keep reading or reviewing to light up more cards.'
              : '今天已开启专注记录，继续推进讲义或复习即可点亮更多卡片。'
            : t('今天还没有留下学习轨迹，随时可以从一页讲义或 3 分钟轻托管开始。')
    : '';

  return (
    <dialog
      ref={dialog}
      className="digest-dialog"
      data-closing={closing ? 'true' : undefined}
      aria-labelledby="digest-title"
      onCancel={(e) => {
        e.preventDefault();
        requestClose();
      }}
    >
      <header className="digest-header">
        <div className="digest-heading-group">
          <h2 id="digest-title">{t('今日成长')}</h2>
          {d && (
            <time className="digest-date-pill" dateTime={d.digestDate}>
              {d.digestDate}
            </time>
          )}
        </div>
        <div className="digest-header-actions">
          {d && view === 'preview' && (
            <button
              type="button"
              className="digest-copy-btn"
              aria-label={t('复制 Markdown')}
              title={t('复制 Markdown')}
              onClick={copyMarkdown}
            >
              <Copy size={14} aria-hidden="true" />
              <span>{t('复制 Markdown')}</span>
            </button>
          )}
          <button
            type="button"
            aria-pressed={view === 'history'}
            aria-label={t('发送记录')}
            title={t('发送记录')}
            onClick={() => setView((prev) => (prev === 'history' ? 'preview' : 'history'))}
          >
            <History size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-pressed={view === 'settings'}
            aria-label={t('发送设置')}
            title={t('发送设置')}
            onClick={() => setView((prev) => (prev === 'settings' ? 'preview' : 'settings'))}
          >
            <Settings size={16} aria-hidden="true" />
          </button>
          <button type="button" aria-label={t('关闭')} title={t('关闭')} onClick={() => requestClose()}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </header>

      {error && (
        <p className="digest-banner" role="alert">
          {t(error)}
          {loadFailed && (
            <>
              {' '}
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setLoadFailed(false);
                  setRevision((n) => n + 1);
                }}
              >
                {t('刷新')}
              </button>
            </>
          )}
        </p>
      )}
      {message && (
        <p className="digest-banner" role="status">
          {t(message)}
        </p>
      )}
      {!overview && !error && (
        <p className="digest-banner" role="status">
          {t('正在汇总学习记录…')}
        </p>
      )}

      <div ref={scrollPane} className="digest-scroll">
        <AnimatePresence mode="wait" initial={false}>
          {view === 'history' && overview && (
            <m.div
              key="history"
              className="digest-drawer-panel digest-history"
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0, transition: reducedMotion ? { duration: 0 } : PANEL_ENTER_TRANSITION }}
              exit={reducedMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -3, transition: PANEL_EXIT_TRANSITION }}
            >
          <div className="digest-drawer-top">
            <h3>{t('发送记录')}</h3>
            <button type="button" className="digest-back-btn" onClick={() => setView('preview')}>
              <ArrowLeft size={14} aria-hidden="true" />
              <span>{t('返回星图日报')}</span>
            </button>
          </div>
          {!overview.deliveries.length && (
            <div className="digest-history-empty">
              <span className="digest-history-empty-badge" aria-hidden="true">
                <Mail size={18} />
              </span>
              <p className="digest-muted-copy">{t('还没有发送记录。')}</p>
              <button type="button" className="digest-history-cta" onClick={() => setView('settings')}>
                <Settings size={14} aria-hidden="true" />
                <span>{t('发送设置')}</span>
              </button>
            </div>
          )}
          {overview.deliveries.map((receipt, i) => (
            <details key={receipt.id} open={i === 0}>
              <summary>
                {receipt.digestDate}{' '}
                <b>{renderTransportLabel(receipt.transport, locale, t)}</b>{' '}
                {t(
                  receipt.transport === 'local_eml' && receipt.status === 'sent'
                    ? '已导出 (.eml)'
                    : status[receipt.status],
                )}
              </summary>
              <p>
                {receipt.recipientEmail} · {new Date(receipt.sentAt).toLocaleString()} ·{' '}
                {t('{count} 个来源', { count: receipt.deepLinkCount })}
              </p>
              <p>
                {t('邮件编号')} {receipt.providerMessageId ?? receipt.id}
              </p>
              {receipt.errorMessage && <p role="alert">{t(receipt.errorMessage)}</p>}
              {receipt.rawMime && (
                <a
                  download={'Pagewise-' + receipt.digestDate + '.eml'}
                  href={'data:message/rfc822;charset=utf-8,' + encodeURIComponent(receipt.rawMime)}
                >
                  {t('下载邮件文件 (.eml)')}
                </a>
              )}
              <DigestPreview html={receipt.htmlBody} subject={receipt.subject} />
            </details>
          ))}
            </m.div>
          )}

          {view === 'settings' && overview && settings && (
            <m.div
              key="settings"
              className="digest-drawer-panel"
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0, transition: reducedMotion ? { duration: 0 } : PANEL_ENTER_TRANSITION }}
              exit={reducedMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -3, transition: PANEL_EXIT_TRANSITION }}
            >
          <div className="digest-drawer-top">
            <h3>{t('发送设置')}</h3>
            <button type="button" className="digest-back-btn" onClick={() => setView('preview')}>
              <ArrowLeft size={14} aria-hidden="true" />
              <span>{t('返回星图日报')}</span>
            </button>
          </div>
          <form
            className="digest-settings-form"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(false);
            }}
          >
            <fieldset disabled={busy}>
              <legend>{t('邮件与定时提醒')}</legend>
              <label>
                {t('发送方式')}
                <select
                  value={settings.gmailTransport}
                  onChange={(e) =>
                    setSettings({ ...settings, gmailTransport: e.target.value as DigestSettings['gmailTransport'] })
                  }
                >
                  {TRANSPORT_ORDER.filter((key) => key !== 'local_eml' || overview.local).map((key) => (
                    <option key={key} value={key}>
                      {renderTransportLabel(key, locale, t)}
                    </option>
                  ))}
                </select>
              </label>
              {isLocalEml && (
                <p className="digest-local-note" role="note">
                  {isExplicitLocalEml
                    ? t('将生成可离线保存的 .eml 邮件文件。')
                    : t('当前未配置在线发信通道，手动发送将导出 .eml 文件；下方定时设置会在启用邮箱通道后自动生效。')}
                </p>
              )}
              <label>
                {t('收件邮箱')}
                <input
                  type="email"
                  required
                  value={settings.recipientEmail}
                  placeholder="student@example.org"
                  onChange={(e) => setSettings({ ...settings, recipientEmail: e.target.value })}
                />
              </label>
              {!isExplicitLocalEml && (
                <>
                  <label className="digest-check">
                    <input
                      type="checkbox"
                      checked={settings.enabled}
                      onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
                    />
                    {t('每天定时发送')}
                  </label>
                  <label>
                    {t('发送时间')}
                    <select
                      value={settings.sendHour}
                      onChange={(e) => setSettings({ ...settings, sendHour: Number(e.target.value) })}
                    >
                      {Array.from({ length: 24 }, (_, n) => (
                        <option key={n} value={n}>
                          {String(n).padStart(2, '0')}:00
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              <label>
                {t('时区')}
                <input
                  required
                  value={settings.timezone}
                  onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
                />
              </label>
              <details className="digest-gmail-fold">
                <summary>{t('高级设置 · Gmail')}</summary>
                <div className="digest-gmail-fold-body">{gmailField}</div>
              </details>
              <div className="digest-form-actions">
                <button type="submit">{t('保存设置')}</button>
                <button
                  type="button"
                  className={isLocalEml ? 'digest-export' : 'digest-send'}
                  disabled={!transport}
                  onClick={(e) => {
                    if (e.currentTarget.form?.reportValidity()) void submit(true);
                  }}
                >
                  <Mail size={15} />
                  {busy
                    ? t('处理中…')
                    : isLocalEml
                      ? t('导出本地提醒邮件 (.eml)')
                      : t('立即生成并发送')}
                </button>
              </div>
              {!isLocalEml && (
                <small>
                  {transport
                    ? t('本次使用 {provider}', { provider: renderTransportLabel(transport, locale, t) })
                    : t('请先选择发送方式')}
                </small>
              )}
            </fieldset>
          </form>
            </m.div>
          )}

          {view === 'preview' && d && (
            <m.article
              key="preview"
              className="digest-ritual-body"
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0, transition: reducedMotion ? { duration: 0 } : PANEL_ENTER_TRANSITION }}
              exit={reducedMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -3, transition: PANEL_EXIT_TRANSITION }}
            >
          <GrowthConstellationHero
            focusByCourse={d.focusByCourse}
            pagesReadCount={d.pagesReadCount}
            validFocusMinutes={d.validFocusMinutes}
            conqueredWeakSpots={d.conqueredWeakSpots}
            newTraceableNotes={d.newTraceableNotes}
            weakSpots={d.weakSpots}
            onSelectItem={onNavigateDeepLink ? openItemDeepLink : undefined}
          />

          <p className="digest-reflection">{reflectionText}</p>

          <dl className="digest-metrics">
            <div>
              <dt>{t('阅读页数')}</dt>
              <dd>
                <CountUpValue value={d.pagesReadCount} />
              </dd>
            </div>
            <div>
              <dt>{t('有效专注（分）')}</dt>
              <dd>
                <CountUpValue value={d.validFocusMinutes} />
              </dd>
            </div>
            <div>
              <dt>{t('闪卡复习')}</dt>
              <dd>
                <CountUpValue value={d.reviewedFlashcardsCount} />
              </dd>
            </div>
            <div>
              <dt>{t('已攻克难点')}</dt>
              <dd className={d.conqueredWeakSpots.length > 0 ? 'digest-metric-aurora' : undefined}>
                <CountUpValue value={d.conqueredWeakSpots.length} />
              </dd>
            </div>
          </dl>

          {d.focusByCourse.length > 0 && (
            <div className="digest-course-chips" aria-label={t('课程专注分布')}>
              {d.focusByCourse.map(({ course, activeSeconds }) => (
                <span key={course || '__free__'} className="digest-course-chip">
                  <span>{course || t('自由学习')}</span>
                  <span className="digest-course-time">
                    {t('{n} 分 {s} 秒', { n: Math.floor(activeSeconds / 60), s: activeSeconds % 60 })}
                  </span>
                </span>
              ))}
            </div>
          )}

          {warmupPlan && (
            <section
              className="digest-tomorrow-card"
              aria-label={locale === 'en' ? 'Practice one more round now' : '现在加练一轮'}
            >
              <div className="digest-tomorrow-copy">
                <h4>
                  <Sparkles size={14} aria-hidden="true" />
                  {locale === 'en' ? 'Practice one more round now' : '现在加练一轮'}
                </h4>
                <p>
                  {locale === 'en'
                    ? `${warmupPlan.steps.length} steps are ready for about ${Math.max(1, Math.round(warmupPlan.totalEstimatedSeconds / 60))} min${warmupPlan.steps.length > 0 ? ` · ${warmupPlan.steps.slice(0, 3).map(step => step.topic || step.course).filter(Boolean).join(' · ')}` : ''}`
                    : `当前课程已排好 ${warmupPlan.steps.length} 步（约 ${Math.max(1, Math.round(warmupPlan.totalEstimatedSeconds / 60))} 分钟）${warmupPlan.steps.length > 0 ? `：${warmupPlan.steps.slice(0, 3).map(step => step.topic || step.course).filter(Boolean).join(' · ')}` : ''}`}
                </p>
              </div>
              {onLaunchFlow && warmupLaunchRequest && (
                <button
                  type="button"
                  className="digest-launch-flow"
                  onClick={() => requestClose(() => onLaunchFlow(warmupLaunchRequest))}
                >
                  {locale === 'en' ? 'Start this round' : '开始这一轮'}
                </button>
              )}
            </section>
          )}

          {nonEmptySections.length > 0 ? (
            nonEmptySections.map(([name, items]) => (
              <section key={name} className="digest-section">
                <div className="digest-section-head">
                  <h4>{t(name)}</h4>
                  <span className="digest-section-count">{items.length}</span>
                </div>
                {items.map((item) => {
                  const detailText = items === d.tomorrowDueQueue ? t(item.detail) : item.detail;
                  const titleHasMath = HAS_MATH_RE.test(item.title);
                  const detailHasMath = items !== d.tomorrowDueQueue && HAS_MATH_RE.test(detailText);
                  return (
                    <a
                      key={item.id}
                      className="digest-item-link"
                      href={item.deepLink}
                      onClick={(e) => {
                        if (!onNavigateDeepLink || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
                        const route = parseWorkspaceRoute(new URL(e.currentTarget.href).search);
                        if (!route.document || !route.page) return;
                        e.preventDefault();
                        requestClose(() => onNavigateDeepLink(route.document!, route.page!, route.discussion, route.highlight));
                      }}
                    >
                      {titleHasMath ? (
                        <strong className="digest-title-math">
                          <MarkdownAnswer content={item.title} />
                        </strong>
                      ) : (
                        <strong>{item.title}</strong>
                      )}
                      {detailHasMath ? (
                        <div className="digest-detail">
                          <MarkdownAnswer content={detailText} />
                        </div>
                      ) : (
                        detailText && <small>{detailText}</small>
                      )}
                      <span className="digest-item-source">
                        {item.course}
                        {item.documentName ? (locale === 'en' ? ` · ${item.documentName}` : ` · 《${item.documentName}》`) : ''}
                        {' · '}
                        <span className="digest-page">
                          {t('第 {page} 页', { page: item.page })}
                          <ArrowUpRight size={13} />
                        </span>
                      </span>
                    </a>
                  );
                })}
              </section>
            ))
          ) : (
            <section className="digest-quiet-card" aria-label={t('今日起步引导')}>
              <div className="digest-quiet-copy">
                <h4>
                  {(d.pagesReadCount > 0 || d.validFocusMinutes > 0 || d.focusByCourse.some(f => f.activeSeconds > 0))
                    ? (locale === 'en' ? 'Today’s study momentum is underway' : '今天已开启学习节奏')
                    : (locale === 'en' ? 'No study activity yet today' : '今天还没有学习记录')}
                </h4>
                <p>
                  {(d.pagesReadCount > 0 || d.validFocusMinutes > 0 || d.focusByCourse.some(f => f.activeSeconds > 0))
                    ? (locale === 'en'
                      ? 'Save a note or finish one review card to add traceable highlights here.'
                      : '继续记下一条笔记或完成一次复习，即可在这里点亮更多成长卡片')
                    : (locale === 'en'
                      ? 'Open a lecture or complete one review to start your record.'
                      : '打开讲义或完成一次复习即可点亮记录')}
                </p>
              </div>
              <div className="digest-quiet-actions">
                {onLaunchFlow && (
                  <button
                    type="button"
                    className="digest-launch-flow"
                    onClick={() => requestClose(() => onLaunchFlow({
                      course: insights?.course ?? null,
                      budgetMinutes: 3,
                    }))}
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    {t('开始 3 分钟热身')}
                  </button>
                )}
                <button
                  type="button"
                  className="digest-back-reader"
                  onClick={() => {
                    if (lastLectureItem && onNavigateDeepLink) {
                      openItemDeepLink(lastLectureItem);
                    } else {
                      requestClose();
                    }
                  }}
                >
                  <BookOpen size={14} aria-hidden="true" />
                  {lastLectureItem && onNavigateDeepLink
                    ? t('回到讲义')
                    : (locale === 'en' ? 'Back to Study Home' : '返回学习首页')}
                </button>
              </div>
            </section>
          )}
            </m.article>
          )}
        </AnimatePresence>
      </div>
    </dialog>
  );
}
