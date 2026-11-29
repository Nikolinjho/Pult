UPDATE `events`
SET `data` = json_set(`data`, '$.kind', 'pult/' || substr(json_extract(`data`, '$.kind'), 4))
WHERE `type` = 'thread/extensionState/updated'
  AND json_valid(`data`)
  AND substr(json_extract(`data`, '$.kind'), 1, 3) = 'bb/';
--> statement-breakpoint
UPDATE OR IGNORE `plugins`
SET `id` = CASE WHEN `id` = 'bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(`id`, 5) END
WHERE (substr(`id`, 1, 4) = 'bb--' OR `id` = 'bb-guide');
--> statement-breakpoint
DELETE FROM `plugins`
WHERE (substr(`id`, 1, 4) = 'bb--' OR `id` = 'bb-guide');
--> statement-breakpoint
UPDATE OR IGNORE `plugin_kv`
SET `plugin_id` = CASE WHEN `plugin_id` = 'bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(`plugin_id`, 5) END
WHERE (substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide');
--> statement-breakpoint
DELETE FROM `plugin_kv`
WHERE (substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide');
--> statement-breakpoint
UPDATE OR IGNORE `plugin_settings`
SET `plugin_id` = CASE WHEN `plugin_id` = 'bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(`plugin_id`, 5) END
WHERE (substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide');
--> statement-breakpoint
DELETE FROM `plugin_settings`
WHERE (substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide');
--> statement-breakpoint
UPDATE OR IGNORE `plugin_schedules`
SET `plugin_id` = CASE WHEN `plugin_id` = 'bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(`plugin_id`, 5) END
WHERE (substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide');
--> statement-breakpoint
DELETE FROM `plugin_schedules`
WHERE (substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide');
--> statement-breakpoint
UPDATE OR IGNORE `thread_plugin_metadata`
SET `plugin_id` = CASE WHEN `plugin_id` = 'bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(`plugin_id`, 5) END
WHERE (substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide');
--> statement-breakpoint
DELETE FROM `thread_plugin_metadata`
WHERE (substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide');
--> statement-breakpoint
UPDATE `plugin_artifacts`
SET `plugin_id` = CASE WHEN `plugin_id` = 'bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(`plugin_id`, 5) END
WHERE (substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide');
--> statement-breakpoint
UPDATE `plugin_state_snapshots`
SET `plugin_id` = CASE WHEN `plugin_id` = 'bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(`plugin_id`, 5) END
WHERE (substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide');
--> statement-breakpoint
UPDATE `threads`
SET `origin_plugin_id` = CASE WHEN `origin_plugin_id` = 'bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(`origin_plugin_id`, 5) END
WHERE (substr(`origin_plugin_id`, 1, 4) = 'bb--' OR `origin_plugin_id` = 'bb-guide');
--> statement-breakpoint
UPDATE `queued_thread_messages`
SET `origin_plugin_id` = CASE WHEN `origin_plugin_id` = 'bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(`origin_plugin_id`, 5) END
WHERE (substr(`origin_plugin_id`, 1, 4) = 'bb--' OR `origin_plugin_id` = 'bb-guide');
--> statement-breakpoint
UPDATE `pending_interactions`
SET `plugin_id` = CASE WHEN `plugin_id` = 'bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(`plugin_id`, 5) END
WHERE (substr(`plugin_id`, 1, 4) = 'bb--' OR `plugin_id` = 'bb-guide');
--> statement-breakpoint
UPDATE `environments`
SET `environment_provider_plugin_id` = CASE WHEN `environment_provider_plugin_id` = 'bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(`environment_provider_plugin_id`, 5) END
WHERE (substr(`environment_provider_plugin_id`, 1, 4) = 'bb--' OR `environment_provider_plugin_id` = 'bb-guide');
--> statement-breakpoint
UPDATE `queued_thread_messages`
SET `waiting_on` = json_set(`waiting_on`, '$.pluginId', CASE WHEN json_extract(`waiting_on`, '$.pluginId') = 'bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(json_extract(`waiting_on`, '$.pluginId'), 5) END),
    `wait_holder` = 'plugin:' || CASE WHEN json_extract(`waiting_on`, '$.pluginId') = 'bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(json_extract(`waiting_on`, '$.pluginId'), 5) END
WHERE json_valid(`waiting_on`)
  AND json_extract(`waiting_on`, '$.kind') = 'plugin'
  AND (substr(json_extract(`waiting_on`, '$.pluginId'), 1, 4) = 'bb--' OR json_extract(`waiting_on`, '$.pluginId') = 'bb-guide');
--> statement-breakpoint
UPDATE `ui_preferences`
SET `value_json` = replace(replace(replace(`value_json`, '"plugin:bb--', '"plugin:pult--'), '"plugin:bb-guide/', '"plugin:pult-guide/'), '"bb--', '"pult--'),
    `revision` = `revision` + 1,
    `updated_at` = CAST(unixepoch('subsec') * 1000 AS INTEGER)
WHERE instr(`value_json`, '"plugin:bb--') > 0
  OR instr(`value_json`, '"plugin:bb-guide/') > 0
  OR instr(`value_json`, '"bb--') > 0;
--> statement-breakpoint
UPDATE `ui_preference_defaults`
SET `value_json` = replace(replace(replace(`value_json`, '"plugin:bb--', '"plugin:pult--'), '"plugin:bb-guide/', '"plugin:pult-guide/'), '"bb--', '"pult--')
WHERE instr(`value_json`, '"plugin:bb--') > 0
  OR instr(`value_json`, '"plugin:bb-guide/') > 0
  OR instr(`value_json`, '"bb--') > 0;
--> statement-breakpoint
UPDATE `plugins`
SET `source_builtin_name` = 'pult-guide'
WHERE `source_builtin_name` = 'bb-guide';
--> statement-breakpoint
UPDATE `plugins`
SET `source` = 'builtin:pult-guide'
WHERE `source` = 'builtin:bb-guide';
--> statement-breakpoint
UPDATE OR IGNORE `app_settings_values`
SET `key` = 'pluginProviders:' || CASE WHEN `key` = 'pluginProviders:bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(`key`, 21) END
WHERE (substr(`key`, 1, 20) = 'pluginProviders:bb--' OR `key` = 'pluginProviders:bb-guide');
--> statement-breakpoint
DELETE FROM `app_settings_values`
WHERE (substr(`key`, 1, 20) = 'pluginProviders:bb--' OR `key` = 'pluginProviders:bb-guide');
--> statement-breakpoint
UPDATE `app_settings_values`
SET `value` = replace(replace(`value`, '"pluginId":"bb--', '"pluginId":"pult--'), '"pluginId":"bb-guide"', '"pluginId":"pult-guide"')
WHERE `key` IN ('serverAccessOrigins', 'aiServiceSelections')
  AND (instr(`value`, '"pluginId":"bb--') > 0 OR instr(`value`, '"pluginId":"bb-guide"') > 0);
--> statement-breakpoint
UPDATE `events`
SET `data` = json_set(`data`, '$.originPluginId', CASE WHEN json_extract(`data`, '$.originPluginId') = 'bb-guide' THEN 'pult-guide' ELSE 'pult--' || substr(json_extract(`data`, '$.originPluginId'), 5) END)
WHERE `type` = 'client/turn/requested'
  AND json_valid(`data`)
  AND (substr(json_extract(`data`, '$.originPluginId'), 1, 4) = 'bb--' OR json_extract(`data`, '$.originPluginId') = 'bb-guide');
--> statement-breakpoint
UPDATE OR IGNORE `plugin_marketplace_icons`
SET `marketplace_name` = 'pult-official'
WHERE `marketplace_name` = 'bb-official';
--> statement-breakpoint
DELETE FROM `plugin_marketplace_icons`
WHERE `marketplace_name` = 'bb-official';
--> statement-breakpoint
UPDATE OR IGNORE `plugin_marketplaces`
SET `name` = 'pult-official'
WHERE `name` = 'bb-official';
--> statement-breakpoint
DELETE FROM `plugin_marketplaces`
WHERE `name` = 'bb-official';
--> statement-breakpoint
UPDATE `plugins`
SET `catalog_marketplace_name` = 'pult-official'
WHERE `catalog_marketplace_name` = 'bb-official';
