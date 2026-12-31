/**
 * Pure isomorphic Auto-Pilot Flow Planner (v5 Phase-0, R4 frozen rules).
 * Zero DOM, localStorage, or Node-only dependencies — shared across Home, Reader,
 * NoteGraph, DailyDigest, Command Palette, and server/tests.
 */
import { buildStudyDeepLink } from './v3-contract.ts';
import type {
  AutoPilotBudgetMinutes,
  AutoPilotFlowPlan,
  AutoPilotFlowStep,
  AutoPilotStepKind,
  MemoryFeedbackAction,
  MemoryInsightsResponse,
  PageHighlightBadge,
  TodayReviewItem,
} from './v4-memory-contract.ts';

export const STEP_ESTIMATED_SECONDS: Readonly<Record<AutoPilotStepKind, number>> = {
  prereq_warmup: 90,
  repair_quiz: 120,
  retain_card: 36,
  cold_probe: 90,
};

export const PREREQ_WARMUP_MIN_CONFIDENCE = 0.45;

export type AutoPilotFlashcardInput = {
  id: string;
  /** `StudyFlashcard` stores the course name under `project`; `course` is also accepted as an alias. */
  project?: string;
  course?: string;
  due: boolean;
  priority?: number;
  forgettingRisk?: number;
  front?: string;
  topic?: string;
  topicKey?: string;
  docId?: string;
  page?: number;
  threadId?: string;
  diagnosticSummary?: string;
  misconception?: string;
};

export type AutoPilotDocInput = {
  id: string;
  name: string;
  course: string;
  kind?: 'pdf' | 'pptx';
  pinned?: number;
  visited?: number;
};

export type AutoPilotOutlineNode = {
  id?: string;
  title: string;
  page: number;
  depth?: number;
  children?: readonly AutoPilotOutlineNode[];
};

export type AutoPilotDocOutlineEntry = {
  id?: string;
  docId: string;
  course?: string;
  title: string;
  page: number;
  depth?: number;
};

export type AutoPilotOutlinesInput =
  | Readonly<Record<string, readonly AutoPilotOutlineNode[]>>
  | readonly AutoPilotDocOutlineEntry[];

export type BuildAutoPilotFlowPlanInput = {
  insights: MemoryInsightsResponse | null | undefined;
  flashcards: readonly AutoPilotFlashcardInput[];
  docs?: readonly AutoPilotDocInput[];
  outlines?: AutoPilotOutlinesInput;
  courseScope?: string | null;
  docIdScope?: string | null;
  topicKeys?: readonly string[] | null;
  budgetMinutes?: AutoPilotBudgetMinutes | 'all';
  cardLimit?: number | null;
  sessionExcludedKeys?: ReadonlySet<string> | readonly string[];
};

const FALLBACK_OUTLINE_TITLE_PATTERNS: readonly RegExp[] = [
  /^第\s*\d+(?:\s*[-–—~至到]\s*\d+)?\s*页$/i,
  /^pages?\s*\d+(?:\s*(?:[-–—~]|to)\s*\d+)?$/i,
  /^slides?\s*\d+(?:\s*(?:[-–—~]|to)\s*\d+)?$/i,
  /^pp?\.?\s*\d+(?:\s*[-–—~]\s*\d+)?$/i,
  /^\d+(?:\s*[-–—~]\s*\d+)?$/,
];

/**
 * Detects auto-generated page-range fallback titles (e.g. "第 1–5 页", "Pages 1-5", "Page 3")
 * that must never be turned into cold-start probes.
 */
export function isFallbackOutlineTitle(title: string): boolean {
  const normalized = title.replace(/\s+/g, ' ').trim();
  if (!normalized) return true;
  return FALLBACK_OUTLINE_TITLE_PATTERNS.some(pattern => pattern.test(normalized));
}

function normalizeScope(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function topicCompositeKey(course: string, topicKey: string): string {
  return `${course}::${topicKey}`;
}

function parseDeepLink(deepLink?: string): { docId?: string; page?: number } {
  if (!deepLink) return {};
  const queryStart = deepLink.indexOf('?');
  if (queryStart === -1) return {};
  const hashStart = deepLink.indexOf('#', queryStart);
  const queryStr = hashStart === -1
    ? deepLink.slice(queryStart + 1)
    : deepLink.slice(queryStart + 1, hashStart);
  const params = new URLSearchParams(queryStr);
  const docId = params.get('document')?.trim() || undefined;
  const rawPage = params.get('page');
  const parsedPage = rawPage ? Number(rawPage) : NaN;
  const page = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : undefined;
  return { ...(docId ? { docId } : {}), ...(page ? { page } : {}) };
}

function resolveDefaultBudget(
  insights: MemoryInsightsResponse | null | undefined,
  dueFlashcardCount: number,
): AutoPilotBudgetMinutes {
  if (insights?.recommendedBudget === 3 || insights?.recommendedBudget === 10) {
    return insights.recommendedBudget;
  }
  if (!insights) {
    return dueFlashcardCount <= 3 ? 3 : 10;
  }
  const { summary, todayQueue } = insights;
  const onlyColdStart =
    summary.hasStudyHistory === false ||
    (todayQueue.length > 0 && todayQueue.every(item => item.taskKind === 'probe') && summary.dueFlashcardsCount === 0);
  if (onlyColdStart || (summary.urgentTopicsCount <= 1 && summary.dueFlashcardsCount <= 3)) {
    return 3;
  }
  return 10;
}

function normalizeOutlineSlug(title: string): string {
  return title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^\p{L}\p{N}_-]+/gu, '')
    .slice(0, 48);
}

function flattenDocOutlines(
  outlines: AutoPilotOutlinesInput | undefined,
  docById: Map<string, AutoPilotDocInput>,
): AutoPilotDocOutlineEntry[] {
  if (!outlines) return [];
  if (Array.isArray(outlines)) {
    return outlines.map(entry => ({
      ...entry,
      course: entry.course?.trim() || docById.get(entry.docId)?.course || '',
    }));
  }
  const result: AutoPilotDocOutlineEntry[] = [];
  const visit = (docId: string, course: string, nodes: readonly AutoPilotOutlineNode[]) => {
    for (const node of nodes) {
      result.push({
        ...(node.id ? { id: node.id } : {}),
        docId,
        course,
        title: node.title,
        page: node.page,
        ...(typeof node.depth === 'number' ? { depth: node.depth } : {}),
      });
      if (node.children?.length) {
        visit(docId, course, node.children);
      }
    }
  };
  for (const [docId, nodes] of Object.entries(outlines)) {
    const course = docById.get(docId)?.course ?? '';
    visit(docId, course, nodes);
  }
  return result;
}

function sanitizeReason(text: string | undefined, fallback: string): string {
  const trimmed = text?.trim();
  if (!trimmed) return fallback;
  if (/\b(?:BKT|FSRS|pKnown|retrievability)\b/i.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

function sumEstimatedSeconds(steps: readonly AutoPilotFlowStep[]): number {
  return steps.reduce((sum, step) => sum + step.estimatedSeconds, 0);
}

type HighlightLookup = Map<string, PageHighlightBadge[]>;

function buildHighlightLookup(highlights: readonly PageHighlightBadge[] | undefined): HighlightLookup {
  const map: HighlightLookup = new Map();
  if (!highlights) return map;
  for (const badge of highlights) {
    const k = topicCompositeKey(badge.course, badge.topicKey);
    const list = map.get(k) ?? [];
    list.push(badge);
    map.set(k, list);
  }
  return map;
}

function resolveTopicSource(
  course: string,
  topicKey: string,
  sourceDeepLink: string | undefined,
  highlightLookup: HighlightLookup,
  docIdScope: string | null,
): { docId?: string; page?: number; sourceDeepLink?: string; matchesDocScope: boolean } {
  const parsed = parseDeepLink(sourceDeepLink);
  const badges = highlightLookup.get(topicCompositeKey(course, topicKey)) ?? [];

  if (docIdScope) {
    if (parsed.docId === docIdScope) {
      return {
        docId: parsed.docId,
        ...(parsed.page ? { page: parsed.page } : {}),
        sourceDeepLink,
        matchesDocScope: true,
      };
    }
    const matchingBadge = badges.find(b => b.docId === docIdScope);
    if (matchingBadge) {
      return {
        docId: matchingBadge.docId,
        page: matchingBadge.page,
        sourceDeepLink: buildStudyDeepLink({ docId: matchingBadge.docId, page: matchingBadge.page }),
        matchesDocScope: true,
      };
    }
    return { matchesDocScope: false };
  }

  const docId = parsed.docId ?? badges[0]?.docId;
  const page = parsed.page ?? badges[0]?.page;
  const resolvedLink =
    sourceDeepLink ??
    (docId && page ? buildStudyDeepLink({ docId, page }) : undefined);

  return {
    ...(docId ? { docId } : {}),
    ...(page ? { page } : {}),
    ...(resolvedLink ? { sourceDeepLink: resolvedLink } : {}),
    matchesDocScope: true,
  };
}

/**
 * Builds a deterministic, budget-bounded Auto-Pilot Flow Plan from insights, local flashcards,
 * and document outlines.
 */
export function buildAutoPilotFlowPlan(input: BuildAutoPilotFlowPlanInput): AutoPilotFlowPlan {
  const offline = input.insights === null;
  const courseScope = normalizeScope(input.courseScope);
  const docIdScope = normalizeScope(input.docIdScope);
  const topicKeyFilter =
    input.topicKeys && input.topicKeys.length > 0
      ? new Set(input.topicKeys.map(k => k.trim()).filter(Boolean))
      : null;
  const excludedSet = new Set<string>(
    input.sessionExcludedKeys ? Array.from(input.sessionExcludedKeys) : [],
  );

  const isExcluded = (opts: {
    id?: string;
    course: string;
    topicKey?: string;
    cardId?: string;
  }): boolean => {
    if (opts.id && excludedSet.has(opts.id)) return true;
    if (opts.cardId && excludedSet.has(opts.cardId)) return true;
    if (opts.topicKey) {
      if (excludedSet.has(opts.topicKey)) return true;
      if (excludedSet.has(topicCompositeKey(opts.course, opts.topicKey))) return true;
    }
    return false;
  };

  // Pre-filter and sort due flashcards (shared between offline & online modes).
  const dueFlashcards = input.flashcards
    .map(card => ({
      card,
      course: (card.course ?? card.project ?? '').trim(),
    }))
    .filter(({ card, course }) => {
      if (!card.due) return false;
      if (courseScope && course !== courseScope) return false;
      if (!course && !card.id.startsWith('fc:note:') && !card.docId) return false;
      if (docIdScope && card.docId !== docIdScope) return false;
      if (topicKeyFilter && (!card.topicKey || !topicKeyFilter.has(card.topicKey))) return false;
      const stepId = `retain:card:${card.id}`;
      if (isExcluded({ id: stepId, course, topicKey: card.topicKey, cardId: card.id })) return false;
      return true;
    })
    .sort((a, b) => {
      const pDiff = (b.card.priority ?? 0) - (a.card.priority ?? 0);
      if (pDiff !== 0) return pDiff;
      const rDiff = (b.card.forgettingRisk ?? 0) - (a.card.forgettingRisk ?? 0);
      if (rDiff !== 0) return rDiff;
      return a.card.id.localeCompare(b.card.id);
    });

  const budgetMinutes: AutoPilotBudgetMinutes | 'all' =
    input.budgetMinutes !== undefined
      ? input.budgetMinutes
      : resolveDefaultBudget(input.insights, dueFlashcards.length);

  const usedTopicKeys = new Set<string>();
  const usedCardIds = new Set<string>();
  const usedStepIds = new Set<string>();

  const claimTopic = (course: string, topicKey?: string): boolean => {
    if (!topicKey) return true;
    const ck = topicCompositeKey(course, topicKey);
    if (usedTopicKeys.has(ck)) return false;
    usedTopicKeys.add(ck);
    return true;
  };

  const buildFlashcardStep = (card: AutoPilotFlashcardInput, course: string): AutoPilotFlowStep => {
    const id = `retain:card:${card.id}`;
    const page = typeof card.page === 'number' && card.page > 0 ? card.page : undefined;
    const sourceDeepLink =
      card.docId && page
        ? buildStudyDeepLink({ docId: card.docId, page, ...(card.threadId ? { threadId: card.threadId } : {}) })
        : undefined;
    const fallbackReason = card.topic
      ? `复习「${card.topic}」相关闪卡，巩固记忆。`
      : '今日到期闪卡，花半分钟回忆巩固。';
    return {
      id,
      kind: 'retain_card',
      course,
      ...(card.topicKey ? { topicKey: card.topicKey } : {}),
      ...(card.topic ? { topic: card.topic } : {}),
      ...(card.docId ? { docId: card.docId } : {}),
      ...(page ? { page } : {}),
      cardId: card.id,
      estimatedSeconds: STEP_ESTIMATED_SECONDS.retain_card,
      reason: sanitizeReason(card.diagnosticSummary ?? card.misconception, fallbackReason),
      ...(sourceDeepLink ? { sourceDeepLink } : {}),
    };
  };

  let orderedQueue: AutoPilotFlowStep[] = [];

  if (offline) {
    // Offline mode (`insights === null`): build strictly from local due flashcards only.
    for (const { card, course } of dueFlashcards) {
      if (usedCardIds.has(card.id)) continue;
      if (!claimTopic(course, card.topicKey)) continue;
      usedCardIds.add(card.id);
      const step = buildFlashcardStep(card, course);
      usedStepIds.add(step.id);
      orderedQueue.push(step);
    }
  } else {
    const insights = input.insights;
    const highlightLookup = buildHighlightLookup(insights?.pageHighlights);

    // Collect insights items in strict priority order: todayQueue first, then extraRecommended.
    const rawItems: TodayReviewItem[] = [
      ...(insights?.todayQueue ?? []),
      ...(insights?.extraRecommended ?? []),
    ];
    const seenRawTopic = new Set<string>();
    const filteredItems: TodayReviewItem[] = [];
    for (const item of rawItems) {
      const course = item.course.trim();
      if (!course) continue;
      if (courseScope && course !== courseScope) continue;
      if (topicKeyFilter && !topicKeyFilter.has(item.topicKey)) continue;
      const ck = topicCompositeKey(course, item.topicKey);
      if (seenRawTopic.has(ck)) continue;
      const src = resolveTopicSource(course, item.topicKey, item.actions?.sourceDeepLink, highlightLookup, docIdScope);
      if (!src.matchesDocScope) continue;
      seenRawTopic.add(ck);
      filteredItems.push(item);
    }

    // Index due flashcards by (course, topicKey) so insights retain items can attach a real cardId.
    const dueCardByTopic = new Map<string, { card: AutoPilotFlashcardInput; course: string }>();
    for (const entry of dueFlashcards) {
      if (entry.card.topicKey) {
        const ck = topicCompositeKey(entry.course, entry.card.topicKey);
        if (!dueCardByTopic.has(ck)) {
          dueCardByTopic.set(ck, entry);
        }
      }
    }

    // 1. Hard units: each is `[prereq_warmup, repair_quiz]` or `[repair_quiz]`.
    // Kept atomic during interleaving so a retain_card never splits a warmup from its repair step.
    const hardUnits: AutoPilotFlowStep[][] = [];
    const insightRetainItems: TodayReviewItem[] = [];
    const insightProbeItems: TodayReviewItem[] = [];

    for (const item of filteredItems) {
      if (item.taskKind === 'repair') {
        const repairId = `repair:${item.course}:${item.topicKey}`;
        if (isExcluded({ id: repairId, course: item.course, topicKey: item.topicKey })) continue;
        const repairCk = topicCompositeKey(item.course, item.topicKey);
        if (usedTopicKeys.has(repairCk)) continue;

        const unit: AutoPilotFlowStep[] = [];
        const rc = item.rootCause;
        if (
          rc &&
          rc.confidence >= PREREQ_WARMUP_MIN_CONFIDENCE &&
          rc.topicKey &&
          rc.topicKey !== item.topicKey &&
          (!topicKeyFilter || topicKeyFilter.has(rc.topicKey))
        ) {
          const prereqId = `prereq:${item.course}:${rc.topicKey}`;
          const prereqCk = topicCompositeKey(item.course, rc.topicKey);
          const prereqSrc = resolveTopicSource(item.course, rc.topicKey, rc.sourceDeepLink, highlightLookup, docIdScope);
          if (
            prereqSrc.matchesDocScope &&
            !usedTopicKeys.has(prereqCk) &&
            !isExcluded({ id: prereqId, course: item.course, topicKey: rc.topicKey })
          ) {
            usedTopicKeys.add(prereqCk);
            usedStepIds.add(prereqId);
            unit.push({
              id: prereqId,
              kind: 'prereq_warmup',
              course: item.course,
              topicKey: rc.topicKey,
              topic: rc.topic,
              ...(prereqSrc.docId ? { docId: prereqSrc.docId } : {}),
              ...(prereqSrc.page ? { page: prereqSrc.page } : {}),
              estimatedSeconds: STEP_ESTIMATED_SECONDS.prereq_warmup,
              reason: sanitizeReason(rc.reason, `先温习前置概念「${rc.topic}」，再攻克「${item.topic}」。`),
              ...(prereqSrc.sourceDeepLink ? { sourceDeepLink: prereqSrc.sourceDeepLink } : {}),
              unlocksStepId: repairId,
            });
          }
        }

        const repairSrc = resolveTopicSource(
          item.course,
          item.topicKey,
          item.actions?.sourceDeepLink,
          highlightLookup,
          docIdScope,
        );
        usedTopicKeys.add(repairCk);
        usedStepIds.add(repairId);
        unit.push({
          id: repairId,
          kind: 'repair_quiz',
          course: item.course,
          topicKey: item.topicKey,
          topic: item.topic,
          ...(repairSrc.docId ? { docId: repairSrc.docId } : {}),
          ...(repairSrc.page ? { page: repairSrc.page } : {}),
          estimatedSeconds: STEP_ESTIMATED_SECONDS.repair_quiz,
          reason: sanitizeReason(item.humanSummary, `针对「${item.topic}」做一道短诊断巩固易错点。`),
          ...(repairSrc.sourceDeepLink ? { sourceDeepLink: repairSrc.sourceDeepLink } : {}),
        });
        hardUnits.push(unit);
      } else if (item.taskKind === 'retain') {
        insightRetainItems.push(item);
      } else if (item.taskKind === 'probe') {
        insightProbeItems.push(item);
      }
    }

    // 2. Retain cards: combine insights retain items (paired with due flashcards if available) + remaining due flashcards.
    const retainSteps: AutoPilotFlowStep[] = [];
    for (const item of insightRetainItems) {
      const ck = topicCompositeKey(item.course, item.topicKey);
      const matched = dueCardByTopic.get(ck);
      if (matched && !usedCardIds.has(matched.card.id)) {
        if (!claimTopic(item.course, item.topicKey)) continue;
        usedCardIds.add(matched.card.id);
        const step = buildFlashcardStep(matched.card, item.course);
        usedStepIds.add(step.id);
        retainSteps.push(step);
        continue;
      }
      const retainId = `retain:topic:${item.course}:${item.topicKey}`;
      if (isExcluded({ id: retainId, course: item.course, topicKey: item.topicKey })) continue;
      if (!claimTopic(item.course, item.topicKey)) continue;
      const src = resolveTopicSource(
        item.course,
        item.topicKey,
        item.actions?.sourceDeepLink,
        highlightLookup,
        docIdScope,
      );
      usedStepIds.add(retainId);
      retainSteps.push({
        id: retainId,
        kind: 'retain_card',
        course: item.course,
        topicKey: item.topicKey,
        topic: item.topic,
        ...(src.docId ? { docId: src.docId } : {}),
        ...(src.page ? { page: src.page } : {}),
        estimatedSeconds: STEP_ESTIMATED_SECONDS.retain_card,
        reason: sanitizeReason(item.humanSummary, `复习「${item.topic}」，巩固近期记忆。`),
        ...(src.sourceDeepLink ? { sourceDeepLink: src.sourceDeepLink } : {}),
      });
    }

    for (const { card, course } of dueFlashcards) {
      if (usedCardIds.has(card.id)) continue;
      if (!claimTopic(course, card.topicKey)) continue;
      usedCardIds.add(card.id);
      const step = buildFlashcardStep(card, course);
      usedStepIds.add(step.id);
      retainSteps.push(step);
    }

    // 3. Cold probes: insights probe items first, then non-fallback document outline landmarks.
    const coldProbeSteps: AutoPilotFlowStep[] = [];
    const seenTopicNamesInCourse = new Set<string>();
    for (const unit of hardUnits) {
      for (const s of unit) {
        if (s.topic) seenTopicNamesInCourse.add(`${s.course}::${s.topic.trim().toLowerCase()}`);
      }
    }
    for (const s of retainSteps) {
      if (s.topic) seenTopicNamesInCourse.add(`${s.course}::${s.topic.trim().toLowerCase()}`);
    }

    for (const item of insightProbeItems) {
      const probeId = `probe:${item.course}:${item.topicKey}`;
      if (isExcluded({ id: probeId, course: item.course, topicKey: item.topicKey })) continue;
      if (!claimTopic(item.course, item.topicKey)) continue;
      const src = resolveTopicSource(
        item.course,
        item.topicKey,
        item.actions?.sourceDeepLink,
        highlightLookup,
        docIdScope,
      );
      usedStepIds.add(probeId);
      seenTopicNamesInCourse.add(`${item.course}::${item.topic.trim().toLowerCase()}`);
      coldProbeSteps.push({
        id: probeId,
        kind: 'cold_probe',
        course: item.course,
        topicKey: item.topicKey,
        topic: item.topic,
        ...(src.docId ? { docId: src.docId } : {}),
        ...(src.page ? { page: src.page } : {}),
        estimatedSeconds: STEP_ESTIMATED_SECONDS.cold_probe,
        reason: sanitizeReason(item.humanSummary, `做一道短自测，确认「${item.topic}」是否掌握。`),
        ...(src.sourceDeepLink ? { sourceDeepLink: src.sourceDeepLink } : {}),
      });
    }

    const docById = new Map<string, AutoPilotDocInput>((input.docs ?? []).map(d => [d.id, d]));
    const flatOutlines = flattenDocOutlines(input.outlines, docById);
    for (const entry of flatOutlines) {
      const title = entry.title.replace(/\s+/g, ' ').trim();
      if (isFallbackOutlineTitle(title)) continue;
      const course = (entry.course ?? '').trim();
      if (!course) continue;
      if (courseScope && course !== courseScope) continue;
      if (docIdScope && entry.docId !== docIdScope) continue;

      const slug = normalizeOutlineSlug(title) || `p${entry.page}`;
      const topicKey = `outline:${entry.docId}:${slug}`;
      if (topicKeyFilter && !topicKeyFilter.has(topicKey)) continue;

      const probeId = `probe:outline:${entry.docId}:${entry.page}:${slug}`;
      if (usedStepIds.has(probeId)) continue;
      if (isExcluded({ id: probeId, course, topicKey })) continue;
      if (seenTopicNamesInCourse.has(`${course}::${title.toLowerCase()}`)) continue;
      if (!claimTopic(course, topicKey)) continue;

      usedStepIds.add(probeId);
      seenTopicNamesInCourse.add(`${course}::${title.toLowerCase()}`);
      const page = Math.max(1, Math.floor(entry.page));
      coldProbeSteps.push({
        id: probeId,
        kind: 'cold_probe',
        course,
        topicKey,
        topic: title,
        docId: entry.docId,
        page,
        estimatedSeconds: STEP_ESTIMATED_SECONDS.cold_probe,
        reason: `围绕讲义章节「${title}」做一次轻量自测。`,
        sourceDeepLink: buildStudyDeepLink({ docId: entry.docId, page }),
      });
    }

    // 4. Interleave retain cards between hard units, keeping cold probes strictly at the end.
    const interleaved: AutoPilotFlowStep[] = [];
    let hardIdx = 0;
    let retainIdx = 0;

    while (hardIdx < hardUnits.length) {
      interleaved.push(...hardUnits[hardIdx]);
      hardIdx += 1;
      if (retainIdx < retainSteps.length) {
        interleaved.push(retainSteps[retainIdx]);
        retainIdx += 1;
      }
    }
    while (retainIdx < retainSteps.length) {
      interleaved.push(retainSteps[retainIdx]);
      retainIdx += 1;
    }
    interleaved.push(...coldProbeSteps);

    orderedQueue = interleaved;
  }

  // 5. Prefix slice by cumulative estimatedSeconds and cardLimit.
  const budgetSeconds = budgetMinutes === 'all' ? Infinity : budgetMinutes * 60;
  const maxCards =
    typeof input.cardLimit === 'number' && Number.isFinite(input.cardLimit)
      ? Math.max(0, Math.floor(input.cardLimit))
      : Infinity;

  const steps: AutoPilotFlowStep[] = [];
  const overflowPool: AutoPilotFlowStep[] = [];
  let cumulativeSeconds = 0;
  let sliced = false;

  for (const step of orderedQueue) {
    if (!sliced && steps.length < maxCards && cumulativeSeconds + step.estimatedSeconds <= budgetSeconds) {
      steps.push(step);
      cumulativeSeconds += step.estimatedSeconds;
    } else {
      sliced = true;
      overflowPool.push(step);
    }
  }

  return {
    budgetMinutes,
    courseScope,
    docIdScope,
    steps,
    overflowPool,
    totalEstimatedSeconds: cumulativeSeconds,
    offline,
  };
}

/**
 * Removes a dismissed / mastered / snoozed step from `plan.steps` and backfills
 * from `plan.overflowPool` without introducing duplicate step IDs, card IDs, or (course, topicKey).
 */
export function applyFlowFeedback(
  plan: AutoPilotFlowPlan,
  stepId: string,
  action: MemoryFeedbackAction,
): AutoPilotFlowPlan {
  void action;
  const removeIdx = plan.steps.findIndex(s => s.id === stepId);
  if (removeIdx === -1) {
    return {
      ...plan,
      steps: [...plan.steps],
      overflowPool: [...plan.overflowPool],
    };
  }

  const removed = plan.steps[removeIdx];
  const remainingSteps = plan.steps.filter((_, i) => i !== removeIdx);

  const seenIds = new Set<string>([removed.id]);
  const seenCardIds = new Set<string>(removed.cardId ? [removed.cardId] : []);
  const seenTopicKeys = new Set<string>(
    removed.topicKey ? [topicCompositeKey(removed.course, removed.topicKey)] : [],
  );

  for (const s of remainingSteps) {
    seenIds.add(s.id);
    if (s.cardId) seenCardIds.add(s.cardId);
    if (s.topicKey) seenTopicKeys.add(topicCompositeKey(s.course, s.topicKey));
  }

  const isDuplicate = (candidate: AutoPilotFlowStep): boolean => {
    if (seenIds.has(candidate.id)) return true;
    if (candidate.cardId && seenCardIds.has(candidate.cardId)) return true;
    if (candidate.topicKey && seenTopicKeys.has(topicCompositeKey(candidate.course, candidate.topicKey))) {
      return true;
    }
    if (plan.courseScope && candidate.course !== plan.courseScope) return true;
    return false;
  };

  let backfilled: AutoPilotFlowStep | null = null;
  const nextOverflow: AutoPilotFlowStep[] = [];

  for (const candidate of plan.overflowPool) {
    if (isDuplicate(candidate)) continue;
    if (!backfilled) {
      backfilled = candidate;
      seenIds.add(candidate.id);
      if (candidate.cardId) seenCardIds.add(candidate.cardId);
      if (candidate.topicKey) seenTopicKeys.add(topicCompositeKey(candidate.course, candidate.topicKey));
    } else {
      nextOverflow.push(candidate);
    }
  }

  const nextSteps = backfilled ? [...remainingSteps, backfilled] : remainingSteps;
  return {
    ...plan,
    steps: nextSteps,
    overflowPool: nextOverflow,
    totalEstimatedSeconds: sumEstimatedSeconds(nextSteps),
  };
}

/**
 * Re-queues a struggling step 2 steps later within the current plan, at most once per step.
 * Mutates `retriedIds` to record the step ID so a second retry is a no-op.
 */
export function requeueOnce(
  plan: AutoPilotFlowPlan,
  stepId: string,
  retriedIds: Set<string>,
): AutoPilotFlowPlan {
  if (retriedIds.has(stepId)) {
    return plan;
  }
  const idx = plan.steps.findIndex(s => s.id === stepId);
  if (idx === -1) {
    return plan;
  }

  retriedIds.add(stepId);
  const step = plan.steps[idx];
  const without = [...plan.steps.slice(0, idx), ...plan.steps.slice(idx + 1)];
  const insertAt = Math.min(without.length, idx + 2);
  const nextSteps = [...without.slice(0, insertAt), step, ...without.slice(insertAt)];

  return {
    ...plan,
    steps: nextSteps,
    overflowPool: [...plan.overflowPool],
    totalEstimatedSeconds: sumEstimatedSeconds(nextSteps),
  };
}
