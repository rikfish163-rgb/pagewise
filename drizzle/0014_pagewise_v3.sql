-- Pagewise v3 additive schema:
-- 1) Client-side E2EE provider vault & gateway health telemetry
-- 2) Decoupled course adaptive skills (fixed token cap <= 420) & self-evolving learner profile (fixed token cap <= 480)
-- 3) External bidirectional sync links (Obsidian / Notion)
-- 4) Ebbinghaus x FSRS review schedules, anti-AFK focus sessions, daily digest & Gmail delivery logs
-- 5) Dev-only virtual time-travel clock offsets

CREATE TABLE IF NOT EXISTS `user_e2ee_vaults` (
	`owner` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`kdf` text DEFAULT 'PBKDF2-SHA256' NOT NULL,
	`kdf_iterations` integer DEFAULT 310000 NOT NULL,
	`cipher` text DEFAULT 'AES-256-GCM' NOT NULL,
	`salt` text NOT NULL,
	`iv` text NOT NULL,
	`ciphertext` text NOT NULL,
	`key_check` text,
	`revision` text NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `user_e2ee_vaults_iterations` CHECK(`kdf_iterations` >= 100000),
	CONSTRAINT `user_e2ee_vaults_cipher` CHECK(`cipher` IN ('AES-256-GCM'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `gateway_health_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`profile_id` text NOT NULL,
	`protocol` text NOT NULL,
	`model` text NOT NULL,
	`ok` integer NOT NULL,
	`ttft_ms` integer,
	`total_ms` integer,
	`status_code` integer,
	`error_summary` text,
	`circuit_state` text DEFAULT 'closed' NOT NULL,
	`checked_at` integer NOT NULL,
	CONSTRAINT `gateway_health_logs_ok` CHECK(`ok` IN (0, 1)),
	CONSTRAINT `gateway_health_logs_circuit` CHECK(`circuit_state` IN ('closed', 'open', 'half_open'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `gateway_health_logs_owner_profile` ON `gateway_health_logs` (`owner`, `profile_id`, `checked_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `course_skill_bindings` (
	`owner` text NOT NULL,
	`course` text NOT NULL,
	`skill_id` text NOT NULL,
	`discipline` text NOT NULL,
	`title` text NOT NULL,
	`rules_json` text DEFAULT '[]' NOT NULL,
	`token_count` integer DEFAULT 0 NOT NULL,
	`positive_signals` integer DEFAULT 0 NOT NULL,
	`negative_signals` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`auto_recommended` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`owner`, `course`),
	CONSTRAINT `course_skill_bindings_token_cap` CHECK(`token_count` BETWEEN 0 AND 420),
	CONSTRAINT `course_skill_bindings_version` CHECK(`version` >= 1)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `course_skill_bindings_owner_updated` ON `course_skill_bindings` (`owner`, `updated_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `learner_profiles` (
	`owner` text PRIMARY KEY NOT NULL,
	`slots_json` text NOT NULL,
	`directives_json` text DEFAULT '[]' NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`token_count` integer DEFAULT 0 NOT NULL,
	`interaction_count` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `learner_profiles_token_cap` CHECK(`token_count` BETWEEN 0 AND 480),
	CONSTRAINT `learner_profiles_version` CHECK(`version` >= 1)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `external_sync_links` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`provider` text NOT NULL,
	`course` text DEFAULT '' NOT NULL,
	`target_ref` text NOT NULL,
	`config_json` text DEFAULT '{}' NOT NULL,
	`note_mappings_json` text DEFAULT '{}' NOT NULL,
	`last_synced_at` integer,
	`updated_at` integer NOT NULL,
	CONSTRAINT `external_sync_links_provider` CHECK(`provider` IN ('obsidian', 'notion'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `external_sync_links_owner_provider_course` ON `external_sync_links` (`owner`, `provider`, `course`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `study_flashcard_schedules` (
	`owner` text NOT NULL,
	`card_id` text NOT NULL,
	`course` text DEFAULT '' NOT NULL,
	`doc_id` text,
	`thread_id` text,
	`note_id` text,
	`page` integer,
	`front` text DEFAULT '' NOT NULL,
	`stability` real DEFAULT 1.0 NOT NULL,
	`difficulty` real DEFAULT 5.0 NOT NULL,
	`elapsed_days` real DEFAULT 0.0 NOT NULL,
	`scheduled_days` real DEFAULT 1.0 NOT NULL,
	`ebbinghaus_step` integer DEFAULT 0 NOT NULL,
	`forgetting_risk` real DEFAULT 0.5 NOT NULL,
	`ease` real DEFAULT 2.5 NOT NULL,
	`reps` integer DEFAULT 0 NOT NULL,
	`lapses` integer DEFAULT 0 NOT NULL,
	`streak` integer DEFAULT 0 NOT NULL,
	`last_rating` text,
	`last_reviewed_at` integer,
	`next_review_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`owner`, `card_id`),
	CONSTRAINT `study_flashcard_schedules_rating` CHECK(`last_rating` IS NULL OR `last_rating` IN ('again', 'hard', 'good', 'easy')),
	CONSTRAINT `study_flashcard_schedules_step` CHECK(`ebbinghaus_step` BETWEEN 0 AND 6),
	CONSTRAINT `study_flashcard_schedules_risk` CHECK(`forgetting_risk` >= 0 AND `forgetting_risk` <= 1)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `study_flashcard_schedules_owner_due` ON `study_flashcard_schedules` (`owner`, `next_review_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `study_review_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`card_id` text NOT NULL,
	`course` text DEFAULT '' NOT NULL,
	`kind` text DEFAULT 'flashcard' NOT NULL,
	`rating` text NOT NULL,
	`scheduled_days` real DEFAULT 0 NOT NULL,
	`forgetting_risk` real DEFAULT 0 NOT NULL,
	`reviewed_at` integer NOT NULL,
	CONSTRAINT `study_review_logs_kind` CHECK(`kind` IN ('flashcard', 'exam_diagnostic', 'weakness_drill')),
	CONSTRAINT `study_review_logs_rating` CHECK(`rating` IN ('again', 'hard', 'good', 'easy'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `study_review_logs_owner_time` ON `study_review_logs` (`owner`, `reviewed_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `study_focus_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`course` text DEFAULT '' NOT NULL,
	`doc_id` text,
	`mode` text DEFAULT 'pomodoro' NOT NULL,
	`target_minutes` integer DEFAULT 25 NOT NULL,
	`active_seconds` integer DEFAULT 0 NOT NULL,
	`afk_paused_seconds` integer DEFAULT 0 NOT NULL,
	`activity_events` integer DEFAULT 0 NOT NULL,
	`pages_json` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`started_at` integer NOT NULL,
	`last_activity_at` integer NOT NULL,
	`ended_at` integer,
	CONSTRAINT `study_focus_sessions_mode` CHECK(`mode` IN ('pomodoro', 'countup')),
	CONSTRAINT `study_focus_sessions_status` CHECK(`status` IN ('active', 'paused_afk', 'paused_manual', 'completed'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `study_focus_sessions_owner_started` ON `study_focus_sessions` (`owner`, `started_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `study_digest_settings` (
	`owner` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT 0 NOT NULL,
	`recipient_email` text DEFAULT '' NOT NULL,
	`send_hour` integer DEFAULT 22 NOT NULL,
	`timezone` text DEFAULT 'Asia/Shanghai' NOT NULL,
	`gmail_transport` text DEFAULT 'auto' NOT NULL,
	`gmail_oauth_json` text,
	`last_sent_date` text,
	`updated_at` integer NOT NULL,
	CONSTRAINT `study_digest_settings_hour` CHECK(`send_hour` BETWEEN 0 AND 23),
	CONSTRAINT `study_digest_settings_transport` CHECK(`gmail_transport` IN ('auto', 'gmail_api', 'resend', 'local_eml'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `study_digest_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`digest_date` text NOT NULL,
	`recipient_email` text NOT NULL,
	`transport` text NOT NULL,
	`status` text NOT NULL,
	`subject` text NOT NULL,
	`html_body` text NOT NULL,
	`raw_mime` text,
	`deep_link_count` integer DEFAULT 0 NOT NULL,
	`summary_json` text DEFAULT '{}' NOT NULL,
	`provider_message_id` text,
	`error_message` text,
	`sent_at` integer NOT NULL,
	CONSTRAINT `study_digest_deliveries_status` CHECK(`status` IN ('sent', 'queued', 'failed', 'preview'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `study_digest_deliveries_owner_sent` ON `study_digest_deliveries` (`owner`, `sent_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `dev_clock_offsets` (
	`owner` text PRIMARY KEY NOT NULL,
	`offset_ms` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL
);
