import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RETIRED_PLUGIN_SUCCESSORS } from "@pult/domain";

export interface BundledPluginDefinition {
  name: string;
  pluginId: string;
  autoInstall: boolean;
  defaultEnabled: boolean;
}

export interface BundledPluginRegistration extends BundledPluginDefinition {
  rootDir: string;
}

interface ResolveBuiltinPluginRootPathArgs {
  moduleDir: string;
  name: string;
}

export const BUILTIN_PLUGINS_DIRECTORY_NAME = "builtin-plugins";

export const BUILTIN_PLUGIN_ID_PREFIX = "pult--";

const REPO_PLUGINS_DIRECTORY_NAME = "plugins";

export const BUILTIN_PLUGINS = [
  {
    name: "tailscale",
    pluginId: "pult--tailscale",
    defaultEnabled: true,
  },
  {
    name: "storage-retention",
    pluginId: "pult--storage-retention",
    defaultEnabled: false,
  },
  {
    name: "pult-guide",
    pluginId: "pult-guide",
    defaultEnabled: true,
  },
  {
    name: "browser-tools",
    pluginId: "pult--browser-tools",
    defaultEnabled: true,
  },
  {
    name: "ask-user-question",
    pluginId: "ask-user-question",
    defaultEnabled: false,
  },
  {
    name: "automations",
    pluginId: "automations",
    defaultEnabled: true,
  },
  {
    name: "environment-project-checkout",
    pluginId: "environment-project-checkout",
    defaultEnabled: true,
  },
  {
    name: "environment-git-worktree",
    pluginId: "environment-git-worktree",
    defaultEnabled: true,
  },
  {
    name: "environment-personal-workspace",
    pluginId: "environment-personal-workspace",
    defaultEnabled: true,
  },
  {
    name: "custom-instructions",
    pluginId: "custom-instructions",
    defaultEnabled: true,
  },
  {
    name: "inline-vis",
    pluginId: "inline-vis",
    defaultEnabled: true,
  },
  {
    name: "pdf-preview",
    pluginId: "pdf-preview",
    defaultEnabled: true,
  },
  {
    name: "provider-codex",
    pluginId: "provider-codex",
    defaultEnabled: true,
  },
  {
    name: "provider-claude-code",
    pluginId: "provider-claude-code",
    defaultEnabled: true,
  },
  {
    name: "provider-usage",
    pluginId: "pult--provider-usage",
    defaultEnabled: true,
  },
  {
    name: "local-servers",
    pluginId: "pult--local-servers",
    defaultEnabled: true,
  },
  {
    name: "keep-awake",
    pluginId: "keep-awake",
    defaultEnabled: true,
  },
  {
    name: "provider-retry",
    pluginId: "provider-retry",
    defaultEnabled: true,
  },
  {
    name: "files",
    pluginId: "pult--files",
    defaultEnabled: true,
  },
  {
    name: "git",
    pluginId: "pult--git",
    defaultEnabled: true,
  },
  {
    name: "mr-dashboard",
    pluginId: "pult--mr-dashboard",
    defaultEnabled: true,
  },
  {
    name: "github-pr-status",
    pluginId: "pult--github-pr-status",
    defaultEnabled: true,
  },
  {
    name: "secrets",
    pluginId: "secrets",
    defaultEnabled: true,
  },
  {
    name: "drafts",
    pluginId: "drafts",
    defaultEnabled: true,
  },
  {
    name: "thread-list",
    pluginId: "thread-list",
    defaultEnabled: true,
  },
  {
    name: "navigation",
    pluginId: "navigation",
    defaultEnabled: true,
  },
  {
    name: "prompt-library",
    pluginId: "pult--prompt-library",
    defaultEnabled: false,
  },
  {
    name: "mcp",
    pluginId: "pult--mcp",
    defaultEnabled: false,
  },
  {
    name: "push-notifications",
    pluginId: "push-notifications",
    defaultEnabled: true,
  },
  {
    name: "scheduled-send",
    pluginId: "scheduled-send",
    defaultEnabled: true,
  },
  {
    name: "agent-annotations",
    pluginId: "agent-annotations",
    defaultEnabled: false,
  },
  {
    name: "concurrency-limit",
    pluginId: "concurrency-limit",
    defaultEnabled: true,
  },
  {
    name: "side-chat",
    pluginId: "side-chat",
    defaultEnabled: true,
  },
  {
    name: "composer",
    pluginId: "pult--composer",
    defaultEnabled: true,
  },
].map((plugin): BundledPluginDefinition => ({
  ...plugin,
  autoInstall: true,
}));

export const OFFICIAL_PLUGINS = [
  {
    name: "browser-automation",
    pluginId: "browser-automation",
    defaultEnabled: false,
  },
  {
    name: "github",
    pluginId: "github",
    defaultEnabled: true,
  },
  {
    name: "docs",
    pluginId: "simple-notes",
    defaultEnabled: true,
  },
  {
    name: "memory",
    pluginId: "memory",
    defaultEnabled: true,
  },
  {
    name: "tasks",
    pluginId: "tasks",
    defaultEnabled: true,
  },
  {
    name: "theme-preview",
    pluginId: "theme-preview",
    defaultEnabled: true,
  },
].map((plugin): BundledPluginDefinition => ({
  ...plugin,
  autoInstall: false,
}));

export const BUNDLED_PLUGINS: readonly BundledPluginDefinition[] = [
  ...BUILTIN_PLUGINS,
  ...OFFICIAL_PLUGINS,
];

export interface RetiredBundledPlugin {
  pluginId: string;
  successorPluginId: string;
  carriedSettings: readonly string[];
}

const RETIRED_PLUGIN_CARRIED_SETTINGS: Readonly<
  Record<string, readonly string[]>
> = {
  "pult--provider-acp-next": ["customAgents"],
};

export const RETIRED_BUNDLED_PLUGINS: readonly RetiredBundledPlugin[] =
  Object.entries(RETIRED_PLUGIN_SUCCESSORS).map(
    ([pluginId, successorPluginId]) => ({
      pluginId,
      successorPluginId,
      carriedSettings: RETIRED_PLUGIN_CARRIED_SETTINGS[pluginId] ?? [],
    }),
  );

const builtinPluginsModuleDir = path.dirname(fileURLToPath(import.meta.url));

export function builtinPluginSource(name: string): string {
  return `builtin:${name}`;
}

export function resolveBuiltinPluginRootPathForModuleDir(
  args: ResolveBuiltinPluginRootPathArgs,
): string {
  const preparedCandidate = path.resolve(
    args.moduleDir,
    "../../../packages/bundled-plugins/dist",
    args.name,
  );
  if (existsSync(preparedCandidate)) return preparedCandidate;

  const packagedCandidate = path.resolve(
    args.moduleDir,
    BUILTIN_PLUGINS_DIRECTORY_NAME,
    args.name,
  );
  if (existsSync(packagedCandidate)) return packagedCandidate;

  const builtCheckoutCandidate = path.resolve(
    args.moduleDir,
    "../../..",
    REPO_PLUGINS_DIRECTORY_NAME,
    args.name,
  );
  if (existsSync(builtCheckoutCandidate)) return builtCheckoutCandidate;

  return path.resolve(
    args.moduleDir,
    "../../../../..",
    REPO_PLUGINS_DIRECTORY_NAME,
    args.name,
  );
}

export function resolveBuiltinPluginRootPath(name: string): string {
  return resolveBuiltinPluginRootPathForModuleDir({
    moduleDir: builtinPluginsModuleDir,
    name,
  });
}

export function listBundledPluginRegistrations(): BundledPluginRegistration[] {
  return BUNDLED_PLUGINS.map((plugin) => ({
    ...plugin,
    rootDir: resolveBuiltinPluginRootPath(plugin.name),
  }));
}
