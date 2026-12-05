CREATE TABLE `project_default_branch_refreshes` (
	`project_id` text NOT NULL,
	`host_id` text NOT NULL,
	`path` text NOT NULL,
	`default_branch` text,
	`outcome` text NOT NULL,
	`new_commits` integer NOT NULL,
	`message` text,
	`trigger` text NOT NULL,
	`checked_at` integer NOT NULL,
	`last_updated_at` integer,
	PRIMARY KEY(`project_id`, `host_id`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`host_id`) REFERENCES `hosts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `project_git_settings` (
	`project_id` text PRIMARY KEY NOT NULL,
	`default_branch_commits` text NOT NULL,
	`branch_name_pattern` text NOT NULL,
	`keep_default_branch_fresh` integer NOT NULL,
	`default_branch_refresh_interval` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
