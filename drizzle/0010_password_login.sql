CREATE TABLE `site_auth_completion_guard` (
	`rejected` integer NOT NULL,
	CONSTRAINT "site_auth_completion_requires_verification" CHECK(0)
);
--> statement-breakpoint
CREATE TABLE `site_auth_rate_limits` (
	`scope_hash` text PRIMARY KEY NOT NULL,
	`window_start` integer NOT NULL,
	`attempts` integer NOT NULL,
	CONSTRAINT "site_auth_rate_limits_attempts" CHECK("site_auth_rate_limits"."attempts" > 0)
);
--> statement-breakpoint
CREATE TABLE `site_password_credentials` (
	`email` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`password_hash` text NOT NULL,
	`operation_id` text NOT NULL,
	`changed_at` integer NOT NULL,
	FOREIGN KEY (`owner`) REFERENCES `site_accounts`(`owner`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `site_password_credentials_owner` ON `site_password_credentials` (`owner`);--> statement-breakpoint
ALTER TABLE `site_email_challenges` ADD `purpose` text DEFAULT 'login' NOT NULL
  CONSTRAINT `site_email_challenges_purpose` CHECK (`purpose` IN ('login','register','reset','link'));
--> statement-breakpoint
ALTER TABLE `site_email_challenges` ADD `completion_id` text;
--> statement-breakpoint
ALTER TABLE `site_email_challenges` ADD `completion_hash` text;
