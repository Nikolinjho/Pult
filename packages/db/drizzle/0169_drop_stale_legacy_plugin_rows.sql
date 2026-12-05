DELETE FROM `plugin_kv`
WHERE substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide';
--> statement-breakpoint
DELETE FROM `plugin_settings`
WHERE substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide';
--> statement-breakpoint
DELETE FROM `plugin_schedules`
WHERE substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide';
--> statement-breakpoint
DELETE FROM `thread_plugin_metadata`
WHERE substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide';
--> statement-breakpoint
DELETE FROM `plugins`
WHERE substr(`id`, 1, 4) = 'bb--' OR `id` = 'bb-guide';
--> statement-breakpoint
DELETE FROM `plugin_marketplace_icons`
WHERE `marketplace_name` = 'bb-official';
--> statement-breakpoint
DELETE FROM `plugin_marketplaces`
WHERE `name` = 'bb-official';
