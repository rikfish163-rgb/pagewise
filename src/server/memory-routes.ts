/**
 * Memory & Insights HTTP Route Handler (`/api/study/memory/*`).
 * Extracted from `server/study-service.ts` in Phase-0; owned by W1 (mem-engine).
 */
import type { ModelTask } from '../lib/learning-memory.ts';
import { resolveTutorSettings, type TutorSettings } from '../lib/tutor-models.ts';
import type {
  MemoryFeedbackRequest,
  MemoryFeedbackResponse,
  MemoryInsightsResponse,
} from '../lib/v4-memory-contract.ts';
import { getLogicalNow } from './dev-clock.ts';
import {
  releaseCreditRequest,
  settleSiteMemory,
  sitePricing,
} from './learning-credits.ts';
import { recordMemorySignal } from './memory-signals.ts';
import type { PersonalProfile } from './personal-api.ts';
import { ProjectMemory } from './project-memory.ts';
import {
  holdForOperation,
  openSiteOperation,
  siteReceipt,
  UnpricedSiteUsage,
  type SiteOperation,
} from './site-billing.ts';

export type MemoryRouteContext = {
  db: D1Database;
  owner: string;
  key?: string;
  baseUrl?: string;
  defaultModel?: string;
  siteModelPause?: string;
  ensureMastery: () => Promise<unknown>;
  personalFor: (source: unknown, revision: unknown, model: unknown) => Promise<PersonalProfile | null>;
  runMemoryModel: (
    task: ModelTask,
    personal: PersonalProfile | null,
    settings: Partial<TutorSettings>,
    purpose: 'retrieval' | 'index',
    operation?: SiteOperation,
  ) => Promise<string>;
};

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
const pausedSiteModel = (message: string) => json({ error: message, code: 'site_model_paused' }, 503);

export async function handleMemoryRoutes(
  request: Request,
  path: string[],
  ctx: MemoryRouteContext,
): Promise<Response> {
  const { db, owner } = ctx;
  const projectMemory = new ProjectMemory(db, owner);

  if (path.length === 2 && path[1] === 'insights' && request.method === 'GET') {
    const url = new URL(request.url);
    const course = url.searchParams.get('course')?.trim() || null;
    const now = await getLogicalNow(db, owner);
    const response: MemoryInsightsResponse = {
      generatedAt: now,
      course,
      summary: {
        dueTodayCount: 0,
        dueFlashcardsCount: 0,
        allCaughtUp: true,
        urgentTopicsCount: 0,
        estimatedMinutes: 0,
        overallMasteryPct: 0,
        pendingSignalsCount: 0,
      },
      todayQueue: [],
      extraRecommended: [],
      pageHighlights: [],
    };
    return json(response);
  }

  if (path.length === 2 && path[1] === 'feedback' && request.method === 'POST') {
    const body = (await request.json().catch(() => null)) as Partial<MemoryFeedbackRequest> | null;
    const course = typeof body?.course === 'string' ? body.course.trim() : '';
    const topicKey = typeof body?.topicKey === 'string' ? body.topicKey.trim() : '';
    const action = body?.action;
    if (
      !course ||
      course.length > 100 ||
      !topicKey ||
      topicKey.length > 200 ||
      (action !== 'dismiss_false_positive' && action !== 'confirm_mastered' && action !== 'snooze')
    ) {
      return json({ error: '无效的薄弱点反馈参数。' }, 400);
    }
    const now = await getLogicalNow(db, owner);
    const delta = await recordMemorySignal(
      db,
      owner,
      {
        course,
        topicKey,
        sourceKind: 'feedback',
        outcome: action === 'confirm_mastered' ? 'positive' : 'neutral',
        dedupeKey: `feedback:${course}:${topicKey}:${action}:${now}`,
        payload: {
          action,
          ...(typeof body?.note === 'string' && body.note.trim() ? { note: body.note.trim().slice(0, 300) } : {}),
          ...(typeof body?.snoozeDays === 'number' && Number.isFinite(body.snoozeDays)
            ? { snoozeDays: Math.max(1, Math.min(30, Math.round(body.snoozeDays))) }
            : {}),
        },
        occurredAt: now,
      },
      now,
    );
    const reply: MemoryFeedbackResponse = { ok: true, delta };
    return json(reply);
  }

  const payload =
    request.method === 'POST'
      ? ((await request.json()) as {
          course?: string;
          threadId?: string;
          token?: string;
          requestId?: unknown;
          maxCredits?: unknown;
          output?: string;
          topic?: string;
          mastered?: boolean;
          source?: unknown;
          revision?: unknown;
          model?: unknown;
          reasoningEffort?: unknown;
          speed?: unknown;
        })
      : undefined;
  const course = payload?.course ?? new URL(request.url).searchParams.get('course');
  if (typeof course !== 'string' || !course || course.length > 100) return json({ error: '请选择项目。' }, 400);
  await ctx.ensureMastery();
  if (path.length === 1 && request.method === 'GET') {
    return json(await projectMemory.view(course, await getLogicalNow(db, owner)));
  }
  if (payload && path.length === 2 && request.method === 'POST') {
    if (path[1] === 'status' && typeof payload.topic === 'string' && typeof payload.mastered === 'boolean') {
      const now = await getLogicalNow(db, owner);
      const updated = await projectMemory.setMastered(course, payload.topic, payload.mastered, now);
      return updated ? json({ ok: true }) : json({ error: '找不到这个学习主题。' }, 404);
    }
    if (path[1] === 'start') {
      return json(await projectMemory.start(course, typeof payload.threadId === 'string' ? payload.threadId : undefined));
    }
    if (path[1] === 'index') {
      const personal = await ctx.personalFor(payload.source, payload.revision, payload.model);
      if (!personal && !ctx.key) return json({ error: '请先选择可用的模型来整理记忆。' }, 503);
      const settings = personal
        ? {}
        : resolveTutorSettings(payload, {
            allowCustomModel: Boolean(ctx.baseUrl),
            defaultModel: ctx.defaultModel,
            preferDefaultForLegacyOpenAi: Boolean(ctx.baseUrl),
          });
      const priority = typeof payload.threadId === 'string' ? payload.threadId : undefined;
      let operation: SiteOperation | undefined;
      let jobToken: string | undefined;
      if (!personal) {
        const opened = await openSiteOperation(
          db,
          owner,
          payload.requestId,
          ['index', course, priority ?? null, settings],
          payload.maxCredits,
          'index',
        );
        if (opened.reply) return opened.reply;
        operation = opened.operation;
      }
      try {
        if (operation && ctx.siteModelPause) return pausedSiteModel(ctx.siteModelPause);
        const { job, busy } = await projectMemory.start(course, priority);
        if (!job) return json({ indexed: false, busy: !!busy, creditsCharged: 0 });
        jobToken = job.token;
        if (operation) {
          const rejected = await holdForOperation(db, owner, operation, payload.maxCredits, sitePricing.memoryCap);
          if (rejected) return rejected;
        }
        const output = await ctx.runMemoryModel(job.task, personal, settings, 'index', operation);
        if (!operation) {
          const tokenToFinish = job.token;
          jobToken = undefined;
          await projectMemory.finish(course, tokenToFinish, output);
          return json({ indexed: true, creditsCharged: 0 });
        }
        const action = await projectMemory.evidenceWrite(course, job.token, output);
        const usage = siteReceipt(operation);
        const response = { indexed: true, creditsCharged: usage.creditsCharged };
        const detail = { course, operation: 'index', source: 'site', model: usage.calls.at(-1)?.model, ...usage };
        const settled = await settleSiteMemory(db, {
          owner,
          requestId: operation.id,
          token: operation.token,
          charge: usage.creditsCharged,
          sourceId: course,
          detail,
          response: JSON.stringify(response),
          action,
        });
        return settled ? json(response) : json({ error: '整理状态已变更，本次未扣费，请重试。' }, 409);
      } catch (error) {
        if (error instanceof UnpricedSiteUsage) {
          return json({ error: '站点模型本次无法核算用量，整理未保存，未扣积分。' }, 502);
        }
        return json({ error: '当前模型未能完成整理，可以稍后重试。' }, 502);
      } finally {
        if (jobToken) await projectMemory.cancel(course, jobToken);
        if (operation) await releaseCreditRequest(db, owner, operation.id, operation.token);
      }
    }
    if (typeof payload.token === 'string' && payload.token.length <= 40) {
      if (path[1] === 'cancel') {
        await projectMemory.cancel(course, payload.token);
        return json({ ok: true });
      }
      if (path[1] === 'finish' && typeof payload.output === 'string' && payload.output.length <= 24_000) {
        try {
          await projectMemory.finish(course, payload.token, payload.output);
        } catch (error) {
          return json({ error: error instanceof Error ? error.message : '未能整理记忆。' }, 422);
        }
        return json({ ok: true });
      }
    }
  }
  return json({ error: '找不到这个操作。' }, 404);
}
