export const RESERVED_PULT_CLI_COMMANDS: readonly string[] = [
  "browser",
  "diagnostics",
  "environment",
  "file",
  "git-guard",
  "guide",
  "help",
  "machine",
  "marketplace",
  "plugin",
  "project",
  "prompt-history",
  "provider",
  "remote",
  "server",
  "settings",
  "skill",
  "status",
  "terminal",
  "theme",
  "thread",
  "updates",
  "voice",
  "workspace",
];

export function pluginCliCall(pluginId: string, name: string): string {
  if (RESERVED_PULT_CLI_COMMANDS.includes(name))
    return `pult plugin run ${pluginId}`;
  return `pult ${name}`;
}
