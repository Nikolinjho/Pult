CREATE TABLE `pending_thread_deletions` (
	`thread_id` text PRIMARY KEY NOT NULL,
	`root_id` text NOT NULL,
	`request_id` text NOT NULL,
	`delete_after` integer NOT NULL,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`root_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `pending_thread_deletions_due_idx` ON `pending_thread_deletions` (`delete_after`);--> statement-breakpoint
CREATE INDEX `pending_thread_deletions_request_idx` ON `pending_thread_deletions` (`request_id`);