import { changed } from './learning-credits.ts';
import { getLogicalNow } from './dev-clock.ts';
import { projectName } from './study-projects.ts';
import { z } from 'zod';
import { MAX_SKILL_RULE_TOKENS } from '../lib/v3-contract.ts';
import {
  applyCourseSkillFeedback,
  calculateCourseSkillTokenCount,
  createCourseSkillState,
  exportSkillAsJson,
  exportSkillAsMarkdown,
  recommendCourseSkill,
  pruneCourseSkillRules,
  templateForSkill,
  COURSE_SKILL_TEMPLATES,
  type CourseSkillId,
} from '../lib/course-skills.ts';
import type { CourseSkillState, SkillMistakeRule } from '../lib/v3-contract.ts';

export type CourseSkillsContext = { db: D1Database; owner: string };
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', ...headers } });

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const validCourse = (value: unknown): value is string => !!projectName(value) && projectName(value) === value;

type SkillRow = {
  owner: string;
  course: string;
  skill_id: string;
  discipline: string;
  title: string;
  rules_json: string;
  token_count: number;
  positive_signals: number;
  negative_signals: number;
  version: number;
  auto_recommended: number;
  updated_at: number;
};

function rowToState(row: SkillRow): CourseSkillState {
  const template = templateForSkill(row.skill_id);
  if (!template) throw new Error('Unknown stored skill');
  const rules: SkillMistakeRule[] = JSON.parse(row.rules_json);
  const { baseDirectives: base, description } = template;
  const state: CourseSkillState = {
    course: row.course,
    skillId: row.skill_id,
    discipline: template.discipline,
    title: template.title,
    description,
    baseDirectives: [...base],
    rules,
    tokenCount: row.token_count,
    tokenBudget: MAX_SKILL_RULE_TOKENS,
    positiveSignals: row.positive_signals,
    negativeSignals: row.negative_signals,
    version: row.version,
    autoRecommended: !!row.auto_recommended,
    updatedAt: row.updated_at,
  };
  return pruneCourseSkillRules(state);
}

async function loadSkill(ctx: CourseSkillsContext, course: string): Promise<CourseSkillState | null> {
  const row = await ctx.db
    .prepare('SELECT * FROM course_skill_bindings WHERE owner=? AND course=?')
    .bind(ctx.owner, course)
    .first<SkillRow>();
  return row ? rowToState(row) : null;
}

async function saveSkill(ctx: CourseSkillsContext, state: CourseSkillState, expected: number) {
  const tokenCount = calculateCourseSkillTokenCount(state);
  const next = { ...state, tokenCount };
  const result = await ctx.db
    .prepare(
      `INSERT INTO course_skill_bindings
    (owner,course,skill_id,discipline,title,rules_json,token_count,positive_signals,negative_signals,version,auto_recommended,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(owner,course) DO UPDATE SET skill_id=excluded.skill_id,discipline=excluded.discipline,title=excluded.title,
      rules_json=excluded.rules_json,token_count=excluded.token_count,positive_signals=excluded.positive_signals,
      negative_signals=excluded.negative_signals,version=excluded.version,auto_recommended=excluded.auto_recommended,updated_at=excluded.updated_at WHERE course_skill_bindings.version=?`,
    )
    .bind(
      ctx.owner,
      next.course,
      next.skillId,
      next.discipline,
      next.title,
      JSON.stringify(next.rules),
      next.tokenCount,
      next.positiveSignals,
      next.negativeSignals,
      next.version,
      next.autoRecommended ? 1 : 0,
      next.updatedAt,
      expected,
    )
    .run();
  if (!changed(result)) return json({ error: 'Skill changed. Reload and try again.' }, 409);
  return json({ state: next }, expected ? 200 : 201);
}

async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  try {
    return asRecord(await request.json());
  } catch {
    return {};
  }
}

export async function listCourseSkills(ctx: CourseSkillsContext): Promise<CourseSkillState[]> {
  const { results } = await ctx.db
    .prepare('SELECT * FROM course_skill_bindings WHERE owner=? ORDER BY updated_at DESC')
    .bind(ctx.owner)
    .all<SkillRow>();
  return results.map(rowToState);
}

async function handleRecommendation(request: Request, ctx: CourseSkillsContext): Promise<Response> {
  const input =
    request.method === 'GET'
      ? Object.fromEntries(new URL(request.url).searchParams.entries())
      : await bodyOf(request);
  if (!validCourse(input.course) && !input.sampleText && !input.chapterHeading && !input.documentNames)
    return json({ error: 'Missing recommendation context' }, 400);
  const documentNames = Array.isArray(input.documentNames)
    ? input.documentNames.filter((item): item is string => typeof item === 'string')
    : typeof input.documentNames === 'string'
      ? input.documentNames.split(',')
      : [];
  let sampleText = typeof input.sampleText === 'string' ? input.sampleText : '';
  if (typeof input.course === 'string' && input.course.trim()) {
    if (!documentNames.length) {
      const docs = await ctx.db
        .prepare('SELECT name FROM documents WHERE owner=? AND course=?')
        .bind(ctx.owner, input.course)
        .all<{ name: string }>();
      documentNames.push(...docs.results.map((doc) => doc.name));
    }
    if (!sampleText.trim()) {
      const [recentThreads, recentNotes] = await Promise.all([
        ctx.db
          .prepare(
            `SELECT t.selection_text AS text FROM threads t
             JOIN documents d ON d.id=t.doc_id AND d.owner=t.owner
             WHERE t.owner=? AND d.course=? AND t.selection_text IS NOT NULL AND t.selection_text!='按页提问'
             ORDER BY t.created DESC LIMIT 6`,
          )
          .bind(ctx.owner, input.course)
          .all<{ text: string }>(),
        ctx.db
          .prepare(
            `SELECT DISTINCT n.title FROM study_notes n
             JOIN study_note_sources s ON s.note_id=n.id AND s.owner=n.owner
             WHERE n.owner=? AND s.project=?
             ORDER BY n.updated_at DESC LIMIT 6`,
          )
          .bind(ctx.owner, input.course)
          .all<{ title: string }>(),
      ]);
      sampleText = [
        ...recentThreads.results.map((r) => r.text.slice(0, 200)),
        ...recentNotes.results.map((r) => r.title),
      ]
        .filter(Boolean)
        .join(' ');
    }
  }
  return json({
    recommendation: recommendCourseSkill({
      course: typeof input.course === 'string' ? input.course : undefined,
      documentNames,
      sampleText: sampleText || undefined,
      chapterHeading: typeof input.chapterHeading === 'string' ? input.chapterHeading : undefined,
    }),
  });
}

export async function handleCourseSkills(
  request: Request,
  path: string | string[],
  ctx: CourseSkillsContext,
): Promise<Response> {
  const segments = Array.isArray(path) ? path.filter(Boolean) : path.split('/').filter(Boolean);
  const skillIndex = segments.indexOf('skills');
  const subpath = skillIndex >= 0 ? segments.slice(skillIndex + 1) : segments;
  if (subpath.length > 1 || (subpath.length && !['recommend', 'feedback', 'export'].includes(subpath[0])))
    return json({ error: 'Not found' }, 404);
  if (subpath[0] === 'recommend' && ['GET', 'POST'].includes(request.method))
    return await handleRecommendation(request, ctx);
  if (subpath[0] === 'feedback') {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const input = await bodyOf(request);
    if (!validCourse(input.course)) return json({ error: 'course is required' }, 400);
    const current = await loadSkill(ctx, input.course);
    if (!current) return json({ error: 'Course skill is not mounted' }, 404);
    const parsed = z
      .object({
        signal: z.enum(['helpful', 'unhelpful', 'reask', 'note_adopted', 'mistake_recorded']),
        pattern: z.string().optional(),
        excerpt: z.string().optional(),
        ruleId: z.string().optional(),
      })
      .safeParse(input);
    if (!parsed.success) return json({ error: 'Invalid feedback' }, 400);
    if (parsed.data.ruleId && !current.rules.some((r) => r.id === parsed.data.ruleId))
      return json({ error: 'Unknown rule' }, 404);
    return saveSkill(
      ctx,
      applyCourseSkillFeedback(current, parsed.data, await getLogicalNow(ctx.db, ctx.owner)),
      current.version,
    );
  }
  if (subpath[0] === 'export' && request.method === 'GET') {
    const params = new URL(request.url).searchParams;
    const input = { course: params.get('course'), format: params.get('format') };
    if (!validCourse(input.course)) return json({ error: 'course is required' }, 400);
    const state = await loadSkill(ctx, input.course);
    if (!state) return json({ error: 'Course skill is not mounted' }, 404);
    if (input.format === 'json')
      return new Response(exportSkillAsJson(state), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'private, no-store',
          'Content-Disposition': `attachment; filename="${state.skillId}.json"`,
        },
      });
    return new Response(exportSkillAsMarkdown(state), {
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'Content-Disposition': `attachment; filename="SKILL.md"`,
      },
    });
  }
  if (subpath.length) return json({ error: 'Method not allowed' }, 405);
  if (request.method === 'GET') {
    const course = new URL(request.url).searchParams.get('course');
    if (course)
      return json({ state: await loadSkill(ctx, course) });
    return json({ skills: await listCourseSkills(ctx), templates: Object.values(COURSE_SKILL_TEMPLATES) });
  }
  if (request.method === 'POST') {
    const input = await bodyOf(request);
    if (!validCourse(input.course) || typeof input.skillId !== 'string' || !templateForSkill(input.skillId))
      return json({ error: 'course and valid skillId are required' }, 400);
    const course = input.course;
    const current = await loadSkill(ctx, course);
    if (current?.skillId === input.skillId) return json({ state: current });
    if (current && input.autoRecommended === true) {
      return json({ state: current, skippedAutoBind: true });
    }
    const state = createCourseSkillState(
      course,
      input.skillId as CourseSkillId,
      await getLogicalNow(ctx.db, ctx.owner),
      input.autoRecommended === true,
    );
    return saveSkill(ctx, { ...state, version: (current?.version ?? 0) + 1 }, current?.version ?? 0);
  }
  if (request.method === 'DELETE') {
    const course = new URL(request.url).searchParams.get('course');
    if (!validCourse(course)) return json({ error: 'course is required' }, 400);
    await ctx.db
      .prepare('DELETE FROM course_skill_bindings WHERE owner = ? AND course = ?')
      .bind(ctx.owner, course)
      .run();
    return json({ state: null, deleted: true });
  }
  return json({ error: 'Method not allowed' }, 405);
}

export { loadSkill as getCourseSkill };
