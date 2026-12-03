import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, index, primaryKey, uniqueIndex, check } from 'drizzle-orm/sqlite-core';

export const documents = sqliteTable('documents', {
  id: text('id').primaryKey(), owner: text('owner').notNull(),
  name: text('name').notNull(), kind: text('kind').notNull(), course: text('course').notNull(),
  objectKey: text('object_key').notNull(), created: integer('created').notNull(),
}, t => [index('documents_owner').on(t.owner)]);

export const threads = sqliteTable('threads', {
  id: text('id').primaryKey(), owner: text('owner').notNull(),
  docId: text('doc_id').notNull().references(() => documents.id, { onDelete:'cascade' }),
  // image is an R2 object key, never inline image data.
  page: integer('page').notNull(), selectionText: text('selection_text'), image: text('image'), rect: text('rect'),
  messages: text('messages').notNull().default('[]'), refs: text('refs').notNull().default('[]'),
  created: integer('created').notNull(),
}, t => [index('threads_owner_doc').on(t.owner,t.docId)]);

export const memoryEvidence = sqliteTable('memory_evidence', {
  owner: text('owner').notNull(),
  threadId: text('thread_id').notNull().references(() => threads.id, {onDelete:'cascade'}),
  turn: integer('turn').notNull(),
  topicKey: text('topic_key'),
  topic: text('topic'),
  detail: text('detail'),
  kind: text('kind'),
  askedAt: integer('asked_at').notNull(),
  confidence: integer('confidence'),
  misconception: text('misconception'),
  errorType: text('error_type'),
}, t => [
  primaryKey({columns:[t.owner,t.threadId,t.turn]}),
  index('memory_evidence_thread').on(t.threadId),
]);

export const memoryTopicState = sqliteTable('memory_topic_state', {
  owner: text('owner').notNull(),
  course: text('course').notNull(),
  topicKey: text('topic_key').notNull(),
  masteryScore: integer('mastery_score').notNull().default(50),
  weaknessScore: integer('weakness_score').notNull().default(0),
  gapCount: integer('gap_count').notNull().default(0),
  progressCount: integer('progress_count').notNull().default(0),
  practiceCount: integer('practice_count').notNull().default(0),
  lastGapAt: integer('last_gap_at'),
  lastProgressAt: integer('last_progress_at'),
  lastReviewedAt: integer('last_reviewed_at'),
  nextReviewAt: integer('next_review_at'),
  summary: text('summary'),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  primaryKey({columns:[t.owner,t.course,t.topicKey]}),
  index('memory_topic_state_weakness').on(t.owner,t.course,t.weaknessScore),
  check('memory_topic_state_mastery', sql`${t.masteryScore} BETWEEN 0 AND 100`),
  check('memory_topic_state_weakness_range', sql`${t.weaknessScore} BETWEEN 0 AND 100`),
]);

export const memoryMastery = sqliteTable('memory_mastery', {
  owner: text('owner').notNull(), course: text('course').notNull(), topicKey: text('topic_key').notNull(),
}, t => [primaryKey({columns:[t.owner,t.course,t.topicKey]})]);

export const memoryJobs = sqliteTable('memory_jobs', {
  owner: text('owner').notNull(), course: text('course').notNull(),
  token: text('token').notNull(), expiresAt: integer('expires_at').notNull(), samples: text('samples').notNull(),
}, t => [primaryKey({columns:[t.owner,t.course]})]);

export const learningCredits = sqliteTable('learning_credits', {
  id: text('id').primaryKey(), owner: text('owner').notNull(), kind: text('kind').notNull(),
  credits: integer('credits').notNull(), studyDate: text('study_date').notNull(),
  createdAt: integer('created_at').notNull(), sourceId: text('source_id').notNull(),
}, t => [uniqueIndex('learning_credits_daily').on(t.owner,t.studyDate,t.kind),
  check('learning_credits_positive',sql`${t.credits} > 0`),index('learning_credits_owner_date').on(t.owner,t.createdAt,t.id)]);

export const creditIncome = sqliteTable('credit_income', {
  id:text('id').primaryKey(),owner:text('owner').notNull().unique(),
  credits:integer('credits').notNull().default(10),createdAt:integer('created_at').notNull(),
  // The original grant plus this fixed bonus gives both existing and new accounts 200 points.
  bonusCredits:integer('bonus_credits').notNull().default(190),
},t=>[check('credit_income_ten',sql`${t.credits}=10`)]);
export const creditRequests = sqliteTable('credit_requests', {
  owner:text('owner').notNull(),requestId:text('request_id').notNull(),fingerprint:text('fingerprint').notNull(),
  reserved:integer('reserved').notNull().default(0),token:text('token').notNull(),expiresAt:integer('expires_at').notNull(),response:text('response'),
  reservedMilli:integer('reserved_milli').default(0),
},t=>[primaryKey({columns:[t.owner,t.requestId]}),check('credit_requests_reserved',sql`${t.reserved} IN (0,1)`)]);
export const creditExpenses = sqliteTable('credit_expenses', {
  id:text('id').primaryKey(),owner:text('owner').notNull(),requestId:text('request_id').notNull(),
  credits:integer('credits').notNull(),createdAt:integer('created_at').notNull(),studyDate:text('study_date').notNull(),
  sourceId:text('source_id').notNull(),detail:text('detail').notNull(),
},t=>[uniqueIndex('credit_expenses_request').on(t.owner,t.requestId),index('credit_expenses_owner_date').on(t.owner,t.createdAt,t.id),check('credit_expenses_one',sql`${t.credits}=-1`)]);

// Metered expenses are signed milli-points. The historical ledger above uses whole points.
export const modelCreditExpenses = sqliteTable('model_credit_expenses', {
  id:text('id').primaryKey(),owner:text('owner').notNull(),requestId:text('request_id').notNull(),
  creditsMilli:integer('credits_milli').notNull(),createdAt:integer('created_at').notNull(),studyDate:text('study_date').notNull(),
  sourceId:text('source_id').notNull(),detail:text('detail').notNull(),
  kind:text('kind', {enum:['site_answer','site_memory']}).notNull().default('site_answer'),
},t=>[uniqueIndex('model_credit_expenses_request').on(t.owner,t.requestId),index('model_credit_expenses_owner_date').on(t.owner,t.createdAt,t.id),
  check('model_credit_expenses_debit',sql`typeof(${t.creditsMilli}) = 'integer' AND ${t.creditsMilli} <= 0`),
  check('model_credit_expenses_kind',sql`${t.kind} IN ('site_answer','site_memory')`)]);

// A failed insert aborts a D1 batch before a caller-supplied memory write can run.
// This table is always empty.
export const creditSettlementGuard = sqliteTable('credit_settlement_guard', {
  rejected:integer('rejected').notNull(),
}, () => [check('credit_settlement_requires_live_hold', sql`0`)]);

export const siteModelUsage = sqliteTable('site_model_usage', {
  id:text('id').primaryKey(), owner:text('owner').notNull(),
  operationId:text('operation_id').notNull(), createdAt:integer('created_at').notNull(),
  outcome:text('outcome', {enum:['completed','failed']}).notNull(), detail:text('detail').notNull(),
}, t => [index('site_model_usage_owner_operation').on(t.owner,t.operationId),
  check('site_model_usage_outcome',sql`${t.outcome} IN ('completed','failed')`)]);

export const adminCreditAdjustments = sqliteTable('admin_credit_adjustments', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  adminOwner: text('admin_owner').notNull(),
  requestId: text('request_id').notNull(),
  deltaMilli: integer('delta_milli').notNull(),
  reason: text('reason').notNull(),
  createdAt: integer('created_at').notNull(),
}, t => [
  uniqueIndex('admin_credit_adjustments_request').on(t.adminOwner,t.requestId),
  index('admin_credit_adjustments_owner_date').on(t.owner,t.createdAt,t.id),
  index('admin_credit_adjustments_date').on(t.createdAt,t.id),
  check('admin_credit_adjustments_signed',sql`typeof(${t.deltaMilli}) = 'integer' AND ${t.deltaMilli} != 0 AND ${t.deltaMilli} BETWEEN -9007199254740991 AND 9007199254740991`),
  check('admin_credit_adjustments_reason',sql`length(trim(${t.reason})) BETWEEN 1 AND 500`),
]);

export * from './site-accounts';

export const studyProjects = sqliteTable('study_projects', {
  owner: text('owner').notNull(),
  name: text('name').notNull(),
}, t => [primaryKey({columns:[t.owner,t.name]})]);

export const studyNotes = sqliteTable('study_notes', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  number: integer('number').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull().default(''),
  revision: integer('revision').notNull().default(1),
  writeToken: text('write_token').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  origin: text('origin').notNull().default('manual'),
  summary: text('summary'),
  tags: text('tags').notNull().default('[]'),
}, t => [
  uniqueIndex('study_notes_owner_number').on(t.owner, t.number),
  index('study_notes_owner_updated').on(t.owner, t.updatedAt),
  check('study_notes_number_positive', sql`${t.number} BETWEEN 1 AND 999999999`),
  check('study_notes_revision_positive', sql`${t.revision} > 0`),
]);

export const studyNoteCounters = sqliteTable('study_note_counters', {
  owner: text('owner').primaryKey(),
  lastNumber: integer('last_number').notNull().default(0),
});

// Source snapshots survive deleting a document or discussion. Their current
// ownership and availability are checked again whenever a note is read or saved.
export const studyNoteSources = sqliteTable('study_note_sources', {
  noteId: text('note_id').notNull().references(() => studyNotes.id, {onDelete:'cascade'}),
  key: text('source_key').notNull(),
  owner: text('owner').notNull(),
  project: text('project').notNull(),
  docId: text('doc_id'),
  documentName: text('document_name'),
  threadId: text('thread_id'),
  discussionTitle: text('discussion_title'),
  page: integer('page'),
}, t => [
  primaryKey({columns:[t.noteId, t.key]}),
  index('study_note_sources_owner_thread').on(t.owner, t.threadId),
  index('study_note_sources_owner_project').on(t.owner, t.project),
]);

export const studyHighlights = sqliteTable('study_highlights', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  docId: text('doc_id').notNull().references(() => documents.id, {onDelete:'cascade'}),
  page: integer('page').notNull(),
  kind: text('kind', {enum:['text','area']}).notNull().default('text'),
  color: text('color', {enum:['amber','coral','sage','sky','lavender']}).notNull().default('amber'),
  quote: text('quote'),
  prefix: text('prefix'),
  suffix: text('suffix'),
  rects: text('rects').notNull(),
  annotation: text('annotation'),
  threadId: text('thread_id').references(() => threads.id, {onDelete:'set null'}),
  noteId: text('note_id').references(() => studyNotes.id, {onDelete:'set null'}),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  index('study_highlights_owner_doc_page').on(t.owner, t.docId, t.page),
  index('study_highlights_owner_thread').on(t.owner, t.threadId),
  index('study_highlights_owner_note').on(t.owner, t.noteId),
  check('study_highlights_page_positive', sql`${t.page} >= 1`),
  check('study_highlights_kind', sql`${t.kind} IN ('text','area')`),
  check('study_highlights_color', sql`${t.color} IN ('amber','coral','sage','sky','lavender')`),
]);

export const studyNoteEdges = sqliteTable('study_note_edges', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  sourceNoteId: text('source_note_id').notNull().references(() => studyNotes.id, {onDelete:'cascade'}),
  targetNoteId: text('target_note_id').notNull().references(() => studyNotes.id, {onDelete:'cascade'}),
  relation: text('relation', {enum:['prerequisite','contrast','extends','applies_to','resolves_weakness','related','manual']}).notNull(),
  label: text('label').notNull(),
  rationale: text('rationale'),
  weight: integer('weight').notNull().default(60),
  origin: text('origin', {enum:['ai','manual']}).notNull().default('ai'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  uniqueIndex('study_note_edges_unique').on(t.owner, t.sourceNoteId, t.targetNoteId, t.relation),
  index('study_note_edges_owner_source').on(t.owner, t.sourceNoteId),
  index('study_note_edges_owner_target').on(t.owner, t.targetNoteId),
  check('study_note_edges_distinct', sql`${t.sourceNoteId} <> ${t.targetNoteId}`),
  check('study_note_edges_relation', sql`${t.relation} IN ('prerequisite','contrast','extends','applies_to','resolves_weakness','related','manual')`),
  check('study_note_edges_origin', sql`${t.origin} IN ('ai','manual')`),
  check('study_note_edges_weight', sql`${t.weight} BETWEEN 1 AND 100`),
]);
