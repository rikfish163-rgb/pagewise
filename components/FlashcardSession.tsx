'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Eye,
  Flame,
  Lightbulb,
  MessageSquareText,
  NotebookPen,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  applyFlashcardRating,
  buildFlashcards,
  computeDailyReviewStats,
  emptyFlashcardStore,
  filterFlashcardQueue,
  loadFlashcardStore,
  previewNextIntervalLabel,
  saveFlashcardStore,
  type FlashcardFilter,
  type FlashcardRating,
  type FlashcardStoreState,
  type StudyFlashcard,
} from '../lib/flashcards-model';
import { bandLabels, type TopicCard } from '../lib/learning-memory';
import type { StudyNote } from '../lib/notebook-model';
import type { ReviewDocument } from '../lib/review-model';
import { isEditableEventTarget } from '../lib/shortcuts-model';
import type { StudyDoc } from '../lib/workspace-model';
import { useLocale } from './LocaleProvider';
import MarkdownAnswer from './MarkdownAnswer';
import './flashcards.css';

export type FlashcardSessionProps = {
  accountKey?: string;
  docs: readonly StudyDoc[];
  reviewDocs: readonly ReviewDocument[];
  notes: readonly StudyNote[];
  topicCards?: readonly TopicCard[];
  project?: string | null;
  onViewSource?: (doc: StudyDoc, page: number, threadId?: string) => void;
  onOpenNote?: (noteId: string) => void;
  onPractice?: (doc: StudyDoc, threadId: string, round?: { page: number; question: string }) => void;
  onMarkTopicMastered?: (course: string, card: TopicCard, mastered: boolean) => Promise<void>;
};

export default function FlashcardSession({
  accountKey = '',
  docs,
  reviewDocs,
  notes,
  topicCards = [],
  project = null,
  onViewSource,
  onOpenNote,
  onPractice,
  onMarkTopicMastered,
}: FlashcardSessionProps) {
  const { t, locale } = useLocale();
  const [store, setStore] = useState<FlashcardStoreState>(() => emptyFlashcardStore());
  const [hydrated, setHydrated] = useState(false);
  const [filter, setFilter] = useState<FlashcardFilter>('due');
  const [revealed, setRevealed] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [sessionDoneIds, setSessionDoneIds] = useState<string[]>([]);
  const [requeueIds, setRequeueIds] = useState<string[]>([]);
  const [sessionStats, setSessionStats] = useState({ good: 0, hard: 0, again: 0 });
  const [clock, setClock] = useState(() => Date.now());

  useEffect(() => {
    const loaded = loadFlashcardStore(accountKey);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Hydrate client-only localStorage review schedules after mount.
    setStore(loaded);
    setHydrated(true);
    setClock(Date.now());
  }, [accountKey]);

  const allCards = useMemo(
    () => buildFlashcards({
      reviewDocs,
      notes,
      topicCards,
      store,
      project,
      locale,
      now: clock,
    }),
    [reviewDocs, notes, topicCards, store, project, locale, clock],
  );

  const dailyStats = useMemo(
    () => computeDailyReviewStats(allCards, store, clock),
    [allCards, store, clock],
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

  const rateCard = useCallback((rating: FlashcardRating) => {
    if (!currentCard) return;
    const now = Date.now();
    setClock(now);
    const nextStore = applyFlashcardRating(store, currentCard.id, rating, now);
    setStore(nextStore);
    if (hydrated) saveFlashcardStore(accountKey, nextStore);

    setSessionStats(prev => ({ ...prev, [rating]: prev[rating] + 1 }));
    setRevealed(false);
    setShowHint(false);

    if (rating === 'again') {
      // Re-insert at the end of current session queue so the student retries it shortly
      setSessionDoneIds(prev => [...prev.filter(id => id !== currentCard.id), currentCard.id]);
      setRequeueIds(prev => [...prev.filter(id => id !== currentCard.id), currentCard.id]);
    } else {
      setSessionDoneIds(prev => (prev.includes(currentCard.id) ? prev : [...prev, currentCard.id]));
      setRequeueIds(prev => prev.filter(id => id !== currentCard.id));
      // When a student masters a weakness card twice consecutively, sync mastery upward if callback exists
      const updated = nextStore.schedules[currentCard.id];
      if (
        rating === 'good'
        && updated?.streak >= 2
        && currentCard.topicCard
        && currentCard.topicCard.stage !== 'mastered'
        && onMarkTopicMastered
      ) {
        const targetCourse = currentCard.project || project || '';
        if (targetCourse) {
          void onMarkTopicMastered(targetCourse, currentCard.topicCard, true).catch(() => {});
        }
      }
    }
  }, [accountKey, currentCard, hydrated, onMarkTopicMastered, project, store]);

  const resetSession = useCallback((nextFilter?: FlashcardFilter) => {
    if (nextFilter) setFilter(nextFilter);
    setSessionDoneIds([]);
    setRequeueIds([]);
    setSessionStats({ good: 0, hard: 0, again: 0 });
    setRevealed(false);
    setShowHint(false);
    setClock(Date.now());
  }, []);

  // Keyboard shortcuts: Space to flip, 1/2/3 to rate
  useEffect(() => {
    if (!currentCard) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
      if (isEditableEventTarget(event.target)) return;
      if (event.code === 'Space' && !revealed) {
        event.preventDefault();
        setRevealed(true);
        return;
      }
      if (!revealed) return;
      if (event.key === '1') { event.preventDefault(); rateCard('again'); }
      else if (event.key === '2') { event.preventDefault(); rateCard('hard'); }
      else if (event.key === '3') { event.preventDefault(); rateCard('good'); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentCard, revealed, rateCard]);

  const currentDoc = currentCard?.docId ? docs.find(d => d.id === currentCard.docId) : undefined;

  if (!allCards.length) {
    return (
      <div className="fc-summary" role="region" aria-label={t('主动回忆闪卡')}>
        <span className="fc-summary-icon" aria-hidden="true"><Sparkles size={22} /></span>
        <h3>{t('还没有可自测的闪卡')}</h3>
        <p>{t('在讲义页边提问、保存笔记（支持 :: 速记问答卡）或完成一次薄弱点诊断后，系统会自动生成间隔复习闪卡队列。')}</p>
      </div>
    );
  }

  return (
    <section className="fc-shell" aria-label={t('主动回忆闪卡自测')}>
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
        <div className="fc-filter-group" role="group" aria-label={t('闪卡队列筛选')}>
          <button type="button" className="fc-filter-btn" aria-pressed={effectiveFilter === 'due'} onClick={() => resetSession('due')}>
            {t('今日到期')} ({dailyStats.dueCount})
          </button>
          <button type="button" className="fc-filter-btn" aria-pressed={effectiveFilter === 'weak'} onClick={() => resetSession('weak')}>
            {t('薄弱突破')} ({dailyStats.weakCount})
          </button>
          <button type="button" className="fc-filter-btn" aria-pressed={effectiveFilter === 'qa'} onClick={() => resetSession('qa')}>
            {t('课堂问答')} ({allCards.filter(c => c.source === 'qa').length})
          </button>
          <button type="button" className="fc-filter-btn" aria-pressed={effectiveFilter === 'note'} onClick={() => resetSession('note')}>
            {t('笔记卡片')} ({allCards.filter(c => c.source === 'note').length})
          </button>
          <button type="button" className="fc-filter-btn" aria-pressed={effectiveFilter === 'all'} onClick={() => resetSession('all')}>
            {t('全部卡片')} ({allCards.length})
          </button>
        </div>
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
            <button type="button" className="fc-link-btn" onClick={() => resetSession('all')}>
              <RotateCcw size={14} aria-hidden="true" />
              {t('复习全部卡片')}
            </button>
            {dailyStats.weakCount > 0 && (
              <button type="button" className="fc-link-btn" onClick={() => resetSession('weak')}>
                <Flame size={14} aria-hidden="true" />
                {t('专攻薄弱卡片')}
              </button>
            )}
          </div>
        </div>
      ) : (
        <article className="fc-card" aria-live="polite">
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
              showHint
                ? <div className="fc-hint-box">{currentCard.hint}</div>
                : (
                  <button type="button" className="fc-hint-toggle" onClick={() => setShowHint(true)}>
                    <Lightbulb size={13} aria-hidden="true" />
                    {t('显示提示')}
                  </button>
                )
            )}
          </div>

          {!revealed ? (
            <div className="fc-reveal-bar">
              <span className="fc-queue-counter">{t('按 Space 翻面查看讲解')}</span>
              <button type="button" className="fc-reveal-btn" onClick={() => setRevealed(true)}>
                <Eye size={16} aria-hidden="true" />
                {t('翻面查看答案')}
                <kbd className="fc-kbd">Space</kbd>
              </button>
            </div>
          ) : (
            <div className="fc-face-back">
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
                <button type="button" className="fc-rate-btn" data-rating="again" onClick={() => rateCard('again')}>
                  <strong>{t('遗忘')} <kbd className="fc-kbd">1</kbd></strong>
                  <small>{t('本轮重练 · {0}', { 0: previewNextIntervalLabel(currentCard.schedule, currentCard.id, 'again', locale, clock) })}</small>
                </button>
                <button type="button" className="fc-rate-btn" data-rating="hard" onClick={() => rateCard('hard')}>
                  <strong>{t('模糊')} <kbd className="fc-kbd">2</kbd></strong>
                  <small>{previewNextIntervalLabel(currentCard.schedule, currentCard.id, 'hard', locale, clock)}</small>
                </button>
                <button type="button" className="fc-rate-btn" data-rating="good" onClick={() => rateCard('good')}>
                  <strong>{t('掌握')} <kbd className="fc-kbd">3</kbd></strong>
                  <small>{previewNextIntervalLabel(currentCard.schedule, currentCard.id, 'good', locale, clock)}</small>
                </button>
              </div>
            </div>
          )}
        </article>
      )}
    </section>
  );
}
