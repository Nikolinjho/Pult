ALTER TABLE `threads` ADD `snoozed_until` integer;--> statement-breakpoint
CREATE INDEX `threads_snoozed_until_idx` ON `threads` (`snoozed_until`) WHERE "threads"."snoozed_until" IS NOT NULL;