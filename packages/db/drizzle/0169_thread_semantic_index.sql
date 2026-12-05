CREATE TABLE `thread_semantic_chunks` (
	`id` text PRIMARY KEY NOT NULL,
	`segment_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`source_seq` integer NOT NULL,
	`chunk_index` integer NOT NULL,
	`text` text NOT NULL,
	`text_hash` text NOT NULL,
	`model_key` text NOT NULL,
	`dims` integer NOT NULL,
	`vector` blob NOT NULL,
	`message_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`segment_id`) REFERENCES `thread_search_segments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `thread_semantic_chunks_segment_idx` ON `thread_semantic_chunks` (`segment_id`,`chunk_index`);--> statement-breakpoint
CREATE INDEX `thread_semantic_chunks_model_message_idx` ON `thread_semantic_chunks` (`model_key`,`message_at`);--> statement-breakpoint
CREATE INDEX `thread_semantic_chunks_thread_idx` ON `thread_semantic_chunks` (`thread_id`);--> statement-breakpoint
CREATE TABLE `thread_semantic_index_state` (
	`model_key` text PRIMARY KEY NOT NULL,
	`cursor_updated_at` integer NOT NULL,
	`cursor_segment_id` text NOT NULL,
	`last_error` text,
	`last_run_at` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `thread_search_segments_updated_idx` ON `thread_search_segments` (`updated_at`,`id`);