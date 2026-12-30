CREATE TABLE `turn_token_usage` (
	`thread_id` text NOT NULL,
	`turn_id` text NOT NULL,
	`provider_thread_id` text NOT NULL,
	`project_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`model` text,
	`input_tokens` integer NOT NULL,
	`cache_read_tokens` integer NOT NULL,
	`cache_write_short_tokens` integer NOT NULL,
	`cache_write_long_tokens` integer NOT NULL,
	`output_tokens` integer NOT NULL,
	`last_total_tokens` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`thread_id`, `turn_id`, `provider_thread_id`)
);
--> statement-breakpoint
CREATE INDEX `turn_token_usage_created_idx` ON `turn_token_usage` (`created_at`);