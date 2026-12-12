-- Pagewise 2.0 additive schema migration:
-- 1. Document source highlights & margin annotations (`study_highlights`)
-- 2. Learning memory diagnostic metadata & topic state (`memory_evidence` columns + `memory_topic_state`)
-- 3. Refined note provenance & knowledge spiderweb edges (`study_notes` columns + `study_note_edges`)

CREATE TABLE `study_highlights` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`doc_id` text NOT NULL,
	`page` integer NOT NULL,
	`kind` text DEFAULT 'text' NOT NULL,
	`color` text DEFAULT 'amber' NOT NULL,
	`quote` text,
	`prefix` text,
	`suffix` text,
	`rects` text NOT NULL,
	`annotation` text,
	`thread_id` text,
	`note_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`doc_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`note_id`) REFERENCES `study_notes`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "study_highlights_page_positive" CHECK("study_highlights"."page" >= 1),
	CONSTRAINT "study_highlights_kind" CHECK("study_highlights"."kind" IN ('text','area')),
	CONSTRAINT "study_highlights_color" CHECK("study_highlights"."color" IN ('amber','coral','sage','sky','lavender'))
);
--> statement-breakpoint
CREATE INDEX `study_highlights_owner_doc_page` ON `study_highlights` (`owner`,`doc_id`,`page`);
--> statement-breakpoint
CREATE INDEX `study_highlights_owner_thread` ON `study_highlights` (`owner`,`thread_id`);
--> statement-breakpoint
CREATE INDEX `study_highlights_owner_note` ON `study_highlights` (`owner`,`note_id`);
--> statement-breakpoint
ALTER TABLE `memory_evidence` ADD `confidence` integer;
--> statement-breakpoint
ALTER TABLE `memory_evidence` ADD `misconception` text;
--> statement-breakpoint
ALTER TABLE `memory_evidence` ADD `error_type` text;
--> statement-breakpoint
CREATE TABLE `memory_topic_state` (
	`owner` text NOT NULL,
	`course` text NOT NULL,
	`topic_key` text NOT NULL,
	`mastery_score` integer DEFAULT 50 NOT NULL,
	`weakness_score` integer DEFAULT 0 NOT NULL,
	`gap_count` integer DEFAULT 0 NOT NULL,
	`progress_count` integer DEFAULT 0 NOT NULL,
	`practice_count` integer DEFAULT 0 NOT NULL,
	`last_gap_at` integer,
	`last_progress_at` integer,
	`last_reviewed_at` integer,
	`next_review_at` integer,
	`summary` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`owner`, `course`, `topic_key`),
	CONSTRAINT "memory_topic_state_mastery" CHECK("memory_topic_state"."mastery_score" BETWEEN 0 AND 100),
	CONSTRAINT "memory_topic_state_weakness_range" CHECK("memory_topic_state"."weakness_score" BETWEEN 0 AND 100)
);
--> statement-breakpoint
CREATE INDEX `memory_topic_state_weakness` ON `memory_topic_state` (`owner`,`course`,`weakness_score`);
--> statement-breakpoint
ALTER TABLE `study_notes` ADD `origin` text DEFAULT 'manual' NOT NULL;
--> statement-breakpoint
ALTER TABLE `study_notes` ADD `summary` text;
--> statement-breakpoint
ALTER TABLE `study_notes` ADD `tags` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
CREATE TABLE `study_note_edges` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`source_note_id` text NOT NULL,
	`target_note_id` text NOT NULL,
	`relation` text NOT NULL,
	`label` text NOT NULL,
	`rationale` text,
	`weight` integer DEFAULT 60 NOT NULL,
	`origin` text DEFAULT 'ai' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`source_note_id`) REFERENCES `study_notes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_note_id`) REFERENCES `study_notes`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "study_note_edges_distinct" CHECK("study_note_edges"."source_note_id" <> "study_note_edges"."target_note_id"),
	CONSTRAINT "study_note_edges_relation" CHECK("study_note_edges"."relation" IN ('prerequisite','contrast','extends','applies_to','resolves_weakness','related','manual')),
	CONSTRAINT "study_note_edges_origin" CHECK("study_note_edges"."origin" IN ('ai','manual')),
	CONSTRAINT "study_note_edges_weight" CHECK("study_note_edges"."weight" BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `study_note_edges_unique` ON `study_note_edges` (`owner`,`source_note_id`,`target_note_id`,`relation`);
--> statement-breakpoint
CREATE INDEX `study_note_edges_owner_source` ON `study_note_edges` (`owner`,`source_note_id`);
--> statement-breakpoint
CREATE INDEX `study_note_edges_owner_target` ON `study_note_edges` (`owner`,`target_note_id`);
