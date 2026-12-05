CREATE TABLE `remote_access_audit` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer NOT NULL,
	`event` text NOT NULL,
	`device_id` text,
	`ip` text,
	`detail` text
);
--> statement-breakpoint
CREATE INDEX `remote_access_audit_at_idx` ON `remote_access_audit` (`at`);--> statement-breakpoint
CREATE TABLE `remote_access_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`user_agent` text NOT NULL,
	`status` text NOT NULL,
	`approval_code` text NOT NULL,
	`token_hash` text,
	`created_at` integer NOT NULL,
	`decided_at` integer,
	`last_seen_at` integer,
	`last_ip` text
);
--> statement-breakpoint
CREATE INDEX `remote_access_devices_status_idx` ON `remote_access_devices` (`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `remote_access_devices_token_idx` ON `remote_access_devices` (`token_hash`);--> statement-breakpoint
CREATE TABLE `remote_access_passkeys` (
	`credential_id` text PRIMARY KEY NOT NULL,
	`device_id` text NOT NULL,
	`public_key_jwk` text NOT NULL,
	`sign_count` integer NOT NULL,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	FOREIGN KEY (`device_id`) REFERENCES `remote_access_devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `remote_access_passkeys_device_idx` ON `remote_access_passkeys` (`device_id`);--> statement-breakpoint
CREATE TABLE `remote_access_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`device_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`last_used_at` integer NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `remote_access_devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `remote_access_sessions_device_idx` ON `remote_access_sessions` (`device_id`);--> statement-breakpoint
CREATE TABLE `remote_access_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`password_hash` text,
	`ingress_port` integer,
	`updated_at` integer NOT NULL
);
