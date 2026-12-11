'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { m, useReducedMotion } from 'motion/react';
import {
  BookOpen,
  CheckCircle2,
  Eye,
  Flame,
  Lightbulb,
  MessageSquareText,
  NotebookPen,
  RotateCcw,
} from 'lucide-react';
import {
  buildFlashcards,
  computeDailyReviewStats,
  emptyFlashcardStore,
  filterFlashcardQueue,
  loadFlashcardStore,
  previewNextIntervalLabel,
  flashcardMasteryTarget,
  flashcardStorageKey,
  indexFlashcardTopics,
  migrateLegacyFlashcardSchedules,
  persistFlashcardRating,
  type CourseTopicCard,
  type FlashcardFilter,
  type FlashcardRating,
  type FlashcardStoreState,
  type StudyFlashcard,
} from '../lib/flashcards-model';
import { bandLabels } from '../lib/learning-memory';
import type { StudyNote } from '../lib/notebook-model';
import type { ReviewDocument } from '../lib/review-model';
import { isEditableEventTarget } from '../lib/shortcuts-model';
import { SPRING_GENTLE, resolveMotionTransition } from '../lib/motion-tokens';
import type { StudyDoc } from '../lib/workspace-model';
import { useLocale } from './LocaleProvider';
import MarkdownAnswer from './MarkdownAnswer';
import { SpringLayoutGroup, SpringPill } from './SpringPill';
import './flashcards.css';

export type FlashcardSessionProps = {
  accountKey?: string;
  docs: readonly StudyDoc[];
  reviewDocs: readonly ReviewDocument[];
  notes: readonly StudyNote[];
  topicCards?: readonly CourseTopicCard[];
  topicCatalogLoaded?: boolean;
  active?: boolean;
  project?: string | null;
  onViewSource?: (doc: StudyDoc, page: number, threadId?: string) => void;
  onOpenNote?: (noteId: string) => void;
  onPractice?: (doc: StudyDoc, threadId: string, round?: { page: number; question: string }) => void;
  onMarkTopicMastered?: (course: string, topicKey: string, mastered: boolean) => Promise<void>;
};

const EMPTY_TOPICS: readonly CourseTopicCard[] = [];
const NO_LEGACY_IDS = new Map<string, string>();
type MasteryTarget = NonNullable<ReturnType<typeof flashcardMasteryTarget>>;

export default function FlashcardSession({
  accountKey = '',
  docs,
  reviewDocs,
  notes,
  topicCards = EMPTY_TOPICS,
  topicCatalogLoaded = false,
  active = true,
  project = null,
  onViewSource,
  onOpenNote,
  onPractice,
  onMarkTopicMastered,
}: FlashcardSessionProps) {
  const { t, locale } = useLocale();
  const reduced = Boolean(useReducedMotion());
  const filterGroupId = useId();
  const cardTransition = resolveMotionTransition(SPRING_GENTLE, reduced);
  const [store, setStore] = useState<FlashcardStoreState>(() => emptyFlashcardStore());
  const [hydrated, setHydrated] = useState(false);
  const [filter, setFilter] = useState<FlashcardFilter>('due');
  const [revealedId, setRevealedId] = useState<string | null>(null);
  const [hintId, setHintId] = useState<string | null>(null);
  const [sessionDoneIds, setSessionDoneIds] = useState<string[]>([]);
  const [requeueIds, setRequeueIds] = useState<string[]>([]);
  const [sessionStats, setSessionStats] = useState({ good: 0, hard: 0, again: 0 });
  const [clock, setClock] = useState(() => Date.now());

  const [ratingPending, setRatingPending] = useState(false);
  const ratingInFlight = useRef(false);
  const masteryInFlight = useRef(new Set<string>());
  const revealBtnRef = useRef<HTMLButtonElement>(null);
  const firstRateBtnRef = useRef<HTMLButtonElement>(null);
  const summaryActionRef = useRef<HTMLButtonElement>(null);
  const pendingFocusRef = useRef<'rate' | 'next' | null>(null);
  const [masteryFailures, setMasteryFailures] = useState<ReadonlyMap<string, MasteryTarget>>(() => new Map());

  useEffect(() => {
    const key = flashcardStorageKey(accountKey);
    function refresh(event: StorageEvent) {
      if (event.key !== key && event.key !== null) return;
      const now = Date.now();
      setStore(loadFlashcardStore(accountKey, now));
      setClock(now);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Hydrate client-only localStorage review schedules after mount.
    setStore(loadFlashcardStore(accountKey));
    setHydrated(true);
    setClock(Date.now());
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [accountKey]);

  const topicIndex = useMemo(() => indexFlashcardTopics(topicCards), [topicCards]);
  const legacyIds = topicCatalogLoaded ? topicIndex.legacyIds : NO_LEGACY_IDS;
  const sessionStore = useMemo(() => migrateLegacyFlashcardSchedules(store, legacyIds), [store, legacyIds]);
  const allCards = useMemo(
    () => buildFlashcards({ reviewDocs, notes, topicIndex, store: sessionStore, project, locale, now: clock }),
    [reviewDocs, notes, topicIndex, sessionStore, project, locale, clock],
  );

  const dailyStats = useMemo(
    () => computeDailyReviewStats(allCards, sessionStore, clock),
    [allCards, sessionStore, clock],
  );

  const effectiveFilter: FlashcardFilter = useMemo(() => {
    if (filter === 'due' && dailyStats.dueCount === 0 && allCards.length > 0 && sessionDoneIds.length === 0) {
      return 'all';
    }
    return filter;
  }, [filter, dailyStats.dueCount, allCards.length, sessionDoneIds.length]);

  const queue = useMemo(() => {
    const base = filterFlashcardQueue(allCards, effectiveFilter);
    const doneSet = new Set(sessionDoneIds);
    const remaining = base.filter(card => !doneSet.has(card.id));
    if (!requeueIds.length) return remaining;
    const byId = new Map(allCards.map(card => [card.id, card]));
    const existing = new Set(remaining.map(card => card.id));
    const tail: StudyFlashcard[] = [];
    for (const id of requeueIds) {
      if (existing.has(id)) continue;
      const card = byId.get(id);
      if (card) tail.push(card);
    }
    return [...remaining, ...tail];
  }, [allCards, effectiveFilter, sessionDoneIds, requeueIds]);

  const currentCard = queue[0] ?? null;
  const revealed = currentCard?.id === revealedId;

  const disabled = !hydrated || ratingPending;

  const syncMastery = useCallback(async ({ course, topicKey }: MasteryTarget) => {
    const key = `${course}::${topicKey}`;
    if (!onMarkTopicMastered || masteryInFlight.current.has(key)) return;
    masteryInFlight.current.add(key);
    setMasteryFailures(previous => {
      if (!previous.has(key)) return previous;
      const next = new Map(previous);
      next.delete(key);
      return next;
    });
    try {
      await onMarkTopicMastered(course, topicKey, true);
    } catch {
      setMasteryFailures(previous => new Map(previous).set(key, { course, topicKey }));
    } finally {
      masteryInFlight.current.delete(key);
    }
  }, [onMarkTopicMastered]);

  const revealCurrentCard = useCallback(() => {
    if (!currentCard || disabled) return;
    pendingFocusRef.current = 'rate';
    setRevealedId(currentCard.id);
  }, [currentCard, disabled]);

  const rateCard = useCallback(async (rating: FlashcardRating) => {
    if (!active || disabled || !currentCard || ratingInFlight.current) return;
    const { id } = currentCard;
    const now = Date.now();
    ratingInFlight.current = true;
    setRatingPending(true);
    try {
      const nextStore = await persistFlashcardRating(accountKey, store, id, rating, now, legacyIds);
      pendingFocusRef.current = 'next';
      setStore(nextStore);
      setClock(now);
      setSessionStats(prev => ({ ...prev, [rating]: prev[rating] + 1 }));
      setRevealedId(null);
      setHintId(null);
      setSessionDoneIds(prev => prev.includes(id) ? prev : [...prev, id]);
      setRequeueIds(prev => rating === 'again'
        ? [...prev.filter(queued => queued !== id), id]
        : prev.filter(queued => queued !== id));

      const target = flashcardMasteryTarget(currentCard, nextStore.schedules[id]);
      if (target) void syncMastery(target);
    } finally {
      ratingInFlight.current = false;
      setRatingPending(false);
    }
  }, [accountKey, active, currentCard, disabled, legacyIds, store, syncMastery]);

  const resetSession = useCallback((nextFilter?: FlashcardFilter) => {
    pendingFocusRef.current = null;
    if (nextFilter) setFilter(nextFilter);
    setSessionDoneIds([]);
    setRequeueIds([]);
    setSessionStats({ good: 0, hard: 0, again: 0 });
    setRevealedId(null);
    setHintId(null);
    setClock(Date.now());
  }, []);

  useEffect(() => {
    if (!active) {
      pendingFocusRef.current = null;
      return;
    }
    if (disabled) return;
    const target = pendingFocusRef.current;
    if (!target) return;
    if (target === 'rate' && revealed) {
      pendingFocusRef.current = null;
      firstRateBtnRef.current?.focus();
    } else if (target === 'next' && !revealed) {
      pendingFocusRef.current = null;
      if (currentCard) revealBtnRef.current?.focus();
      else summaryActionRef.current?.focus();
    }
  }, [active, disabled, revealed, currentCard]);

  // Keyboard shortcuts: Space to flip, 1/2/3 to rate
  useEffect(() => {
    if (!active || disabled || !currentCard) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
      if (isEditableEventTarget(event.target)) return;
      if (event.code === 'Space' && !revealed) {
        event.preventDefault();
        revealCurrentCard();
        return;
      }
      if (!revealed) return;
      if (event.key === '1') { event.preventDefault(); void rateCard('again'); }
      else if (event.key === '2') { event.preventDefault(); void rateCard('hard'); }
      else if (event.key === '3') { event.preventDefault(); void rateCard('good'); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, disabled, currentCard, revealed, revealCurrentCard, rateCard]);

  const currentDoc = currentCard?.docId ? docs.find(d => d.id === currentCard.docId) : undefined;

  if (!allCards.length && !masteryFailures.size) {
    return (
      <div className="fc-summary" role="region" aria-label={t('主动回忆闪卡')}>
        <span className="fc-summary-icon" aria-hidden="true"><BookOpen size={22} /></span>
        <h3>{t('还没有可自测的闪卡')}</h3>
        <p>{t('在讲义页边提问、保存笔记（支持 :: 速记问答卡）或完成一次薄弱点诊断后，系统会自动生成间隔复习闪卡队列。')}</p>
      </div>
    );
  }

  return (
    <section className="fc-shell" aria-label={t('主动回忆闪卡自测')}>
      {[...masteryFailures].map(([key, target]) => (
        <div className="fc-sync-error" role="alert" key={key}>
          <span>{t('掌握状态同步失败，请重试')} · {target.course}</span>
          <button type="button" className="fc-link-btn" onClick={() => void syncMastery(target)}>{t('重试')}</button>
        </div>
      ))}
      <div className="fc-progress-card">
        <div className="fc-progress-info">
          <div className="fc-progress-head">
            <strong>{t('今日复习进度')}</strong>
            <span>{t('{0} / {1} 张卡片 ({2}%)', { 0: dailyStats.reviewedToday, 1: dailyStats.goal, 2: dailyStats.progressPct })}</span>
          </div>
          <div className="fc-progress-track" role="progressbar" aria-valuenow={dailyStats.progressPct} aria-valuemin={0} aria-valuemax={100}>
            <div className="fc-progress-fill" style={{ width: `${dailyStats.progressPct}%` }} />
          </div>
        </div>
        <div className="fc-progress-metrics">
          <span className="fc-metric-pill is-due">
            <Flame size={13} aria-hidden="true" />
            {t('待复习 {0}', { 0: dailyStats.dueCount })}
          </span>
          <span className="fc-metric-pill">
            {t('薄弱优先 {0}', { 0: dailyStats.weakCount })}
          </span>
          <span className="fc-metric-pill is-mastered">
            <CheckCircle2 size={13} aria-hidden="true" />
            {t('已稳固 {0}', { 0: dailyStats.masteredCount })}
          </span>
        </div>
      </div>

      <div className="fc-filter-bar">
        <SpringLayoutGroup id={filterGroupId}>
          <div className="fc-filter-group" role="group" aria-label={t('闪卡队列筛选')}>
            <button type="button" className="fc-filter-btn" aria-pressed={effectiveFilter === 'due'} disabled={ratingPending} onClick={() => resetSession('due')}>
              {effectiveFilter === 'due' && <SpringPill layoutId={`${filterGroupId}-pill`} className="fc-filter-pill" />}
              <span className="fc-filter-label">{t('今日到期')} ({dailyStats.dueCount})</span>
            </button>
            <button type="button" className="fc-filter-btn" aria-pressed={effectiveFilter === 'weak'} disabled={ratingPending} onClick={() => resetSession('weak')}>
              {effectiveFilter === 'weak' && <SpringPill layoutId={`${filterGroupId}-pill`} className="fc-filter-pill" />}
              <span className="fc-filter-label">{t('薄弱突破')} ({dailyStats.weakCount})</span>
            </button>
            <button type="button" className="fc-filter-btn" aria-pressed={effectiveFilter === 'qa'} disabled={ratingPending} onClick={() => resetSession('qa')}>
              {effectiveFilter === 'qa' && <SpringPill layoutId={`${filterGroupId}-pill`} className="fc-filter-pill" />}
              <span className="fc-filter-label">{t('课堂问答')} ({allCards.filter(c => c.source === 'qa').length})</span>
            </button>
            <button type="button" className="fc-filter-btn" aria-pressed={effectiveFilter === 'note'} disabled={ratingPending} onClick={() => resetSession('note')}>
              {effectiveFilter === 'note' && <SpringPill layoutId={`${filterGroupId}-pill`} className="fc-filter-pill" />}
              <span className="fc-filter-label">{t('笔记卡片')} ({allCards.filter(c => c.source === 'note').length})</span>
            </button>
            <button type="button" className="fc-filter-btn" aria-pressed={effectiveFilter === 'all'} disabled={ratingPending} onClick={() => resetSession('all')}>
              {effectiveFilter === 'all' && <SpringPill layoutId={`${filterGroupId}-pill`} className="fc-filter-pill" />}
              <span className="fc-filter-label">{t('全部卡片')} ({allCards.length})</span>
            </button>
          </div>
        </SpringLayoutGroup>
        {queue.length > 0 && (
          <span className="fc-queue-counter">{t('本轮剩余 {0} 张', { 0: queue.length })}</span>
        )}
      </div>

      {!currentCard ? (
        <div className="fc-summary" role="status">
          <span className="fc-summary-icon" aria-hidden="true"><CheckCircle2 size={24} /></span>
          <h3>{t('本轮主动回忆已完成')}</h3>
          <p>
            {sessionStats.good + sessionStats.hard + sessionStats.again > 0
              ? t('本次共复习 {0} 次：掌握 {1} · 模糊 {2} · 重练 {3}。间隔调度已自动更新。', {
                  0: sessionStats.good + sessionStats.hard + sessionStats.again,
                  1: sessionStats.good,
                  2: sessionStats.hard,
                  3: sessionStats.again,
                })
              : t('当前筛选下暂无待复习卡片，可以切换「全部卡片」自由巩固。')}
          </p>
          <div className="fc-summary-actions">
            <button ref={summaryActionRef} type="button" className="fc-link-btn" disabled={ratingPending} onClick={() => resetSession('all')}>
              <RotateCcw size={14} aria-hidden="true" />
              {t('复习全部卡片')}
            </button>
            {dailyStats.weakCount > 0 && (
              <button type="button" className="fc-link-btn" disabled={ratingPending} onClick={() => resetSession('weak')}>
                <Flame size={14} aria-hidden="true" />
                {t('专攻薄弱卡片')}
              </button>
            )}
          </div>
        </div>
      ) : (
        <m.article
          key={currentCard.id}
          className="fc-card"
          aria-live="polite"
          initial={reduced || !hydrated ? false : { opacity: 0, y: 10, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={cardTransition}
        >
          <div className="fc-card-head">
            <div className="fc-card-badges">
              <span className="fc-badge" data-source={currentCard.source}>{currentCard.badge}</span>
              {currentCard.band && (
                <span className="fc-badge">{t(bandLabels[currentCard.band])}</span>
              )}
              {currentCard.project && <span className="fc-badge">{currentCard.project}</span>}
            </div>
            {currentDoc && currentCard.page && onViewSource && (
              <button
                type="button"
                className="fc-source-chip"
                onClick={() => onViewSource(currentDoc, currentCard.page!, currentCard.threadId)}
              >
                <BookOpen size={12} aria-hidden="true" />
                {currentCard.docTitle ? `${currentCard.docTitle} · ` : ''}{t('第 {0} 页', { 0: currentCard.page })}
              </button>
            )}
          </div>

          <div className="fc-face-front">
            <span className="fc-prompt-label">{t('先在脑中回想答案')}</span>
            <h3 className="fc-question">{currentCard.front}</h3>
            {currentCard.hint && !revealed && (
              currentCard.id === hintId
                ? <div className="fc-hint-box">{currentCard.hint}</div>
                : (
                  <button type="button" className="fc-hint-toggle" onClick={() => setHintId(currentCard.id)}>
                    <Lightbulb size={13} aria-hidden="true" />
                    {t('显示提示')}
                  </button>
                )
            )}
          </div>

          {!revealed ? (
            <div className="fc-reveal-bar">
              <span className="fc-queue-counter fc-kbd-hint">{t('按 Space 翻面查看讲解')}</span>
              <button ref={revealBtnRef} type="button" className="fc-reveal-btn" disabled={disabled} onClick={revealCurrentCard}>
                <Eye size={16} aria-hidden="true" />
                {t('翻面查看答案')}
                <kbd className="fc-kbd">Space</kbd>
              </button>
            </div>
          ) : (
            <m.div
              key={`${currentCard.id}-back`}
              className="fc-face-back"
              initial={reduced ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={cardTransition}
            >
              <span className="fc-prompt-label">{t('参考讲解与笔记')}</span>
              <div className="fc-answer-body">
                <MarkdownAnswer content={currentCard.back} />
              </div>

              <div className="fc-back-links">
                {currentDoc && currentCard.page && onViewSource && (
                  <button
                    type="button"
                    className="fc-link-btn"
                    onClick={() => onViewSource(currentDoc, currentCard.page!, currentCard.threadId)}
                  >
                    <BookOpen size={13} aria-hidden="true" />
                    {t('回到原文')}
                  </button>
                )}
                {currentCard.noteId && onOpenNote && (
                  <button type="button" className="fc-link-btn" onClick={() => onOpenNote(currentCard.noteId!)}>
                    <NotebookPen size={13} aria-hidden="true" />
                    {t('打开笔记')}
                  </button>
                )}
                {currentDoc && currentCard.threadId && onPractice && (
                  <button
                    type="button"
                    className="fc-link-btn"
                    onClick={() => onPractice(currentDoc, currentCard.threadId!, {
                      page: currentCard.page ?? 1,
                      question: currentCard.front,
                    })}
                  >
                    <MessageSquareText size={13} aria-hidden="true" />
                    {t('追问 AI 深化')}
                  </button>
                )}
              </div>

              <div className="fc-rate-bar" role="group" aria-label={t('自评掌握程度')}>
                <button ref={firstRateBtnRef} type="button" className="fc-rate-btn" data-rating="again" disabled={disabled} onClick={() => void rateCard('again')}>
                  <strong>{t('遗忘')} <kbd className="fc-kbd">1</kbd></strong>
                  <small>{t('本轮重练 · {0}', { 0: previewNextIntervalLabel(currentCard.schedule, currentCard.id, 'again', locale, clock) })}</small>
                </button>
                <button type="button" className="fc-rate-btn" data-rating="hard" disabled={disabled} onClick={() => void rateCard('hard')}>
                  <strong>{t('模糊')} <kbd className="fc-kbd">2</kbd></strong>
                  <small>{previewNextIntervalLabel(currentCard.schedule, currentCard.id, 'hard', locale, clock)}</small>
                </button>
                <button type="button" className="fc-rate-btn" data-rating="good" disabled={disabled} onClick={() => void rateCard('good')}>
                  <strong>{t('掌握')} <kbd className="fc-kbd">3</kbd></strong>
                  <small>{previewNextIntervalLabel(currentCard.schedule, currentCard.id, 'good', locale, clock)}</small>
                </button>
              </div>
            </m.div>
          )}
        </m.article>
      )}
    </section>
  );
}
