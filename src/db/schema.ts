import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, real, index, primaryKey, uniqueIndex, check } from 'drizzle-orm/sqlite-core';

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
  version: integer('version').notNull().default(1),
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
  turnId: text('turn_id'),
  questionSnapshot: text('question_snapshot'),
  sourceKind: text('source_kind').notNull().default('qa'),
  invalidatedAt: integer('invalidated_at'),
  resolvedAt: integer('resolved_at'),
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
  bktMastery: real('bkt_mastery').notNull().default(0.35),
  diagnosticConfidence: real('diagnostic_confidence').notNull().default(0.25),
  fsrsStateJson: text('fsrs_state_json'),
  signalCountsJson: text('signal_counts_json').notNull().default('{}'),
  rootCauseTopicKey: text('root_cause_topic_key'),
  resolvedAt: integer('resolved_at'),
  dismissedAt: integer('dismissed_at'),
  revision: integer('revision').notNull().default(1),
}, t => [
  primaryKey({columns:[t.owner,t.course,t.topicKey]}),
  index('memory_topic_state_weakness').on(t.owner,t.course,t.weaknessScore),
  check('memory_topic_state_mastery', sql`${t.masteryScore} BETWEEN 0 AND 100`),
  check('memory_topic_state_weakness_range', sql`${t.weaknessScore} BETWEEN 0 AND 100`),
]);

export const memoryMastery = sqliteTable('memory_mastery', {
  owner: text('owner').notNull(), course: text('course').notNull(), topicKey: text('topic_key').notNull(),
  masteredAt: integer('mastered_at'),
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
  styleJson: text('style_json'),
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

export const userE2eeVaults = sqliteTable('user_e2ee_vaults', {
  owner: text('owner').primaryKey(),
  version: integer('version').notNull().default(1),
  kdf: text('kdf').notNull().default('PBKDF2-SHA256'),
  kdfIterations: integer('kdf_iterations').notNull().default(310000),
  cipher: text('cipher').notNull().default('AES-256-GCM'),
  salt: text('salt').notNull(),
  iv: text('iv').notNull(),
  ciphertext: text('ciphertext').notNull(),
  keyCheck: text('key_check'),
  revision: text('revision').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  check('user_e2ee_vaults_iterations', sql`${t.kdfIterations} >= 100000`),
  check('user_e2ee_vaults_cipher', sql`${t.cipher} IN ('AES-256-GCM')`),
]);

export const gatewayHealthLogs = sqliteTable('gateway_health_logs', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  profileId: text('profile_id').notNull(),
  protocol: text('protocol').notNull(),
  model: text('model').notNull(),
  ok: integer('ok').notNull(),
  ttftMs: integer('ttft_ms'),
  totalMs: integer('total_ms'),
  statusCode: integer('status_code'),
  errorSummary: text('error_summary'),
  circuitState: text('circuit_state').notNull().default('closed'),
  checkedAt: integer('checked_at').notNull(),
}, t => [
  index('gateway_health_logs_owner_profile').on(t.owner, t.profileId, t.checkedAt),
  check('gateway_health_logs_ok', sql`${t.ok} IN (0, 1)`),
  check('gateway_health_logs_circuit', sql`${t.circuitState} IN ('closed', 'open', 'half_open')`),
]);

export const courseSkillBindings = sqliteTable('course_skill_bindings', {
  owner: text('owner').notNull(),
  course: text('course').notNull(),
  skillId: text('skill_id').notNull(),
  discipline: text('discipline').notNull(),
  title: text('title').notNull(),
  rulesJson: text('rules_json').notNull().default('[]'),
  tokenCount: integer('token_count').notNull().default(0),
  positiveSignals: integer('positive_signals').notNull().default(0),
  negativeSignals: integer('negative_signals').notNull().default(0),
  version: integer('version').notNull().default(1),
  autoRecommended: integer('auto_recommended').notNull().default(1),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  primaryKey({ columns: [t.owner, t.course] }),
  index('course_skill_bindings_owner_updated').on(t.owner, t.updatedAt),
  check('course_skill_bindings_token_cap', sql`${t.tokenCount} BETWEEN 0 AND 420`),
  check('course_skill_bindings_version', sql`${t.version} >= 1`),
]);

export const learnerProfiles = sqliteTable('learner_profiles', {
  owner: text('owner').primaryKey(),
  slotsJson: text('slots_json').notNull(),
  directivesJson: text('directives_json').notNull().default('[]'),
  summary: text('summary').notNull().default(''),
  tokenCount: integer('token_count').notNull().default(0),
  interactionCount: integer('interaction_count').notNull().default(0),
  version: integer('version').notNull().default(1),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  check('learner_profiles_token_cap', sql`${t.tokenCount} BETWEEN 0 AND 480`),
  check('learner_profiles_version', sql`${t.version} >= 1`),
]);

export const externalSyncLinks = sqliteTable('external_sync_links', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  provider: text('provider', { enum: ['obsidian', 'notion'] }).notNull(),
  course: text('course').notNull().default(''),
  targetRef: text('target_ref').notNull(),
  configJson: text('config_json').notNull().default('{}'),
  noteMappingsJson: text('note_mappings_json').notNull().default('{}'),
  lastSyncedAt: integer('last_synced_at'),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  uniqueIndex('external_sync_links_owner_provider_course').on(t.owner, t.provider, t.course),
  check('external_sync_links_provider', sql`${t.provider} IN ('obsidian', 'notion')`),
]);

export const studyFlashcardSchedules = sqliteTable('study_flashcard_schedules', {
  owner: text('owner').notNull(),
  cardId: text('card_id').notNull(),
  course: text('course').notNull().default(''),
  docId: text('doc_id'),
  threadId: text('thread_id'),
  noteId: text('note_id'),
  page: integer('page'),
  front: text('front').notNull().default(''),
  stability: real('stability').notNull().default(1.0),
  difficulty: real('difficulty').notNull().default(5.0),
  elapsedDays: real('elapsed_days').notNull().default(0.0),
  scheduledDays: real('scheduled_days').notNull().default(1.0),
  ebbinghausStep: integer('ebbinghaus_step').notNull().default(0),
  forgettingRisk: real('forgetting_risk').notNull().default(0.5),
  ease: real('ease').notNull().default(2.5),
  reps: integer('reps').notNull().default(0),
  lapses: integer('lapses').notNull().default(0),
  streak: integer('streak').notNull().default(0),
  lastRating: text('last_rating'),
  lastReviewedAt: integer('last_reviewed_at'),
  nextReviewAt: integer('next_review_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  topicKey: text('topic_key'),
  algorithmVersion: text('algorithm_version').notNull().default('hybrid-v3'),
  fsrsStateJson: text('fsrs_state_json'),
  revision: integer('revision').notNull().default(1),
}, t => [
  primaryKey({ columns: [t.owner, t.cardId] }),
  index('study_flashcard_schedules_owner_due').on(t.owner, t.nextReviewAt),
  check('study_flashcard_schedules_rating', sql`${t.lastRating} IS NULL OR ${t.lastRating} IN ('again', 'hard', 'good', 'easy')`),
  check('study_flashcard_schedules_step', sql`${t.ebbinghausStep} BETWEEN 0 AND 6`),
  check('study_flashcard_schedules_risk', sql`${t.forgettingRisk} >= 0 AND ${t.forgettingRisk} <= 1`),
]);

export const studyReviewLogs = sqliteTable('study_review_logs', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  cardId: text('card_id').notNull(),
  course: text('course').notNull().default(''),
  kind: text('kind').notNull().default('flashcard'),
  rating: text('rating').notNull(),
  scheduledDays: real('scheduled_days').notNull().default(0),
  forgettingRisk: real('forgetting_risk').notNull().default(0),
  reviewedAt: integer('reviewed_at').notNull(),
  eventId: text('event_id'),
  topicKey: text('topic_key'),
  errorType: text('error_type'),
  algorithmVersion: text('algorithm_version'),
  questionSnapshotJson: text('question_snapshot_json'),
}, t => [
  index('study_review_logs_owner_time').on(t.owner, t.reviewedAt),
  check('study_review_logs_kind', sql`${t.kind} IN ('flashcard', 'exam_diagnostic', 'weakness_drill')`),
  check('study_review_logs_rating', sql`${t.rating} IN ('again', 'hard', 'good', 'easy')`),
]);

export const studyFocusSessions = sqliteTable('study_focus_sessions', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  course: text('course').notNull().default(''),
  docId: text('doc_id'),
  mode: text('mode').notNull().default('pomodoro'),
  targetMinutes: integer('target_minutes').notNull().default(25),
  activeSeconds: integer('active_seconds').notNull().default(0),
  afkPausedSeconds: integer('afk_paused_seconds').notNull().default(0),
  activityEvents: integer('activity_events').notNull().default(0),
  pagesJson: text('pages_json').notNull().default('[]'),
  status: text('status').notNull().default('active'),
  startedAt: integer('started_at').notNull(),
  lastActivityAt: integer('last_activity_at').notNull(),
  endedAt: integer('ended_at'),
}, t => [
  index('study_focus_sessions_owner_started').on(t.owner, t.startedAt),
  check('study_focus_sessions_mode', sql`${t.mode} IN ('pomodoro', 'countup')`),
  check('study_focus_sessions_status', sql`${t.status} IN ('active', 'paused_afk', 'paused_manual', 'completed')`),
]);

export const studyDigestSettings = sqliteTable('study_digest_settings', {
  owner: text('owner').primaryKey(),
  enabled: integer('enabled').notNull().default(0),
  recipientEmail: text('recipient_email').notNull().default(''),
  sendHour: integer('send_hour').notNull().default(22),
  timezone: text('timezone').notNull().default('Asia/Shanghai'),
  gmailTransport: text('gmail_transport').notNull().default('auto'),
  gmailOauthJson: text('gmail_oauth_json'),
  lastSentDate: text('last_sent_date'),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  check('study_digest_settings_hour', sql`${t.sendHour} BETWEEN 0 AND 23`),
  check('study_digest_settings_transport', sql`${t.gmailTransport} IN ('auto', 'gmail_api', 'resend', 'local_eml')`),
]);

export const studyDigestDeliveries = sqliteTable('study_digest_deliveries', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  digestDate: text('digest_date').notNull(),
  recipientEmail: text('recipient_email').notNull(),
  transport: text('transport').notNull(),
  status: text('status').notNull(),
  subject: text('subject').notNull(),
  htmlBody: text('html_body').notNull(),
  rawMime: text('raw_mime'),
  deepLinkCount: integer('deep_link_count').notNull().default(0),
  summaryJson: text('summary_json').notNull().default('{}'),
  providerMessageId: text('provider_message_id'),
  errorMessage: text('error_message'),
  sentAt: integer('sent_at').notNull(),
}, t => [
  index('study_digest_deliveries_owner_sent').on(t.owner, t.sentAt),
  check('study_digest_deliveries_status', sql`${t.status} IN ('sent', 'queued', 'failed', 'preview')`),
]);

export const devClockOffsets = sqliteTable('dev_clock_offsets', {
  owner: text('owner').primaryKey(),
  offsetMs: integer('offset_ms').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

export const studyExamPapers = sqliteTable('study_exam_papers', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  course: text('course').notNull().default(''),
  title: text('title').notNull(),
  preset: text('preset').notNull().default('cn_university'),
  totalPoints: integer('total_points').notNull().default(100),
  durationMinutes: integer('duration_minutes').notNull().default(120),
  paperJson: text('paper_json').notNull(),
  texBlank: text('tex_blank').notNull(),
  texSolution: text('tex_solution').notNull(),
  sourceDocIds: text('source_doc_ids').notNull().default('[]'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  index('study_exam_papers_owner_created').on(t.owner, t.createdAt),
  index('study_exam_papers_owner_course').on(t.owner, t.course),
]);

/* ==================== Synced 0017 Tables ==================== */

export const externalSyncConnections = sqliteTable('external_sync_connections', {
  owner: text('owner').notNull(),
  provider: text('provider').notNull(),
  workspaceName: text('workspace_name').notNull().default(''),
  workspaceIcon: text('workspace_icon'),
  tokenEnc: text('token_enc').notNull(),
  defaultTargetId: text('default_target_id'),
  defaultTargetTitle: text('default_target_title'),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  primaryKey({ columns: [t.owner, t.provider] }),
]);

export const externalOauthStates = sqliteTable('external_oauth_states', {
  state: text('state').primaryKey(),
  owner: text('owner').notNull(),
  provider: text('provider').notNull(),
  returnTo: text('return_to').notNull().default('/#reader'),
  expiresAt: integer('expires_at').notNull(),
});

/* ==================== Memory v4 Tables (0018_memory_v4) ==================== */
// Note: FTS5 virtual table `memory_fts` is managed directly in `drizzle/0018_memory_v4.sql`.

export const memoryConceptAliases = sqliteTable('memory_concept_aliases', {
  owner: text('owner').notNull(),
  course: text('course').notNull(),
  aliasNorm: text('alias_norm').notNull(),
  topicKey: text('topic_key').notNull(),
  canonicalName: text('canonical_name').notNull(),
  origin: text('origin').notNull().default('auto'),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  primaryKey({ columns: [t.owner, t.course, t.aliasNorm] }),
  index('memory_concept_aliases_owner_topic').on(t.owner, t.course, t.topicKey),
]);

export const memoryTopicEdges = sqliteTable('memory_topic_edges', {
  owner: text('owner').notNull(),
  course: text('course').notNull(),
  fromTopicKey: text('from_topic_key').notNull(),
  toTopicKey: text('to_topic_key').notNull(),
  relation: text('relation', { enum: ['prerequisite', 'contrast', 'extends', 'applies_to', 'resolves'] }).notNull(),
  weight: real('weight').notNull().default(0.6),
  confidence: real('confidence').notNull().default(0.7),
  origin: text('origin').notNull().default('ai'),
  validTo: integer('valid_to'),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  primaryKey({ columns: [t.owner, t.course, t.fromTopicKey, t.toTopicKey, t.relation] }),
  index('memory_topic_edges_owner_target').on(t.owner, t.course, t.toTopicKey),
  check('memory_topic_edges_distinct', sql`${t.fromTopicKey} <> ${t.toTopicKey}`),
  check('memory_topic_edges_relation', sql`${t.relation} IN ('prerequisite', 'contrast', 'extends', 'applies_to', 'resolves')`),
]);

export const memorySignalEvents = sqliteTable('memory_signal_events', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  course: text('course').notNull(),
  topicKey: text('topic_key'),
  docId: text('doc_id'),
  page: integer('page'),
  threadId: text('thread_id'),
  turnId: text('turn_id'),
  sourceKind: text('source_kind', { enum: ['qa', 'flashcard', 'highlight', 'dwell', 'exam', 'drill', 'feedback'] }).notNull(),
  outcome: text('outcome').notNull(),
  errorType: text('error_type'),
  weight: real('weight').notNull().default(1.0),
  dedupeKey: text('dedupe_key').notNull(),
  payloadJson: text('payload_json').notNull().default('{}'),
  occurredAt: integer('occurred_at').notNull(),
  invalidatedAt: integer('invalidated_at'),
}, t => [
  uniqueIndex('memory_signal_events_owner_dedupe').on(t.owner, t.dedupeKey),
  index('memory_signal_events_owner_course_topic').on(t.owner, t.course, t.topicKey, t.occurredAt),
  check('memory_signal_events_source_kind', sql`${t.sourceKind} IN ('qa', 'flashcard', 'highlight', 'dwell', 'exam', 'drill', 'feedback')`),
]);

export const studyDiagnosticSessions = sqliteTable('study_diagnostic_sessions', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  course: text('course').notNull(),
  itemsJson: text('items_json').notNull(),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
}, t => [
  index('study_diagnostic_sessions_owner_course').on(t.owner, t.course, t.createdAt),
]);

export const memorySearchDocs = sqliteTable('memory_search_docs', {
  entityKey: text('entity_key').primaryKey(),
  owner: text('owner').notNull(),
  course: text('course').notNull(),
  topicKey: text('topic_key').notNull(),
  tokens: text('tokens').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  index('memory_search_docs_owner_course').on(t.owner, t.course, t.topicKey),
]);
