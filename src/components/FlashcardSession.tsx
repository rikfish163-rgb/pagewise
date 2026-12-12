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
  mergeRemoteSchedules,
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
import { getClientLogicalNow, subscribeClientClock } from '../lib/dev-clock';
import type { HybridCardSchedule } from '../lib/v3-contract';
import { bandLabels } from '../lib/learning-memory';
import type { StudyNote } from '../lib/notebook-model';
import type { ReviewDocument } from '../lib/review-model';
import { isEditableEventTarget } from '../lib/shortcuts-model';
import { SPRING_GENTLE, resolveMotionTransition } from '../lib/motion-tokens';
import { extractCleanTopic, isQuickAskTemplate, type StudyDoc } from '../lib/workspace-model';
import { stripPracticeWrapper } from '../lib/practice-draft';
import { parseWorkspaceRoute } from '../lib/workspace-route';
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
  onViewSource?: (doc: StudyDoc, page: number, threadId?: string, highlightId?: string) => void;
  onFeedbackError?: (message:string) => void;
  onOpenNote?: (noteId: string) => void;
  onPractice?: (doc: StudyDoc, threadId: string, round?: { page: number; question: string }) => void;
  onMarkTopicMastered?: (course: string, topicKey: string, mastered: boolean) => Promise<void>;
};

const endpoint = '/api/study/review/fsrs';
const grades = [
  ['again','忘记','Again'], ['hard','吃力','Hard'], ['good','良好','Good'], ['easy','轻松','Easy'],
] as const;

async function postReview(data: unknown, suffix = '') {
  const response = await fetch(endpoint + suffix, {
    method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify(data),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('Review sync failed');
  return response;
}

const EMPTY_TOPICS: readonly CourseTopicCard[] = [];
const NO_LEGACY_IDS = new Map<string, string>();
type MasteryTarget = NonNullable<ReturnType<typeof flashcardMasteryTarget>>;

function cardConceptLabel(card: StudyFlashcard): string {
  const rawTopic = card.topic?.trim();
  if (rawTopic && !isQuickAskTemplate(rawTopic)) return rawTopic;
  const unwrapped = stripPracticeWrapper(card.front);
  if (unwrapped && !isQuickAskTemplate(unwrapped)) return unwrapped;
  return extractCleanTopic(card.front, card.anchorExcerpt, card.back, card.page);
}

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
  onFeedbackError,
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
  const [correction,setCorrection]=useState<StudyFlashcard|null>(null);
  const [recording,setRecording]=useState(false);
  const [correctionError,setCorrectionError]=useState('');
  const [sessionStats, setSessionStats] = useState({ good: 0, hard: 0, again: 0, easy: 0 });
  const [clock, setClock] = useState(() => getClientLogicalNow());

  const [offline, setOffline] = useState(false);
  const [ratingPending, setRatingPending] = useState(false);
  const ratingInFlight = useRef(false);
  const pendingWrites = useRef(Promise.resolve());
  const accountScope = useRef<AbortSignal | null>(null);
  const masteryInFlight = useRef(new Set<string>());
  const revealBtnRef = useRef<HTMLButtonElement>(null);
  const firstRateBtnRef = useRef<HTMLButtonElement>(null);
  const summaryActionRef = useRef<HTMLButtonElement>(null);
  const filterGroupRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<'rate' | 'next' | null>(null);
  const [masteryFailures, setMasteryFailures] = useState<ReadonlyMap<string, MasteryTarget>>(() => new Map());

  useEffect(() => {
    const key = flashcardStorageKey(accountKey);
    function refresh(event: StorageEvent) {
      if (event.key !== key && event.key !== null) return;
      const now = getClientLogicalNow();
      setStore(loadFlashcardStore(accountKey, now));
      setClock(now);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Hydrate client-only localStorage review schedules after mount.
    setStore(loadFlashcardStore(accountKey));
    setHydrated(true);
    setClock(getClientLogicalNow());
    const controller = new AbortController();
    accountScope.current = controller.signal;
    async function hydrate() {
      try {
        const local = loadFlashcardStore(accountKey);
        const response = await fetch(endpoint, { cache:'no-store', signal:controller.signal });
        if (!response.ok) throw new Error('Review sync failed');
        const { schedules }: { schedules:HybridCardSchedule[] } = await response.json();
        if (controller.signal.aborted) return;
        const remote = new Map(schedules.map(s => [s.cardId,s]));
        setStore(current => mergeRemoteSchedules(current, schedules));
        const pending = Object.values(local.schedules).filter(s => {
          const server = remote.get(s.cardId);
          return !server || server.reps < s.reps;
        });
        for (let i = 0; i < pending.length && !controller.signal.aborted; i += 100) {
          await postReview({ schedules:pending.slice(i,i + 100) }, '/sync');
        }
        if (!controller.signal.aborted) setOffline(false);
      } catch {
        if (!controller.signal.aborted) setOffline(true);
      }
    }
    void hydrate();
    window.addEventListener('online', hydrate);
    window.addEventListener('storage', refresh);
    return () => {
      controller.abort();
      window.removeEventListener('online', hydrate);
      window.removeEventListener('storage', refresh);
    };
  }, [accountKey]);

  const topicIndex = useMemo(() => indexFlashcardTopics(topicCards, clock), [topicCards, clock]);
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
    window.dispatchEvent(new CustomEvent('pagewise:study-activity', {
      detail:{ activity:'flashcard_flip', docId:currentCard.docId, page:currentCard.page },
    }));
    setRevealedId(currentCard.id);
  }, [currentCard, disabled]);

  const rateCard = useCallback(async (rating: FlashcardRating) => {
    if (!active || disabled || !currentCard || ratingInFlight.current) return;
    const { id } = currentCard;
    const now = getClientLogicalNow();
    ratingInFlight.current = true;
    setRatingPending(true);
    try {
      const scope = accountScope.current;
      const nextStore = await persistFlashcardRating(accountKey, store, id, rating, now, legacyIds, currentCard);
      if (scope?.aborted) return;
      const { course, docId, page, threadId, noteId, front } = nextStore.schedules[id];
      const previous = currentCard.schedule;
      pendingWrites.current = pendingWrites.current.then(async () => {
        if (scope?.aborted) return;
        const response = await postReview({ cardId:id, course, docId, page, threadId, noteId, front, rating,
          previous:previous.reps ? previous : undefined,
        });
        const { schedule } = await response.json() as { schedule:HybridCardSchedule };
        if (scope?.aborted) return;
        setStore(current => mergeRemoteSchedules(current, [schedule]));
        setOffline(false);
      }).catch(() => { if (!scope?.aborted) setOffline(true); });
      pendingFocusRef.current = 'next';
      setCorrection(rating==='again'||rating==='hard'?currentCard:null);
      setCorrectionError('');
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
    setCorrection(null);
    setCorrectionError('');
    setSessionStats({ good: 0, hard: 0, again: 0, easy: 0 });
    setRevealedId(null);
    setHintId(null);
    setClock(getClientLogicalNow());
  }, []);

  useEffect(() => subscribeClientClock(() => resetSession('due')), [resetSession]);

  useEffect(() => {
    if (!active) return;
    const nextDue = Math.min(...allCards.filter(card => !card.due).map(card => card.schedule.nextReviewAt));
    if (!Number.isFinite(nextDue)) return;
    const timer = setTimeout(() => {
      const now = getClientLogicalNow();
      setClock(now);
      const due = new Set(allCards.filter(card => !card.due && card.schedule.nextReviewAt <= now).map(card => card.id));
      setSessionDoneIds(ids => ids.filter(id => !due.has(id)));
    }, Math.min(86400000,Math.max(0,nextDue - getClientLogicalNow())));
    return () => clearTimeout(timer);
  }, [active,allCards]);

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

  useEffect(() => {
    const activeBtn = filterGroupRef.current?.querySelector<HTMLButtonElement>('.fc-filter-btn[aria-pressed="true"]');
    activeBtn?.scrollIntoView?.({ inline: 'nearest', block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  }, [effectiveFilter, reduced]);

  // Keyboard shortcuts: Space to flip, 1/2/3/4 to rate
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
      if (!revealed || event.repeat) return;
      if (event.key === '1') { event.preventDefault(); void rateCard('again'); }
      else if (event.key === '2') { event.preventDefault(); void rateCard('hard'); }
      else if (event.key === '3') { event.preventDefault(); void rateCard('good'); }
      else if (event.key === '4') { event.preventDefault(); void rateCard('easy'); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, disabled, currentCard, revealed, revealCurrentCard, rateCard]);

  const retryCount=queue.filter(card=>requeueIds.includes(card.id)&&!card.due).length;
  const correctionDoc=correction?.docId?docs.find(doc=>doc.id===correction.docId):undefined;

  function visit(card:StudyFlashcard,doc:StudyDoc){
    if(!card.page||!onViewSource)return;
    const note=card.noteId?notes.find(n=>n.id===card.noteId):undefined;
    const link=note?.body.match(/\?[^\s)]+#reader/g)?.map(parseWorkspaceRoute)
      .find(route=>route.document===doc.id&&route.page===card.page&&route.highlight);
    onViewSource(doc,card.page,card.threadId,link?.highlight);
  }

  async function correct(card:StudyFlashcard,doc:StudyDoc){
    if(recording)return;
    setRecording(true);
    setCorrectionError('');
    visit(card,doc);
    try{
      const pattern = cardConceptLabel(card).slice(0, 80);
      const response=await fetch('/api/study/skills/feedback',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({course:doc.course,signal:'mistake_recorded',pattern}),
        signal:AbortSignal.timeout(5000),
      });
      if(!response.ok){
        const message=response.status===404?'请先为这门课选择辅导方式。':'记录易错点失败，请重试。';
        setCorrectionError(message);
        onFeedbackError?.(message);
        return;
      }
      setCorrection(current=>current===card?null:current);
    }catch{
      setCorrectionError('记录易错点失败，请重试。');
      onFeedbackError?.('记录易错点失败，请重试。');
    }finally{
      setRecording(false);
    }
  }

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
      {offline && <small role="status">{t('云端暂不可用，已切换到本地复习。')}</small>}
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
            {retryCount>0&&t(' · 立即重试 {0}',{0:retryCount})}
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
          <div ref={filterGroupRef} className="fc-filter-group" role="group" aria-label={t('闪卡队列筛选')}>
            <button type="button" className="fc-filter-btn" aria-pressed={effectiveFilter === 'due'} disabled={ratingPending} onClick={() => resetSession('due')}>
              {effectiveFilter === 'due' && <SpringPill layoutId={`${filterGroupId}-pill`} className="fc-filter-pill" />}
              <span className="fc-filter-label">{t('今日到期')} ({dailyStats.dueCount}){retryCount>0&&t(' · 立即重试 {0}',{0:retryCount})}</span>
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

      {correction&&correctionDoc&&correction.page&&onViewSource&&<div className="fc-correction" role="status">
        <span>{cardConceptLabel(correction)}</span>
        <button type="button" className="fc-link-btn" disabled={recording} onClick={()=>void correct(correction,correctionDoc)}>
          <BookOpen size={14} aria-hidden="true"/>{t('记下易错点并回原页订正')}
        </button>
        {correctionError&&<>
          <small>{t(correctionError)}</small>
          <button type="button" className="fc-link-btn" onClick={()=>visit(correction,correctionDoc)}>{t('直达原页')}</button>
        </>}
      </div>}
      {!currentCard ? (
        <div className="fc-summary" role="status">
          <span className="fc-summary-icon" aria-hidden="true"><CheckCircle2 size={24} /></span>
          <h3>{t('本轮主动回忆已完成')}</h3>
          <p>
            {Object.values(sessionStats).some(Boolean)
              ? grades.map(([grade,zh,en]) => (locale === 'en' ? en : zh) + ' ' + sessionStats[grade]).join(' · ')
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
              {currentCard.schedule.reps === 0 ? (
                <span className="fc-badge fc-anchor">{t('首次学习')}</span>
              ) : (
                <>
                  <span className="fc-badge fc-anchor">{currentCard.milestoneBadge}</span>
                  {Math.round(currentCard.forgettingRisk * 100) > 0 && (
                    <span className="fc-badge fc-risk">{t('遗忘风险')} {Math.round(currentCard.forgettingRisk * 100)}%</span>
                  )}
                </>
              )}
              {currentCard.band && (
                <span className="fc-badge">{t(bandLabels[currentCard.band])}</span>
              )}
              {currentCard.project && <span className="fc-badge">{currentCard.project}</span>}
            </div>
            {currentDoc && currentCard.page && onViewSource && (
              <button
                type="button"
                className="fc-source-chip"
                onClick={() => visit(currentCard,currentDoc)}
              >
                <BookOpen size={12} aria-hidden="true" />
                {currentCard.docTitle ? `${currentCard.docTitle} · ` : ''}{t('第 {0} 页', { 0: currentCard.page })}
              </button>
            )}
          </div>

          <div className="fc-face-front">
            <span className="fc-prompt-label">{t('先在脑中回想答案')}</span>
            {currentCard.image && (
              <figure className="fc-front-figure">
                <img
                  className="fc-front-image"
                  src={currentCard.image}
                  alt={cardConceptLabel(currentCard)}
                  loading="lazy"
                />
              </figure>
            )}
            {/\$|\\\(|\\\[|\*\*/.test(currentCard.front) ? (
              <div className="fc-question fc-question-md">
                <MarkdownAnswer content={currentCard.front} />
              </div>
            ) : (
              <h3 className="fc-question">{currentCard.front}</h3>
            )}
            {currentCard.anchorExcerpt && (
              <blockquote className="fc-front-excerpt">
                <MarkdownAnswer content={currentCard.anchorExcerpt} />
              </blockquote>
            )}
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
                    onClick={() => visit(currentCard,currentDoc)}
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
                      question: cardConceptLabel(currentCard),
                    })}
                  >
                    <MessageSquareText size={13} aria-hidden="true" />
                    {t('追问 AI 深化')}
                  </button>
                )}
              </div>

              <div className="fc-rate-bar" role="group" aria-label={t('自评掌握程度')}>
                {grades.map(([grade, zh, en], index) => (
                  <button key={grade} ref={index === 0 ? firstRateBtnRef : undefined} type="button" className="fc-rate-btn"
                    aria-keyshortcuts={String(index + 1)} data-rating={grade} disabled={disabled} onClick={() => void rateCard(grade)}>
                    <strong><kbd className="fc-kbd">{index + 1}</kbd>{locale === 'en' ? en : zh}</strong>
                    <small>{previewNextIntervalLabel(currentCard.schedule, currentCard.id, grade, locale, clock)}</small>
                  </button>
                ))}
              </div>
            </m.div>
          )}
        </m.article>
      )}
    </section>
  );
}
