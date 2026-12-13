CREATE TABLE IF NOT EXISTS `study_exam_papers` (
  `id` text PRIMARY KEY NOT NULL,
  `owner` text NOT NULL,
  `course` text DEFAULT '' NOT NULL,
  `title` text NOT NULL,
  `preset` text DEFAULT 'cn_university' NOT NULL,
  `total_points` integer DEFAULT 100 NOT NULL,
  `duration_minutes` integer DEFAULT 120 NOT NULL,
  `paper_json` text NOT NULL,
  `tex_blank` text NOT NULL,
  `tex_solution` text NOT NULL,
  `source_doc_ids` text DEFAULT '[]' NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `study_exam_papers_owner_created` ON `study_exam_papers` (`owner`, `created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `study_exam_papers_owner_course` ON `study_exam_papers` (`owner`, `course`);
