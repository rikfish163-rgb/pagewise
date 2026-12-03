'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { localMemoryTask, type Gateway } from './Magpie';
import { chargeLimit, type CreditAccount } from './useStudyCredits';
import type { IndexJob, ModelTask, ProjectMemoryView, TopicCard } from '../lib/learning-memory';

export const MEMORY_PREFERENCE_KEY = 'pagewise:automatic-memory';
export const MEMORY_BACKOFF_MS = [1200, 4000, 12000] as const;
export const MEMORY_MAX_CONSECUTIVE_FAILURES = 3;
export const MEMORY_BUSY_RETRY_MS = 10_000;

export class MemoryQuoteChangedError extends Error {
  constructor(message = '报价已变更，请核对最新上限后重试。') {
    super(message);
    this.name = 'MemoryQuoteChangedError';
  }
}

export type MemoryRun = {
  loading: boolean;
  error?: string;
  busy?: boolean;
  creditsCharged?: number;
  retryCap?: number;
  signature?: string;
  failures?: number;
  retryingAt?: number;
  pausedHidden?: boolean;
};

/**
 * Computes the next background drain delay in milliseconds.
 * - busy: 10s
 * - 0 consecutive failures (draining next remaining batch): 1.2s
 * - 1 consecutive failure: 4s
 * - 2 consecutive failures: 12s
 * - >= 3 consecutive failures: null (halts auto-retry for this model signature)
 */
export function nextMemoryRetryDelay(consecutiveFailures: number, busy = false): number | null {
  if (busy) return MEMORY_BUSY_RETRY_MS;
  if (!Number.isInteger(consecutiveFailures) || consecutiveFailures < 0 || consecutiveFailures >= MEMORY_MAX_CONSECUTIVE_FAILURES) {
    return null;
  }
  return MEMORY_BACKOFF_MS[consecutiveFailures] ?? null;
}

type FailedIndexAttempt = {
  signature: string;
  body: {
    requestId: string;
    course: string;
    model?: string;
    threadId?: string;
    maxCredits?: number;
    source?: string;
    revision?: string;
    reasoningEffort?: string;
    speed?: string;
  };
};

export type UseProjectMemoryOptions = {
  gateway: Gateway | null;
  personalRevision?: string;
  personalModel?: string;
  settings: Record<string, unknown>;
  modelSignature: string;
  freeQuestion: boolean;
  memoryReady: boolean;
  memoryLimit: number;
  refreshQuote: () => Promise<CreditAccount | null>;
  localTask?: (gateway: Gateway, task: ModelTask) => Promise<string>;
};

export type UseProjectMemoryResult = {
  automatic: boolean;
  personalAutomatic: boolean;
  siteAutomatic: boolean;
  toggleAutomatic: () => void;
  revision: number;
  views: Record<string, ProjectMemoryView>;
  runs: Record<string, MemoryRun>;
  runFor: (course: string) => MemoryRun | undefined;
  load: (course: string) => Promise<ProjectMemoryView>;
  analyze: (course: string, priorityThread?: string, limit?: number) => Promise<void>;
  enqueue: (course: string, priorityThread?: string, limit?: number) => void;
  mark: (course: string, card: TopicCard, mastered: boolean) => Promise<void>;
  invalidate: (course?: string) => void;
};

async function studyRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/study${url}`, init);
  const data = await res.json().catch(() => ({ error: '服务暂时无法响应，请稍后重试。' })) as {
    error?: string | { message?: string };
    message?: string;
    code?: string;
  };
  if (res.status === 401) throw new Error('请先登录，以保存讲义和讨论。');
  if (res.status === 409 && data.code === 'quote_changed') {
    throw new MemoryQuoteChangedError('报价已变更，请核对最新上限后重试。');
  }
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : data.error?.message || data.message || '操作失败，请重试。');
  }
  return data as T;
}

const postJson = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

function isDocumentHidden(): boolean {
  return typeof document !== 'undefined' && document.hidden === true;
}

export function useProjectMemory(options: UseProjectMemoryOptions): UseProjectMemoryResult {
  const {
    gateway,
    personalRevision,
    personalModel,
    settings,
    modelSignature,
    freeQuestion,
    memoryReady,
    memoryLimit,
    refreshQuote,
    localTask = localMemoryTask,
  } = options;

  const [personalAutomatic, setPersonalAutomatic] = useState(true);
  // Site model automatic consent is strictly session-scoped (never loaded from localStorage).
  const [siteAutomatic, setSiteAutomatic] = useState(false);
  const personalAutomaticRef = useRef(true);
  const siteAutomaticRef = useRef(false);
  const automatic = freeQuestion ? personalAutomatic : siteAutomatic;
  const automaticRef = useRef(automatic);
  automaticRef.current = automatic;

  const [revision, setRevision] = useState(0);
  const [views, setViews] = useState<Record<string, ProjectMemoryView>>({});
  const [runs, setRuns] = useState<Record<string, MemoryRun>>({});

  const inFlight = useRef(new Set<string>());
  const failedIndexes = useRef(new Map<string, FailedIndexAttempt>());
  const failureCounts = useRef(new Map<string, number>());
  const drainTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const pendingDrain = useRef(new Map<string, { priorityThread?: string }>());
  const mounted = useRef(true);

  const currentModel = useRef(modelSignature);
  useLayoutEffect(() => {
    currentModel.current = modelSignature;
    return () => { currentModel.current = ''; };
  }, [modelSignature]);

  const latestConfig = useRef({
    gateway,
    personalRevision,
    personalModel,
    settings,
    modelSignature,
    freeQuestion,
    memoryReady,
    memoryLimit,
    refreshQuote,
    localTask,
  });
  latestConfig.current = {
    gateway,
    personalRevision,
    personalModel,
    settings,
    modelSignature,
    freeQuestion,
    memoryReady,
    memoryLimit,
    refreshQuote,
    localTask,
  };

  useEffect(() => {
    mounted.current = true;
    const timers = drainTimers.current;
    try {
      personalAutomaticRef.current = localStorage.getItem(MEMORY_PREFERENCE_KEY) !== 'off';
    } catch { /* Keep default session preference when storage is unavailable. */ }
    setPersonalAutomatic(personalAutomaticRef.current);
    return () => {
      mounted.current = false;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const clearTimer = useCallback((course: string) => {
    const existing = drainTimers.current.get(course);
    if (existing !== undefined) {
      clearTimeout(existing);
      drainTimers.current.delete(course);
    }
  }, []);

  const clearAllTimers = useCallback(() => {
    for (const timer of drainTimers.current.values()) clearTimeout(timer);
    drainTimers.current.clear();
  }, []);

  const load = useCallback(async (course: string): Promise<ProjectMemoryView> => {
    const view = await studyRequest<ProjectMemoryView>('/memory?course=' + encodeURIComponent(course));
    if (mounted.current) {
      setViews(previous => ({ ...previous, [course]: view }));
    }
    return view;
  }, []);

  const invalidate = useCallback((course?: string) => {
    if (course) {
      setViews(previous => {
        if (!Object.hasOwn(previous, course)) return previous;
        const next = { ...previous };
        delete next[course];
        return next;
      });
    }
    setRevision(n => n + 1);
  }, []);

  const failureKey = (course: string, signature: string) => `${course}\0${signature}`;

  const runBatchRef = useRef<(course: string, opts?: { priorityThread?: string; limit?: number; isAuto?: boolean }) => Promise<void>>(
    async () => { /* initialized below */ },
  );

  const scheduleDrain = useCallback((course: string, delayMs: number, priorityThread?: string) => {
    clearTimer(course);
    if (!mounted.current || !automaticRef.current) return;
    pendingDrain.current.set(course, { priorityThread });

    if (isDocumentHidden()) {
      setRuns(previous => ({
        ...previous,
        [course]: { ...(previous[course] ?? { loading: false }), pausedHidden: true, retryingAt: undefined },
      }));
      return;
    }

    const retryingAt = Date.now() + delayMs;
    setRuns(previous => ({
      ...previous,
      [course]: { ...(previous[course] ?? { loading: false }), pausedHidden: false, retryingAt },
    }));

    const timer = setTimeout(() => {
      drainTimers.current.delete(course);
      if (!mounted.current || !automaticRef.current) return;
      if (isDocumentHidden()) {
        setRuns(previous => ({
          ...previous,
          [course]: { ...(previous[course] ?? { loading: false }), pausedHidden: true, retryingAt: undefined },
        }));
        return;
      }
      const queued = pendingDrain.current.get(course);
      void runBatchRef.current(course, { priorityThread: queued?.priorityThread, isAuto: true });
    }, delayMs);
    drainTimers.current.set(course, timer);
  }, [clearTimer]);

  const runBatch = useCallback(async (
    course: string,
    opts: { priorityThread?: string; limit?: number; isAuto?: boolean } = {},
  ) => {
    const cfg = latestConfig.current;
    const signature = cfg.modelSignature;
    const { priorityThread, isAuto = false } = opts;
    if (!course || currentModel.current !== signature || inFlight.current.has(course)) return;

    // For background auto-drain, enforce live consent and document visibility.
    if (isAuto) {
      const hasConsent = cfg.freeQuestion ? personalAutomaticRef.current : siteAutomaticRef.current;
      if (!hasConsent) {
        pendingDrain.current.delete(course);
        return;
      }
      if (isDocumentHidden()) {
        pendingDrain.current.set(course, { priorityThread });
        setRuns(previous => ({
          ...previous,
          [course]: { ...(previous[course] ?? { loading: false }), pausedHidden: true, retryingAt: undefined },
        }));
        return;
      }
    } else {
      // Manual invocation resets consecutive failure counter for this signature.
      failureCounts.current.delete(failureKey(course, signature));
      clearTimer(course);
    }

    let limit = opts.limit ?? cfg.memoryLimit;
    if (isAuto && !cfg.freeQuestion && opts.limit === undefined) {
      // Refresh site credit quote before automatic paid batch so memoryCap is strictly respected.
      const freshAccount = await cfg.refreshQuote();
      if (!mounted.current || currentModel.current !== signature || !siteAutomaticRef.current) return;
      limit = chargeLimit(freshAccount, 'memoryCap');
    }

    const previous = failedIndexes.current.get(course);
    const replay = previous?.signature === signature && (!priorityThread || previous.body.threadId === priorityThread)
      ? previous.body
      : undefined;

    if (!replay && (!cfg.memoryReady || (!cfg.freeQuestion && limit <= 0))) {
      pendingDrain.current.delete(course);
      return;
    }

    inFlight.current.add(course);
    clearTimer(course);
    setRuns(previousRuns => ({ ...previousRuns, [course]: { loading: true, signature } }));

    let token: string | undefined;
    let shouldContinueDrain = false;
    let wasBusy = false;
    let hadError = false;
    let quoteChanged = false;

    try {
      let charged: number | undefined;
      if (cfg.gateway) {
        const result = await studyRequest<{ job: IndexJob | null; busy?: boolean }>(
          '/memory/start',
          postJson({ course, threadId: priorityThread }),
        );
        wasBusy = !!result.busy;
        if (result.job) {
          token = result.job.token;
          const output = await cfg.localTask(cfg.gateway, result.job.task);
          await studyRequest('/memory/finish', postJson({ course, token, output }));
          token = undefined;
        }
      } else {
        const body: FailedIndexAttempt['body'] = replay ?? {
          requestId: crypto.randomUUID(),
          course,
          ...(priorityThread ? { threadId: priorityThread } : {}),
          ...(cfg.personalRevision
            ? { source: 'personal', revision: cfg.personalRevision, model: cfg.personalModel }
            : { ...cfg.settings, maxCredits: limit }),
        };
        failedIndexes.current.set(course, { signature, body });
        const result = await studyRequest<{ busy?: boolean; creditsCharged?: number }>('/memory/index', postJson(body));
        failedIndexes.current.delete(course);
        wasBusy = !!result.busy;
        charged = result.creditsCharged;
      }

      failureCounts.current.delete(failureKey(course, signature));
      if (mounted.current) {
        setRuns(previousRuns => ({
          ...previousRuns,
          [course]: { loading: false, busy: wasBusy, creditsCharged: charged, signature, failures: 0 },
        }));
      }
      shouldContinueDrain = true;
    } catch (error) {
      hadError = true;
      quoteChanged = error instanceof MemoryQuoteChangedError;
      if (quoteChanged) failedIndexes.current.delete(course);
      const retryCap = failedIndexes.current.get(course)?.body.maxCredits;
      if (token) void studyRequest('/memory/cancel', postJson({ course, token })).catch(() => {});

      const fKey = failureKey(course, signature);
      const nextFailures = (failureCounts.current.get(fKey) ?? 0) + 1;
      failureCounts.current.set(fKey, nextFailures);

      if (mounted.current) {
        setRuns(previousRuns => ({
          ...previousRuns,
          [course]: {
            loading: false,
            error: error instanceof Error ? error.message : '当前模型未能完成整理，可以稍后重试。',
            retryCap,
            signature,
            failures: nextFailures,
          },
        }));
      }
    } finally {
      if (!cfg.freeQuestion) await cfg.refreshQuote().catch(() => null);
      inFlight.current.delete(course);
      if (mounted.current) setRevision(n => n + 1);
    }

    if (!mounted.current || currentModel.current !== signature) return;

    // Refresh cached memory view and decide whether to continue background draining.
    const latestAuto = latestConfig.current.freeQuestion ? personalAutomaticRef.current : siteAutomaticRef.current;

    if (shouldContinueDrain) {
      try {
        const updatedView = await load(course);
        if (!mounted.current || currentModel.current !== signature) return;
        if (updatedView.remaining > 0 && latestAuto) {
          const delay = nextMemoryRetryDelay(0, wasBusy);
          if (delay !== null) scheduleDrain(course, delay);
        } else {
          pendingDrain.current.delete(course);
        }
      } catch {
        // Keep queue untouched; UI will show reload button if mounted.
      }
      return;
    }

    if (hadError) {
      // Never auto-retry across a quote_changed error: require explicit user review.
      if (quoteChanged || !latestAuto) {
        pendingDrain.current.delete(course);
        return;
      }
      const failures = failureCounts.current.get(failureKey(course, signature)) ?? 1;
      const delay = nextMemoryRetryDelay(failures, false);
      if (delay !== null) {
        scheduleDrain(course, delay, priorityThread);
      } else {
        pendingDrain.current.delete(course);
      }
    }
  }, [clearTimer, load, scheduleDrain]);

  runBatchRef.current = runBatch;

  const analyze = useCallback(async (course: string, priorityThread?: string, limit?: number) => {
    await runBatch(course, { priorityThread, limit, isAuto: false });
  }, [runBatch]);

  const enqueue = useCallback((course: string, priorityThread?: string, limit?: number) => {
    if (!course) return;
    setRevision(n => n + 1);
    const cfg = latestConfig.current;
    const hasConsent = cfg.freeQuestion ? personalAutomaticRef.current : siteAutomaticRef.current;
    if (!hasConsent || !cfg.memoryReady) return;
    if (!cfg.freeQuestion && (limit ?? cfg.memoryLimit) <= 0) return;

    // A fresh Q&A turn gets a clean retry budget.
    if (priorityThread) {
      failureCounts.current.delete(failureKey(course, cfg.modelSignature));
    }
    if (limit !== undefined && !isDocumentHidden()) {
      void runBatch(course, { priorityThread, limit, isAuto: true });
    } else {
      scheduleDrain(course, MEMORY_BACKOFF_MS[0], priorityThread);
    }
  }, [runBatch, scheduleDrain]);

  const mark = useCallback(async (course: string, card: TopicCard, mastered: boolean) => {
    await studyRequest('/memory/status', postJson({ course, topic: card.key, mastered }));
    await load(course);
    if (mounted.current) setRevision(n => n + 1);
  }, [load]);

  const toggleAutomatic = useCallback(() => {
    if (!latestConfig.current.freeQuestion) {
      siteAutomaticRef.current = !siteAutomaticRef.current;
      setSiteAutomatic(siteAutomaticRef.current);
      if (!siteAutomaticRef.current) {
        clearAllTimers();
        pendingDrain.current.clear();
      }
      return;
    }
    personalAutomaticRef.current = !personalAutomaticRef.current;
    try {
      localStorage.setItem(MEMORY_PREFERENCE_KEY, personalAutomaticRef.current ? 'on' : 'off');
    } catch { /* Current session still updates. */ }
    setPersonalAutomatic(personalAutomaticRef.current);
    if (!personalAutomaticRef.current) {
      clearAllTimers();
      pendingDrain.current.clear();
    }
  }, [clearAllTimers]);

  // Pause when document is hidden, resume queued background drains when visible again.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      if (document.hidden) {
        for (const [course, timer] of drainTimers.current) {
          clearTimeout(timer);
          drainTimers.current.delete(course);
          setRuns(previous => ({
            ...previous,
            [course]: { ...(previous[course] ?? { loading: false }), pausedHidden: true, retryingAt: undefined },
          }));
        }
        return;
      }
      if (!automaticRef.current) return;
      for (const [course, entry] of pendingDrain.current) {
        const failures = failureCounts.current.get(failureKey(course, latestConfig.current.modelSignature)) ?? 0;
        const delay = nextMemoryRetryDelay(failures, false);
        if (delay !== null && !inFlight.current.has(course)) {
          scheduleDrain(course, delay, entry.priorityThread);
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [scheduleDrain]);

  // Clear timers if model signature changes so old schedules don't collide.
  useEffect(() => {
    clearAllTimers();
  }, [modelSignature, clearAllTimers]);

  const runFor = useCallback((course: string): MemoryRun | undefined => {
    const run = runs[course];
    if (!run) return undefined;
    if (run.error && run.signature && run.signature !== modelSignature) return undefined;
    return run;
  }, [runs, modelSignature]);

  return {
    automatic,
    personalAutomatic,
    siteAutomatic,
    toggleAutomatic,
    revision,
    views,
    runs,
    runFor,
    load,
    analyze,
    enqueue,
    mark,
    invalidate,
  };
}
