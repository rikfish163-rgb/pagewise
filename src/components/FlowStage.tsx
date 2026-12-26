'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import {
  BookOpen,
  Check,
  CircleCheck,
  Flag,
  GitBranch,
  MoreHorizontal,
  RotateCw,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AutoPilotBudgetMinutes,
  AutoPilotFlowPlan,
  AutoPilotFlowStep,
  AutoPilotStepKind,
  LumenState,
  MemoryFeedbackAction,
  MemoryFeedbackRequest,
  MemoryInsightsResponse,
  TodayReviewItem,
  TopicMasteryDelta,
} from '@/lib/v4-memory-contract';
import type { StudyDoc } from '@/lib/workspace-model';
import type { StudyNote } from '@/lib/notebook-model';
import type { StudyFlashcard } from '@/lib/flashcards-model';
import type { FlowAction, FlowExecution } from './Workspace';
import { shouldTriggerMasteryJump } from '@/lib/lumen-state';
import {
  EASE_GALLERY,
  SPRING_GENTLE,
  SPRING_SNAPPY,
  resolveMotionTransition,
} from '@/lib/motion-tokens';
import { noteExcerpt, noteNumber } from '@/lib/notebook-model';
import { docTitle } from '@/lib/study-search';
import { useLocale } from './LocaleProvider';
import LumenRing from './LumenRing';
import MarkdownAnswer from './MarkdownAnswer';
import { showToast } from './GentleToast';
import './flow-stage.css';

export type FlowStageProps = {
  open: boolean;
  plan: AutoPilotFlowPlan;
  currentIndex: number;
  execution?: FlowExecution;
  startedAt?: number;
  flashcards?: readonly StudyFlashcard[];
  onAction?: (action: FlowAction) => void;
  insights?: MemoryInsightsResponse | null;
  docs: readonly StudyDoc[];
  notes: readonly StudyNote[];
  focusActive?: boolean;
  onAdvance: (nextIndex: number) => void;
  onChangeBudget?: (budget: AutoPilotBudgetMinutes) => void;
  onOpenSource: (step: AutoPilotFlowStep) => void;
  onFeedback?: (req: MemoryFeedbackRequest) => Promise<void>;
  onRateStep?: (step: AutoPilotFlowStep, rating: 'again' | 'hard' | 'good' | 'easy') => Promise<TopicMasteryDelta | null>;
  onMasteryDelta?: (delta: TopicMasteryDelta) => void;
  onComplete: () => void;
  onClose: () => void;
};

type StepStageMeta = {
  labelKey: string;
  tone: 'warm' | 'cool' | 'cool-dashed';
};

const STEP_STAGE_META: Readonly<Record<AutoPilotStepKind, StepStageMeta>> = {
  prereq_warmup: { labelKey: '前置唤醒', tone: 'warm' },
  repair_quiz: { labelKey: '卡点快测', tone: 'warm' },
  retain_card: { labelKey: '防遗忘', tone: 'cool' },
  cold_probe: { labelKey: '新课摸底', tone: 'cool-dashed' },
};

const BUDGET_OPTIONS: readonly AutoPilotBudgetMinutes[] = [3, 10, 25];
const L2_COOLDOWN_MS = 60_000;

function deriveStepRingState(step: AutoPilotFlowStep | undefined, offline: boolean): LumenState {
  if (offline) return 'offline';
  if (!step) return 'all_caught_up';
  if (step.kind === 'prereq_warmup' || step.kind === 'repair_quiz') return 'needs_repair';
  if (step.kind === 'cold_probe') return 'cold_start_probe';
  return 'due_retain';
}

function findMatchingInsight(
  step: AutoPilotFlowStep | undefined,
  insights: MemoryInsightsResponse | null | undefined,
): TodayReviewItem | undefined {
  if (!step || !insights) return undefined;
  const pool = [...(insights.todayQueue ?? []), ...(insights.extraRecommended ?? [])];
  if (step.topicKey) {
    const exact = pool.find(
      item => item.course === step.course && item.topicKey === step.topicKey,
    );
    if (exact) return exact;
    const byRoot = pool.find(
      item => item.course === step.course && item.rootCause?.topicKey === step.topicKey,
    );
    if (byRoot) return byRoot;
  }
  return undefined;
}

function findMatchingNote(
  step: AutoPilotFlowStep | undefined,
  notes: readonly StudyNote[],
): StudyNote | undefined {
  if (!step) return undefined;
  if (step.docId) {
    const byDocAndPage = notes.find(note =>
      note.sources?.some(
        src => src.docId === step.docId && (!step.page || src.page === step.page),
      ),
    );
    if (byDocAndPage) return byDocAndPage;
  }
  const needle = step.topic?.trim().toLowerCase();
  if (needle) {
    return notes.find(
      note =>
        note.title.toLowerCase().includes(needle)
        || note.body.toLowerCase().includes(needle),
    );
  }
  return undefined;
}

function buildStepPrompt(
  step: AutoPilotFlowStep,
  matchedInsight: TodayReviewItem | undefined,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  if (step.kind === 'prereq_warmup') {
    return t('试着用自己的话复述「{0}」的核心思路，再对照原页核对关键条件。', {
      0: step.topic || step.course,
    });
  }
  if (step.kind === 'cold_probe') {
    return t('不翻讲义，你能说出「{0}」的核心结论或适用条件吗？', {
      0: step.topic || step.course,
    });
  }
  if (step.kind === 'repair_quiz') {
    return t('围绕「{0}」，先独立想一遍最容易出错的边界或推导步骤。', {
      0: step.topic || step.course,
    });
  }
  return t('先在脑海里主动回忆「{0}」的关键结论，再翻面核对。', {
    0: step.topic || step.course,
  });
}

function buildStepAnswer(
  step: AutoPilotFlowStep,
  matchedInsight: TodayReviewItem | undefined,
  matchedNote: StudyNote | undefined,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  const parts: string[] = [];
  if (matchedInsight?.latestMisconception) {
    parts.push(`**${t('常见误区')}**：${matchedInsight.latestMisconception}`);
  }
  if (matchedNote?.body) {
    const excerpt = noteExcerpt(matchedNote.body);
    if (excerpt) {
      parts.push(`> ${noteNumber(matchedNote.number)} ${matchedNote.title || t('未命名笔记')}：${excerpt}`);
    }
  }
  if (parts.length === 0) {
    parts.push(t('点右上角「查看原页」可核对讲义推导细节。'));
  }
  return parts.join('\n\n');
}

export default function FlowStage({
  open,
  plan,
  currentIndex,
  execution,
  startedAt,
  flashcards = [],
  onAction,
  insights,
  docs,
  notes,
  focusActive = false,
  onAdvance,
  onChangeBudget,
  onOpenSource,
  onFeedback,
  onRateStep,
  onMasteryDelta,
  onComplete,
  onClose,
}: FlowStageProps) {
  const { t } = useLocale();
  const reducedMotion = Boolean(useReducedMotion());
  const titleId = useId();

  const localPlan = plan;
  const [fallbackStartedAt] = useState(() => Date.now());
  const effectiveStartedAt = startedAt ?? fallbackStartedAt;
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [warmEdgeStepId, setWarmEdgeStepId] = useState<string | null>(null);
  const [ringSettling, setRingSettling] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const seenDeltaKeysRef = useRef<Set<string>>(new Set());
  const lastL2AtRef = useRef<number>(0);
  const warmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const menuRef = useRef<HTMLDetailsElement | null>(null);

  useEffect(() => {
    if (!open || execution?.completedAt) return;
    const id = window.setInterval(() => setClockNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [open, execution?.completedAt]);

  useEffect(() => {
    return () => {
      if (warmTimerRef.current) {
        clearTimeout(warmTimerRef.current);
        warmTimerRef.current = null;
      }
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
    };
  }, []);

  const totalSteps = execution?.queue.length ?? localPlan.steps.length;
  const clampedIndex = Math.max(0, Math.min(currentIndex, totalSteps));
  const isComplete = open && (totalSteps === 0 || clampedIndex >= totalSteps);
  const occurrence = execution?.queue[clampedIndex];
  const activeStep = !isComplete ? (occurrence?.step ?? localPlan.steps[clampedIndex]) : undefined;
  const nextStep = !isComplete ? (execution ? execution.queue[clampedIndex + 1]?.step : localPlan.steps[clampedIndex + 1]) : undefined;
  const revealed = execution?.phase === 'revealed' || execution?.phase === 'remediation';
  const showingRemediation = execution?.phase === 'remediation';
  const showingWarmEdge = Boolean(activeStep && warmEdgeStepId === activeStep.id);
  const content = activeStep ? flashcards.find(card => activeStep.cardId
    ? card.id === activeStep.cardId
    : card.project === activeStep.course && Boolean(activeStep.topicKey) && card.topicKey === activeStep.topicKey) : undefined;
  const canRate = Boolean(content?.back.trim() || execution?.sourceChecked);
  const canOpenSource = Boolean(activeStep && (activeStep.docId || activeStep.sourceDeepLink || docs.some(doc => doc.course === activeStep.course)));
  const remainingSeconds = execution
    ? execution.queue.slice(clampedIndex).reduce((total,item)=>total+(execution.results[item.occurrenceId] ? 0 : item.step.estimatedSeconds),0)
    : localPlan.steps.slice(clampedIndex).reduce((total,step)=>total+step.estimatedSeconds,0);
  const retryScheduled = Boolean(occurrence && !occurrence.retry
    && execution?.queue.some(item => item.retry && item.learningItemKey === occurrence.learningItemKey));
  const positiveItems = execution?.queue.filter(item => {
    const rating = execution.results[item.occurrenceId];
    return rating === 'hard' || rating === 'good' || rating === 'easy';
  }) ?? [];
  const stats = {
    repaired: new Set(positiveItems.filter(item => item.step.kind === 'repair_quiz' || item.step.kind === 'prereq_warmup').map(item => item.learningItemKey)).size,
    retained: new Set(positiveItems.filter(item => item.step.kind === 'retain_card' || item.step.kind === 'cold_probe').map(item => item.learningItemKey)).size,
  };

  const matchedInsight = useMemo(
    () => findMatchingInsight(activeStep, insights),
    [activeStep, insights],
  );
  const matchedNote = useMemo(
    () => findMatchingNote(activeStep, notes),
    [activeStep, notes],
  );
  const matchedDoc = useMemo(
    () => (activeStep?.docId ? docs.find(d => d.id === activeStep.docId) : undefined),
    [activeStep, docs],
  );

  const progressFraction = totalSteps > 0 ? Math.min(1, clampedIndex / totalSteps) : 1;
  const ringState: LumenState = isComplete
    ? 'all_caught_up'
    : deriveStepRingState(activeStep, localPlan.offline);

  const triggerL2IfEligible = useCallback(
    (delta: TopicMasteryDelta, dedupeKey: string) => {
      onMasteryDelta?.(delta);
      const now = Date.now();
      const canSpark =
        now - lastL2AtRef.current >= L2_COOLDOWN_MS
        && shouldTriggerMasteryJump(delta, {
          seenDedupeKeys: seenDeltaKeysRef.current,
          dedupeKey,
        });
      if (canSpark) {
        lastL2AtRef.current = now;
        setRingSettling(false);
        if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
        settleTimerRef.current = setTimeout(() => {
          setRingSettling(false);
          settleTimerRef.current = null;
        }, 620);
        setRingSettling(true);
      }
    },
    [onMasteryDelta],
  );

  const handleReveal = useCallback(() => {
    if (!activeStep) return;
    onAction?.('reveal');
  }, [activeStep, onAction]);

  const handlePositiveRating = useCallback(
    (rating: 'hard' | 'good' | 'easy') => {
      if (!activeStep || !canRate || (occurrence && execution?.results[occurrence.occurrenceId])) return;
      const ratedStep = activeStep;
      onAction?.(rating);
      setLiveAnnouncement(
        t('已巩固 {0}/{1}', { 0: Math.min(clampedIndex + 1, totalSteps), 1: totalSteps }),
      );

      const dedupeKey = `flow:${occurrence?.occurrenceId ?? ratedStep.id}:${rating}`;
      if (onRateStep) {
        void onRateStep(ratedStep, rating)
          .then(realDelta => {
            if (realDelta) {
              triggerL2IfEligible(realDelta, dedupeKey);
            }
          })
          .catch(() => {
            showToast({ tone: 'error', message: t('复习记录同步失败，稍后将自动重试。') });
          });
      }

      if (!onAction) onAdvance(clampedIndex + 1);
    },
    [
      activeStep,
      clampedIndex,
      matchedInsight?.masteryPct,
      matchedInsight?.retrievabilityPct,
      onAdvance,
      onRateStep,
      canRate,
      occurrence,
      execution,
      onAction,
      t,
      totalSteps,
      triggerL2IfEligible,
    ],
  );

  const handleGotIt = useCallback(() => {
    handlePositiveRating('good');
  }, [handlePositiveRating]);

  const handleNotYet = useCallback(() => {
    if (!activeStep || !canRate || (occurrence && execution?.results[occurrence.occurrenceId])) return;
    const ratedStep = activeStep;
    // Non-punitive: 1px warm-ink outline for 240ms (zero red, zero shake) + inline gentle explanation.
    onAction?.('again');
    setWarmEdgeStepId(ratedStep.id);
    if (warmTimerRef.current) clearTimeout(warmTimerRef.current);
    warmTimerRef.current = setTimeout(() => {
      setWarmEdgeStepId(null);
      warmTimerRef.current = null;
    }, 240);

    setLiveAnnouncement(t(occurrence?.retry ? '继续下一步' : '没关系，已安排稍后再见一次'));

    if (onRateStep) {
      void onRateStep(ratedStep, 'again').catch(() => {
        showToast({ tone: 'error', message: t('复习记录同步失败，稍后将自动重试。') });
      });
    }
  }, [activeStep, canRate, occurrence, execution, onAction, onRateStep, t]);

  const handleContinueAfterRemediation = useCallback(() => {
    if (onAction) onAction('continue');
    else onAdvance(clampedIndex + 1);
  }, [clampedIndex, onAdvance, onAction]);

  const handleEscapeFeedback = useCallback(
    (action: MemoryFeedbackAction | 'skip') => {
      if (!activeStep) return;
      if (menuRef.current) menuRef.current.open = false;

      if (action === 'skip') {
        if (onAction) onAction('skip');
        else onAdvance(clampedIndex + 1);
        return;
      }

      if (!onFeedback || !activeStep.topicKey) onAction?.(action);

      const label =
        action === 'confirm_mastered'
          ? t('已将「{0}」标记为已掌握。', { 0: activeStep.topic || activeStep.course })
          : t('已收到，之后不再重点推荐「{0}」。', {
              0: activeStep.topic || activeStep.course,
            });
      showToast({ tone: 'info', message: label });
      setLiveAnnouncement(label);

      if (onFeedback && activeStep.topicKey) {
        void onFeedback({
          course: activeStep.course,
          topicKey: activeStep.topicKey,
          action,
        }).catch(() => {
          showToast({ tone: 'error', message: t('反馈提交失败，请重试。') });
        });
      }
    },
    [activeStep, clampedIndex, onAction, onAdvance, onFeedback, t],
  );

  // Full keyboard control — always responsive & interruptible (never blocked by animations).
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (isComplete) {
        if (event.key === 'Enter') {
          event.preventDefault();
          onComplete();
        }
        return;
      }
      if (!activeStep) return;

      if (showingRemediation) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleContinueAfterRemediation();
        }
        return;
      }

      if (!revealed) {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault();
          handleReveal();
        }
        return;
      }

      // Unified 1-4 FSRS keyboard scale (matching FlashcardSession):
      // 1 = again (还没稳), 2 = hard (吃力), 3 / Enter = good (拿下了), 4 = easy (轻松)
      if (event.key === '1') {
        event.preventDefault();
        handleNotYet();
      } else if (event.key === '2') {
        event.preventDefault();
        handlePositiveRating('hard');
      } else if (event.key === '3' || event.key === 'Enter') {
        event.preventDefault();
        handlePositiveRating('good');
      } else if (event.key === '4') {
        event.preventDefault();
        handlePositiveRating('easy');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeStep,
    handleContinueAfterRemediation,
    handleNotYet,
    handlePositiveRating,
    handleReveal,
    isComplete,
    onClose,
    onComplete,
    open,
    revealed,
    showingRemediation,
  ]);

  if (!open) return null;

  const cardTransition = resolveMotionTransition(SPRING_GENTLE, reducedMotion);
  const exitTransition = reducedMotion
    ? { duration: 0 }
    : { duration: 0.16, ease: EASE_GALLERY };
  const ceremonyTransition = reducedMotion
    ? { duration: 0 }
    : { duration: 0.42, ease: EASE_GALLERY };

  const elapsedMinutes = Math.max(
    0,
    Math.round(Math.max(0, (execution?.completedAt ?? clockNow) - effectiveStartedAt) / 60_000),
  );

  const stageMeta = activeStep ? STEP_STAGE_META[activeStep.kind] : null;
  const nextStageMeta = nextStep ? STEP_STAGE_META[nextStep.kind] : null;
  const provenance = activeStep
    ? [
        matchedDoc ? docTitle(matchedDoc) : activeStep.course,
        activeStep.page ? t('第 {0} 页', { 0: activeStep.page }) : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    <m.div
      className="flow-stage"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-complete={isComplete ? 'true' : undefined}
      initial={false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={resolveMotionTransition(SPRING_SNAPPY, reducedMotion)}
    >
      {/* Whisper-quiet architectural surface wash (hidden on pure white/black, zero infinite loops) */}
      <div className="fs-haze" aria-hidden="true" />

      {/* Live screen-reader progress & mastery updates (never steals focus) */}
      <span className="fs-sr-only" role="status" aria-live="polite">
        {liveAnnouncement}
      </span>

      <header className="fs-topbar">
        <div className="fs-topbar-left">
          <h2 id={titleId} className="fs-title">
            {localPlan.courseScope ? localPlan.courseScope : t('今日心流')}
          </h2>
          {localPlan.offline && (
            <>
              <span className="fs-meta-sep" aria-hidden="true">·</span>
              <span className="fs-offline-tag">{t('离线模式 · 本地闪卡可用')}</span>
            </>
          )}
          {!isComplete && (
            <>
              <span className="fs-meta-sep" aria-hidden="true">·</span>
              <span className="fs-remaining-estimate" title={t('复习时间预算')}>
                {t('{0} 分钟', { 0: Math.ceil(remainingSeconds / 60) })}
              </span>
            </>
          )}
        </div>

        {onChangeBudget && !isComplete && (
          <div className="fs-budget-pills" role="group" aria-label={t('复习时间预算')}>
            {BUDGET_OPTIONS.map(mins => (
              <button
                key={mins}
                type="button"
                className="fs-budget-btn"
                aria-pressed={localPlan.budgetMinutes === mins}
                onClick={() => onChangeBudget(mins)}
              >
                {t('{0} 分钟', { 0: mins })}
              </button>
            ))}
          </div>
        )}

        <div className="fs-topbar-right">
          {!isComplete && (
            <div className={`fs-ring-wrap${ringSettling && !reducedMotion ? ' is-settling' : ''}`}>
              <LumenRing
                size={36}
                state={ringState}
                progress={progressFraction}
                quiet={focusActive}
                layoutId="lumen-ring-hero"
                label={`${Math.min(clampedIndex + 1, totalSteps)}/${totalSteps}`}
                ariaLabel={t('心流进度 {0}/{1}', {
                  0: Math.min(clampedIndex + 1, totalSteps),
                  1: totalSteps,
                })}
              />
            </div>
          )}

          {!isComplete && activeStep && (
            <details ref={menuRef} className="fs-escape-menu">
              <summary className="fs-icon-btn" aria-label={t('当前步骤操作')}>
                <MoreHorizontal size={16} aria-hidden="true" />
              </summary>
              <div className="fs-escape-popover pw-glass-2">
                <button
                  type="button"
                  onClick={() => handleEscapeFeedback('confirm_mastered')}
                >
                  <CircleCheck size={14} aria-hidden="true" />
                  {t('我已经会了')}
                </button>
                <button
                  type="button"
                  onClick={() => handleEscapeFeedback('dismiss_false_positive')}
                >
                  <Flag size={14} aria-hidden="true" />
                  {t('判断有误')}
                </button>
                <button
                  type="button"
                  onClick={() => handleEscapeFeedback('skip')}
                >
                  <SkipForward size={14} aria-hidden="true" />
                  {t('跳过这一步')}
                </button>
              </div>
            </details>
          )}

          <button
            type="button"
            className="fs-icon-btn"
            aria-label={t('退出心流')}
            onClick={onClose}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="fs-canvas">
        {isComplete ? (
          <m.section
            className="fs-ceremony"
            aria-label={t('心流完成总结')}
            initial={false}
            animate={{ opacity: 1, y: 0 }}
            transition={ceremonyTransition}
          >
            <div className="fs-ceremony-ring">
              <LumenRing
                size={108}
                state="all_caught_up"
                progress={1}
                quiet
                layoutId="lumen-ring-hero"
                label={<Check size={28} aria-hidden="true" />}
                ariaLabel={t('今日心流已完成')}
              />
            </div>

            <m.div
              className="fs-ceremony-card"
              initial={false}
              animate={{ opacity: 1, y: 0 }}
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : { duration: 0.36, delay: 0.25, ease: EASE_GALLERY }
              }
            >
              <h3>{t('今日心流已完成')}</h3>
              <ul className="fs-ceremony-metrics">
                <li>
                  <span>{t('修补卡点')}</span>
                  <strong>{stats.repaired}</strong>
                </li>
                <li>
                  <span>{t('巩固回忆')}</span>
                  <strong>{stats.retained}</strong>
                </li>
                <li>
                  <span>{t('用时约')}</span>
                  <strong>{t('{0} 分钟', { 0: elapsedMinutes })}</strong>
                </li>
              </ul>
              <div className="fs-ceremony-actions">
                <button
                  type="button"
                  className="fs-primary-btn"
                  onClick={onComplete}
                >
                  {t('合上书')}
                </button>
                {onChangeBudget && (
                  <button
                    type="button"
                    className="fs-secondary-btn"
                    onClick={() => onChangeBudget(3)}
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    {t('再来 3 分钟')}
                  </button>
                )}
              </div>
            </m.div>
          </m.section>
        ) : activeStep && stageMeta ? (
          <div className="fs-deck">
            <AnimatePresence mode="popLayout" initial={false}>
              <m.article
                key={occurrence?.occurrenceId ?? activeStep.id}
                className={`fs-card${showingWarmEdge ? ' is-warm-edge' : ''}`}
                data-kind={activeStep.kind}
                initial={reducedMotion ? false : { opacity: 0, y: 10, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: -20, transition: exitTransition }}
                transition={cardTransition}
              >
                <div className="fs-card-head">
                  <span className="fs-stage-chip">
                    <span className="fs-stage-dot" data-tone={stageMeta.tone} aria-hidden="true" />
                    {t(stageMeta.labelKey)}
                  </span>
                  {provenance && (
                    <>
                      <span className="fs-meta-sep" aria-hidden="true">·</span>
                      <span className="fs-provenance">{provenance}</span>
                    </>
                  )}
                  {(activeStep.docId || activeStep.sourceDeepLink) && (
                    <button
                      type="button"
                      className="fs-source-btn"
                      onClick={() => onOpenSource(activeStep)}
                    >
                      <BookOpen size={13} aria-hidden="true" />
                      {t('查看原页')}
                    </button>
                  )}
                </div>

                <div className="fs-card-body">
                  <h3 className="fs-card-topic">{activeStep.topic || activeStep.course}</h3>
                  <p className="fs-card-reason">{activeStep.reason}</p>

                  {matchedInsight?.rootCause && activeStep.kind === 'repair_quiz' && (
                    <div className="fs-root-hint">
                      <GitBranch size={13} aria-hidden="true" />
                      <span>
                        <strong>{t('先修根因')}：</strong>
                        {matchedInsight.rootCause.topic} — {matchedInsight.rootCause.reason}
                      </span>
                    </div>
                  )}

                  <div className="fs-prompt-box">
                    <p>{content?.front || buildStepPrompt(activeStep, matchedInsight, t)}</p>
                  </div>

                  {revealed && (
                    <m.div
                      className="fs-answer-box"
                      initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={resolveMotionTransition(SPRING_GENTLE, reducedMotion)}
                    >
                      <MarkdownAnswer
                        content={content?.back || buildStepAnswer(activeStep, matchedInsight, matchedNote, t)}
                      />
                    </m.div>
                  )}

                  {showingRemediation && (
                    <div className="fs-remediation" role="status">
                      <p>{retryScheduled ? t('没关系，已安排稍后再见一次。可以先回看原页推导，或继续下一张。') : t('点右上角「查看原页」可核对讲义推导细节。')}</p>
                      <div className="fs-remediation-actions">
                        {(activeStep.docId || activeStep.sourceDeepLink) && (
                          <button
                            type="button"
                            className="fs-secondary-btn"
                            onClick={() => onOpenSource(activeStep)}
                          >
                            <BookOpen size={14} aria-hidden="true" />
                            {t('回看原页')}
                          </button>
                        )}
                        <button
                          type="button"
                          className="fs-primary-btn"
                          onClick={handleContinueAfterRemediation}
                        >
                          {t('继续下一步')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <footer className="fs-card-footer">
                  {!revealed ? (
                    <button
                      type="button"
                      className="fs-reveal-btn"
                      onClick={handleReveal}
                    >
                      <RotateCw size={15} aria-hidden="true" />
                      <span>{t('翻面查看解析')}</span>
                      <kbd aria-hidden="true">Space</kbd>
                    </button>
                  ) : showingRemediation ? (
                    <button
                      type="button"
                      className="fs-reveal-btn"
                      onClick={handleContinueAfterRemediation}
                    >
                      <span>{t('继续下一步')}</span>
                      <kbd aria-hidden="true">Enter</kbd>
                    </button>
                  ) : canRate ? (
                    <div className="fs-tier-actions">
                      <button
                        type="button"
                        className="fs-tier-btn is-not-yet"
                        onClick={handleNotYet}
                      >
                        <span>{t('还没稳')}</span>
                        <kbd aria-hidden="true">1</kbd>
                      </button>
                      <button
                        type="button"
                        className="fs-tier-btn is-got-it"
                        onClick={handleGotIt}
                      >
                        <span>{t('拿下了')}</span>
                        <kbd aria-hidden="true">3</kbd>
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="fs-reveal-btn" onClick={() => canOpenSource ? onOpenSource(activeStep) : handleEscapeFeedback('skip')}>
                      <BookOpen size={15} aria-hidden="true"/><span>{t(canOpenSource ? '回看原页' : '跳过这一步')}</span>
                    </button>
                  )}
                </footer>
              </m.article>
            </AnimatePresence>

            {nextStep && nextStageMeta && (
              <div className="fs-next-card-peek" aria-hidden="true">
                <span className="fs-peek-kicker">Next</span>
                <span className="fs-meta-sep">·</span>
                <span className="fs-stage-dot" data-tone={nextStageMeta.tone} />
                <span className="fs-peek-label">{t(nextStageMeta.labelKey)}</span>
                <span className="fs-meta-sep">·</span>
                <span className="fs-peek-topic">{nextStep.topic || nextStep.course}</span>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </m.div>
  );
}
