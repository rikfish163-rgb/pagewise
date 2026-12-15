CREATE TABLE IF NOT EXISTS `external_sync_connections` (
	`owner` text NOT NULL,
	`provider` text NOT NULL,
	`workspace_name` text NOT NULL DEFAULT '',
	`workspace_icon` text,
	`token_enc` text NOT NULL,
	`default_target_id` text,
	`default_target_title` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY (`owner`, `provider`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `external_oauth_states` (
	`state` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`provider` text NOT NULL,
	`return_to` text NOT NULL DEFAULT '/#reader',
	`expires_at` integer NOT NULL
);
