import { changed } from './learning-credits.ts';
import { z } from 'zod';
import { getLogicalNow } from './dev-clock.ts';
import { estimateContractTokens, MAX_LEARNER_PROFILE_TOKENS } from '../lib/v3-contract.ts';
import {
  applyLearnerProfileOverride,
  createLearnerProfileState,
  distillLearnerProfile,
  estimateProfileTokens,
  compactToBudget,
  resetLearnerProfile,
  sanitizeBlindSpotTopic,
  learnerProfileInstructionText,
  type StudySignal,
} from '../lib/learner-profile.ts';
import type { LearnerProfileState, LearnerInteractionSignal } from '../lib/v3-contract.ts';
import { getCourseSkill } from './course-skills-service.ts';
import { skillInstructionText } from '../lib/course-skills.ts';
import { isQuickAskTemplate } from '../lib/workspace-model.ts';

export type LearnerProfileContext = { db: D1Database; owner: string };
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const weight = z.number().int().min(0).max(100);
const style = z.enum(['structured_outline', 'cornell_qa', 'formula_sheet', 'concise_bullets']);
const overrides = z
  .strictObject({
    rigorPreference: weight,
    proofVsIntuitionWeight: weight,
    socraticTolerance: weight,
    stepGranularity: z.enum(['compact', 'balanced', 'micro_steps']),
    noteFormattingStyle: style,
    crossCourseBlindSpots: z.array(z.string().trim().min(1).max(100)).max(4),
    customPreference: z.string().trim().max(240),
    tutoringPresetId: z.string().trim().max(48),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0);
const signal = z.strictObject({
  kind: z.enum([
    'followup_why',
    'followup_intuition',
    'followup_rigor',
    'figure_dwell',
    'note_edit',
    'flashcard_lapse',
    'flashcard_easy',
    'socratic_accepted',
    'socratic_skipped',
  ]),
  course: z.string().optional(),
  topic: z.string().optional(),
  excerpt: z.string().optional(),
  timestamp: z.number().optional(),
  dwellSeconds: z.number().nonnegative().optional(),
  noteStyleHint: style.optional(),
  errorType: z.enum(['concept', 'derivation', 'boundary', 'application', 'recall']).optional(),
});

type ProfileRow = {
  owner: string;
  slots_json: string;
  directives_json: string;
  summary: string;
  token_count: number;
  interaction_count: number;
  version: number;
  updated_at: number;
};

function rowToState(row: ProfileRow): LearnerProfileState {
  const state: LearnerProfileState = {
    owner: row.owner,
    slots: JSON.parse(row.slots_json),
    directives: JSON.parse(row.directives_json),
    summary: row.summary || '',
    tokenCount: row.token_count,
    tokenBudget: MAX_LEARNER_PROFILE_TOKENS,
    interactionCount: row.interaction_count,
    version: row.version,
    updatedAt: row.updated_at,
  };
  return compactToBudget(state);
}

async function loadProfile(ctx: LearnerProfileContext): Promise<LearnerProfileState | null> {
  const row = await ctx.db
    .prepare('SELECT * FROM learner_profiles WHERE owner=?')
    .bind(ctx.owner)
    .first<ProfileRow>();
  return row ? rowToState(row) : null;
}

async function saveProfile(ctx: LearnerProfileContext, state: LearnerProfileState, expected: number) {
  const next = {
    ...state,
    owner: ctx.owner,
    tokenCount: estimateProfileTokens(state),
  };
  const result = await ctx.db
    .prepare(
      `INSERT INTO learner_profiles
    (owner,slots_json,directives_json,summary,token_count,interaction_count,version,updated_at)
    VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(owner) DO UPDATE SET slots_json=excluded.slots_json,directives_json=excluded.directives_json,summary=excluded.summary,
      token_count=excluded.token_count,interaction_count=excluded.interaction_count,version=excluded.version,updated_at=excluded.updated_at WHERE learner_profiles.version=?`,
    )
    .bind(
      ctx.owner,
      JSON.stringify(next.slots),
      JSON.stringify(next.directives),
      next.summary,
      next.tokenCount,
      next.interactionCount,
      next.version,
      next.updatedAt,
      expected,
    )
    .run();
  if (!changed(result)) return json({ error: 'Profile changed. Reload and try again.' }, 409);
  return json({ profile: next });
}

export async function getLearnerProfile(ctx: LearnerProfileContext): Promise<LearnerProfileState> {
  return (await loadProfile(ctx)) ?? createLearnerProfileState(ctx.owner, await getLogicalNow(ctx.db, ctx.owner));
}

export async function buildDecoupledPromptContext(
  db: D1Database,
  owner: string,
  course: string,
): Promise<{
  skillInstruction: string;
  learnerProfileInstruction: string;
  skillTokenCount: number;
  profileTokenCount: number;
}> {
  const ctx = { db, owner };
  const [skill, profile] = await Promise.all([getCourseSkill(ctx, course), getLearnerProfile(ctx)]);
  const skillInstruction = skill ? skillInstructionText(skill) : '';
  const learnerProfileInstruction = learnerProfileInstructionText(profile);
  return {
    skillInstruction,
    learnerProfileInstruction,
    skillTokenCount: estimateContractTokens(skillInstruction),
    profileTokenCount: profile.tokenCount,
  };
}

function extractFollowUpTopic(question: string, explicitTopic?: string): string | undefined {
  const provided = explicitTopic ? sanitizeBlindSpotTopic(explicitTopic) : null;
  if (provided) return provided;
  const cleaned = sanitizeBlindSpotTopic(question);
  if (cleaned) return cleaned;
  return undefined;
}

export async function recordFollowUp(
  ctx: LearnerProfileContext,
  course: string,
  question: string,
  explicitTopic?: string,
) {
  const trimmed = question.trim();
  if (!trimmed || isQuickAskTemplate(trimmed)) return;
  const topic = extractFollowUpTopic(trimmed, explicitTopic);
  const signals: LearnerInteractionSignal[] = [];
  if (/\bwhy\b|为什么|怎么来的|推导/i.test(trimmed)) signals.push({ kind: 'followup_why', course, ...(topic ? { topic } : {}) });
  if (/直觉|反例|intuition|counterexample/i.test(trimmed)) signals.push({ kind: 'followup_intuition', course, ...(topic ? { topic } : {}) });
  if (/严格证明|rigorous proof/i.test(trimmed)) signals.push({ kind: 'followup_rigor', course, ...(topic ? { topic } : {}) });
  if (!signals.length) return;
  await recordLearnerSignal(ctx.db, ctx.owner, signals);
}

// Only retry version conflicts, reapplying this event to the newer profile.
// A failed secondary write must never turn a committed study action into an error.
export async function recordLearnerSignal(
  db: D1Database, owner: string, signals: StudySignal | StudySignal[], now?: number,
) {
  const ctx = { db, owner };
  try {
    now ??= await getLogicalNow(db, owner);
    for (let attempt = 0; attempt < 4; attempt++) {
      const prior = await loadProfile(ctx);
      const current = prior ?? createLearnerProfileState(owner, now);
      const result = await saveProfile(ctx, distillLearnerProfile(current, signals, now), prior?.version ?? 0);
      if (result.ok) return;
      if (result.status !== 409) break;
    }
    console.warn('Learner profile update conflicted');
  } catch (error) {
    if (!/no such table: (main\.)?learner_profiles/i.test(String(error))) console.warn('Learner profile update failed');
  }
}

export async function handleLearnerProfile(
  request: Request,
  path: string | string[],
  ctx: LearnerProfileContext,
): Promise<Response> {
  const segments = Array.isArray(path) ? path.filter(Boolean) : path.split('/').filter(Boolean);
  const subpath = segments.includes('profile') ? segments.slice(segments.indexOf('profile') + 1) : segments;
  if (subpath.length === 1 && subpath[0] === 'export' && request.method === 'GET') {
    const profile = await getLearnerProfile(ctx);
    const instruction = learnerProfileInstructionText(profile);
    return new Response(`---\nname: study-preferences\ndescription: Personal tutoring preferences\n---\n\n${instruction}\n`, {
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'Content-Disposition': 'attachment; filename="SKILL.md"',
      },
    });
  }
  if (subpath.length > 1 || (subpath.length && subpath[0] !== 'signal')) return json({ error: 'Not found' }, 404);
  if (!subpath.length && request.method === 'GET') return json({ profile: await getLearnerProfile(ctx) });
  const now = await getLogicalNow(ctx.db, ctx.owner);
  const previous = await loadProfile(ctx);
  const current = previous ?? createLearnerProfileState(ctx.owner, now);
  const save = (next: LearnerProfileState) => saveProfile(ctx, next, previous?.version ?? 0);
  if (subpath.length && request.method === 'POST') {
    const body = await request.json<Record<string, unknown>>().catch(() => null);
    const parsed = z
      .array(signal)
      .min(1)
      .max(500)
      .safeParse(body?.signals ?? [body?.signal ?? body]);
    if (!parsed.success) return json({ error: 'Invalid interaction' }, 400);
    return save(distillLearnerProfile(current, parsed.data, now));
  }
  if (!subpath.length && request.method === 'PATCH') {
    const body = await request.json<Record<string, unknown>>().catch(() => null);
    const parsed = overrides.safeParse(body?.slots ?? body);
    if (!parsed.success) return json({ error: 'Invalid preferences' }, 400);
    return save(applyLearnerProfileOverride(current, parsed.data, now));
  }
  if (!subpath.length && request.method === 'DELETE') {
    return save({ ...resetLearnerProfile(ctx.owner, now), version: current.version + 1 });
  }
  return json({ error: 'Method not allowed' }, 405);
}
