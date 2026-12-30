CREATE TABLE `thread_file_steps` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`thread_id` text NOT NULL,
	`host_id` text NOT NULL,
	`sequence` integer NOT NULL,
	`kind` text NOT NULL,
	`turn_id` text NOT NULL,
	`cwd` text NOT NULL,
	`before_commit` text NOT NULL,
	`after_commit` text NOT NULL,
	`changed_files` integer NOT NULL,
	`outcome` text,
	`started_at` integer NOT NULL,
	`completed_at` integer NOT NULL,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `thread_file_steps_thread_turn_kind_started_idx` ON `thread_file_steps` (`thread_id`,`turn_id`,`kind`,`started_at`);--> statement-breakpoint
CREATE INDEX `thread_file_steps_folder_completed_idx` ON `thread_file_steps` (`host_id`,`cwd`,`completed_at`);--> statement-breakpoint
CREATE INDEX `thread_file_steps_completed_idx` ON `thread_file_steps` (`completed_at`);