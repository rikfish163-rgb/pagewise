ALTER TABLE `threads` ADD COLUMN `version` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE `memory_evidence` ADD COLUMN `turn_id` text;
--> statement-breakpoint
ALTER TABLE `memory_evidence` ADD COLUMN `question_snapshot` text;
--> statement-breakpoint
ALTER TABLE `memory_evidence` ADD COLUMN `source_kind` text NOT NULL DEFAULT 'qa';
--> statement-breakpoint
ALTER TABLE `memory_evidence` ADD COLUMN `invalidated_at` integer;
--> statement-breakpoint
ALTER TABLE `memory_evidence` ADD COLUMN `resolved_at` integer;
--> statement-breakpoint
ALTER TABLE `memory_mastery` ADD COLUMN `mastered_at` integer;
--> statement-breakpoint
ALTER TABLE `memory_topic_state` ADD COLUMN `bkt_mastery` real NOT NULL DEFAULT 0.35;
--> statement-breakpoint
ALTER TABLE `memory_topic_state` ADD COLUMN `diagnostic_confidence` real NOT NULL DEFAULT 0.25;
--> statement-breakpoint
ALTER TABLE `memory_topic_state` ADD COLUMN `fsrs_state_json` text;
--> statement-breakpoint
ALTER TABLE `memory_topic_state` ADD COLUMN `signal_counts_json` text NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE `memory_topic_state` ADD COLUMN `root_cause_topic_key` text;
--> statement-breakpoint
ALTER TABLE `memory_topic_state` ADD COLUMN `resolved_at` integer;
--> statement-breakpoint
ALTER TABLE `memory_topic_state` ADD COLUMN `dismissed_at` integer;
--> statement-breakpoint
ALTER TABLE `memory_topic_state` ADD COLUMN `revision` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE `study_flashcard_schedules` ADD COLUMN `topic_key` text;
--> statement-breakpoint
ALTER TABLE `study_flashcard_schedules` ADD COLUMN `algorithm_version` text NOT NULL DEFAULT 'hybrid-v3';
--> statement-breakpoint
ALTER TABLE `study_flashcard_schedules` ADD COLUMN `fsrs_state_json` text;
--> statement-breakpoint
ALTER TABLE `study_flashcard_schedules` ADD COLUMN `revision` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE `study_review_logs` ADD COLUMN `event_id` text;
--> statement-breakpoint
ALTER TABLE `study_review_logs` ADD COLUMN `topic_key` text;
--> statement-breakpoint
ALTER TABLE `study_review_logs` ADD COLUMN `error_type` text;
--> statement-breakpoint
ALTER TABLE `study_review_logs` ADD COLUMN `algorithm_version` text;
--> statement-breakpoint
ALTER TABLE `study_review_logs` ADD COLUMN `question_snapshot_json` text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `study_review_logs_owner_event` ON `study_review_logs` (`owner`, `event_id`) WHERE `event_id` IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `memory_concept_aliases` (
	`owner` text NOT NULL,
	`course` text NOT NULL,
	`alias_norm` text NOT NULL,
	`topic_key` text NOT NULL,
	`canonical_name` text NOT NULL,
	`origin` text NOT NULL DEFAULT 'auto',
	`updated_at` integer NOT NULL,
	PRIMARY KEY (`owner`, `course`, `alias_norm`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `memory_concept_aliases_owner_topic` ON `memory_concept_aliases` (`owner`, `course`, `topic_key`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `memory_topic_edges` (
	`owner` text NOT NULL,
	`course` text NOT NULL,
	`from_topic_key` text NOT NULL,
	`to_topic_key` text NOT NULL,
	`relation` text NOT NULL,
	`weight` real NOT NULL DEFAULT 0.6,
	`confidence` real NOT NULL DEFAULT 0.7,
	`origin` text NOT NULL DEFAULT 'ai',
	`valid_to` integer,
	`updated_at` integer NOT NULL,
	PRIMARY KEY (`owner`, `course`, `from_topic_key`, `to_topic_key`, `relation`),
	CONSTRAINT `memory_topic_edges_distinct` CHECK(`from_topic_key` <> `to_topic_key`),
	CONSTRAINT `memory_topic_edges_relation` CHECK(`relation` IN ('prerequisite', 'contrast', 'extends', 'applies_to', 'resolves'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `memory_topic_edges_owner_target` ON `memory_topic_edges` (`owner`, `course`, `to_topic_key`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `memory_signal_events` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`course` text NOT NULL,
	`topic_key` text,
	`doc_id` text,
	`page` integer,
	`thread_id` text,
	`turn_id` text,
	`source_kind` text NOT NULL,
	`outcome` text NOT NULL,
	`error_type` text,
	`weight` real NOT NULL DEFAULT 1.0,
	`dedupe_key` text NOT NULL,
	`payload_json` text NOT NULL DEFAULT '{}',
	`occurred_at` integer NOT NULL,
	`invalidated_at` integer,
	CONSTRAINT `memory_signal_events_source_kind` CHECK(`source_kind` IN ('qa', 'flashcard', 'highlight', 'dwell', 'exam', 'drill', 'feedback'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `memory_signal_events_owner_dedupe` ON `memory_signal_events` (`owner`, `dedupe_key`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `memory_signal_events_owner_course_topic` ON `memory_signal_events` (`owner`, `course`, `topic_key`, `occurred_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `study_diagnostic_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`course` text NOT NULL,
	`items_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `study_diagnostic_sessions_owner_course` ON `study_diagnostic_sessions` (`owner`, `course`, `created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `memory_search_docs` (
	`entity_key` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`course` text NOT NULL,
	`topic_key` text NOT NULL,
	`tokens` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `memory_search_docs_owner_course` ON `memory_search_docs` (`owner`, `course`, `topic_key`);
