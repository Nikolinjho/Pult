import {
  builtInThemes,
  IDLE_PROVIDER_SESSION_TIMEOUT_MINUTES,
  pluginCommandId,
} from "@pult/domain";
import type {
  PluginCommandPaletteActionSlot,
  PluginFileOpenerSlot,
  PluginSettingsSectionSlot,
} from "@/lib/plugin-slots";
import {
  APP_COMMAND_GROUPS,
  localizeAppCommand,
} from "@/lib/app-command-metadata";
import { english, type Translate } from "@/lib/i18n";
import {
  EXPERIMENT_DEFINITIONS,
  visibleExperimentKeys,
} from "./experiment-definitions";
import {
  settingDescription,
  FOLLOW_UP_BEHAVIOR_OPTIONS,
  TERMINAL_RENDERERS,
  AI_TASK_ROWS,
} from "./setting-descriptions";
import type { IconName } from "@pult/shared-ui/icon";
import { getPluginConfigurationRoutePath } from "@/lib/route-paths";
import type { PluginSettingsEntry } from "./plugin-settings-entries";
import {
  PHONE_ACCESS_PLUGIN_ID,
  getSettingsSectionRoutePath,
  type SettingsNavSection,
  type SettingsSectionId,
} from "./settings-sections";

export type SettingsSearchCondition =
  | "browserLogins"
  | "composers"
  | "desktopBrowser"
  | "diffRenderers"
  | "fileOpeners"
  | "filePreferences"
  | "ghosttyTerminal"
  | "localhostLinkRewrite"
  | "performanceDiagnostics"
  | "sidebarNavigations"
  | "sourceCodeRenderers"
  | "threadLists";

export interface SettingsSearchSetting {
  anchor?: string | null;
  to?: string;
  keywords: readonly string[];
  localize?: (t: Translate) => {
    keywords: readonly string[];
    title: string;
  };
  title: string;
  when?: SettingsSearchCondition;
}

interface SettingsSearchSection {
  keywords: readonly string[];
  settings: readonly SettingsSearchSetting[];
}

const aiServiceKeywords = new Map(
  AI_TASK_ROWS.map((row) => [
    row.label,
    [row.hint, row.offDescription, "Automatic", "Off"],
  ]),
);

export const SETTINGS_SEARCH_INDEX: Record<
  SettingsSectionId,
  SettingsSearchSection
> = {
  general: {
    keywords: ["preferences"],
    settings: [
      {
        title: "Navigate to threads on creation",
        keywords: ["new thread", "open", "background"],
      },
      {
        title: "Default thread followup behavior",
        keywords: [
          "follow-up",
          "busy",
          "stop",
          ...FOLLOW_UP_BEHAVIOR_OPTIONS.flatMap((option) => [
            option.label,
            option.description,
          ]),
        ],
      },
      {
        title: "Thread archive confirmation",
        keywords: ["confirm", "child threads"],
      },
      {
        title: "Snooze presets",
        keywords: ["snooze", "remind", "later", "hide thread", "wake"],
      },
      {
        title: "Show messages from before a context clear",
        keywords: ["history", "clear context"],
      },
      {
        title: "Resume interrupted threads after a restart",
        keywords: ["recover", "crash", "update"],
      },
      {
        title: "Tool timeline",
        keywords: [
          "tool calls",
          "summarize shell commands",
          "terminal",
          "output",
          "hidden",
          "title",
          "summary",
          "full",
          "file reads",
          "searches",
          "file edits",
          "web fetch",
          "MCP",
        ],
      },
      {
        title: "Copy on select",
        keywords: ["clipboard", "terminal"],
      },
      {
        title: "Setup guide",
        keywords: [
          "onboarding",
          "getting started",
          "welcome",
          "interface tour",
          "тур по интерфейсу",
          "new features",
          "новые возможности",
        ],
      },
      {
        title: "App links",
        keywords: [
          "always allow",
          "native apps",
          "linear",
          "reflect",
          "slack",
          "application links",
          "deep links",
          "URL schemes",
          "approvals",
          "permissions",
        ],
      },
      {
        title: "Open links in the in-app browser",
        keywords: ["url", "web"],
        when: "desktopBrowser",
      },
      {
        title: "Rewrite localhost links",
        keywords: ["url", "port", "remote"],
        when: "localhostLinkRewrite",
      },
      {
        title: "Terminal renderer",
        keywords: [
          "emulator",
          ...Object.values(TERMINAL_RENDERERS).flatMap((option) => [
            option.title,
            option.description,
          ]),
        ],
        when: "ghosttyTerminal",
      },
      {
        title: "New branch prefix",
        keywords: ["git", "worktree", "branch name"],
      },
      {
        title: "Microphone",
        keywords: ["voice input", "audio", "dictation", "speech"],
      },
      {
        title: "Streamer mode",
        keywords: ["privacy", "screen share", "hide models"],
      },
      {
        title: "Show diagnostic events",
        keywords: ["debug", "troubleshooting", "logs"],
      },
    ],
  },
  providers: {
    keywords: ["agents", "models"],
    settings: [
      {
        title: "Allow faster service tiers",
        keywords: ["fast mode", "priority", "speed"],
      },
      {
        title: "Release idle agent sessions",
        keywords: [
          "memory",
          "RAM",
          "timeout",
          "retention",
          "cleanup",
          ...IDLE_PROVIDER_SESSION_TIMEOUT_MINUTES.map((minutes) =>
            minutes === 0 ? "ASAP" : `${minutes} minutes`,
          ),
        ],
      },
    ],
  },
  "ai-services": {
    keywords: ["llm"],
    settings: [
      {
        title: "Thread titles",
        keywords: [
          ...(aiServiceKeywords.get("Thread titles") ?? []),
          "naming",
          "branch names",
          "generate",
        ],
      },
      {
        title: "Commit messages",
        keywords: [
          ...(aiServiceKeywords.get("Commit messages") ?? []),
          "git",
          "generate",
        ],
      },
      {
        title: "Thread title rules",
        keywords: ["naming", "format", "prompt", "title style"],
      },
      {
        title: "Voice input",
        keywords: [
          ...(aiServiceKeywords.get("Voice input") ?? []),
          "transcription",
          "dictation",
          "microphone",
          "speech",
        ],
      },
      {
        title: "History search",
        keywords: [
          ...(aiServiceKeywords.get("History search") ?? []),
          "semantic search",
          "embeddings",
          "search by meaning",
          "index",
        ],
      },
    ],
  },
  appearance: {
    keywords: ["look", "interface"],
    settings: [
      {
        title: "Theme",
        keywords: ["dark mode", "light mode", "system", "color scheme"],
      },
      {
        title: "Palette",
        keywords: [
          "colors",
          "theme",
          "syntax highlighting",
          "custom",
          ...builtInThemes.map((theme) => theme.name),
        ],
      },
      {
        title: "Favicon color",
        keywords: [
          "icon",
          "tab",
          "default red orange yellow green teal blue purple pink",
        ],
      },
      {
        title: "Dark palette",
        keywords: ["night", "system", "light and dark"],
      },
      {
        title: "Palette file",
        keywords: ["export", "import", "duplicate", "copy", "css"],
      },
      {
        title: "Interface language",
        keywords: [
          "English",
          "Russian",
          "locale",
          "язык интерфейса",
          "русский",
          "английский",
        ],
      },
      { title: "Fade inactive splits", keywords: ["dim", "panes", "focus"] },
      {
        title: "Chat width",
        keywords: [
          "column",
          "messages",
          "composer",
          "narrow",
          "medium",
          "full",
        ],
      },
      {
        title: "Contrast",
        keywords: ["borders", "accessibility", "colors", "surfaces"],
      },
      {
        title: "Panel animations",
        keywords: ["motion", "speed", "duration", "sidebar", "reduce", "off"],
      },
      {
        title: "Interface font",
        keywords: [
          "typography",
          "font family",
          "font size",
          "text size",
          "zoom",
        ],
      },
      {
        title: "Prompt font",
        keywords: ["typography", "composer", "font size", "input"],
      },
      {
        title: "Monospace font",
        keywords: ["typography", "code font", "code size", "diffs", "mono"],
      },
      {
        title: "Terminal font size",
        keywords: ["typography", "terminal", "text size"],
      },
      {
        title: "Wrap code by default",
        keywords: ["word wrap", "line wrap", "diffs", "file previews"],
      },
      {
        title: "Font smoothing",
        keywords: ["typography", "antialiasing", "macOS", "grayscale"],
      },
      {
        title: "Navigation",
        keywords: ["sidebar", "rail", "top list", "layout", "labels", "plugin"],
        when: "sidebarNavigations",
      },
      {
        title: "Sidebar thread list",
        keywords: ["threads", "plugin"],
        when: "threadLists",
      },
      {
        title: "Show Needs you and Working sections",
        keywords: [
          "sidebar",
          "attention",
          "waiting",
          "question",
          "approval",
          "permission",
          "running",
          "active",
        ],
      },
      {
        title: "Badge for new features",
        keywords: [
          "What's in Pult",
          "features",
          "onboarding",
          "new",
          "explored",
          "navigation",
          "rail",
        ],
      },
      {
        title: "Source code",
        keywords: ["viewer", "renderer", "syntax highlighting", "files"],
        when: "sourceCodeRenderers",
      },
      {
        title: "Diffs",
        keywords: ["renderer", "split", "unified"],
        when: "diffRenderers",
      },
      {
        title: "Composer",
        keywords: ["prompt box", "input", "editor", "renderer", "plugin"],
        when: "composers",
      },
      {
        title: "Sidebar footer",
        keywords: ["reorder", "buttons", "navigation"],
      },
    ],
  },
  keyboard: {
    keywords: ["shortcuts", "keybindings", "hotkeys", "keys"],
    settings: [
      {
        title: "Show keyboard hints when holding CMD / Control",
        keywords: ["badges", "shortcut hints"],
      },
      ...APP_COMMAND_GROUPS.flatMap((group) =>
        group.commands.map((command) => {
          const original = localizeAppCommand(command, english);
          return {
            title: original.label,
            anchor: command.command,
            keywords: [
              group.label,
              command.command,
              original.description,
              ...original.keywords,
            ],
            localize: (t: Translate) => {
              const localized = localizeAppCommand(command, t);
              return {
                title: localized.label,
                keywords: [t(group.label), localized.description],
              };
            },
          };
        }),
      ),
    ],
  },
  browser: {
    keywords: [
      "cookies",
      "sessions",
      "import",
      "sign in",
      "login",
      "Bring signed-in sessions from a browser on this machine into the Pult browser, so previews and agent tabs open already logged in.",
    ],
    settings: [
      {
        title: "Automatic sign-in",
        keywords: ["password", "username", "login", "Keychain", "sites"],
        when: "browserLogins",
      },
      {
        title: "Keep sessions between restarts",
        keywords: ["cookies", "sessions", "restart", "sign in"],
        when: "browserLogins",
      },
    ],
  },
  files: {
    keywords: ["editor", "open with"],
    settings: [
      {
        title: "File preferences",
        keywords: ["editor", "directory default", "file default", "open with"],
        when: "filePreferences",
      },
      {
        title: "File openers",
        keywords: ["extensions", "file types", "viewer", "plugins"],
        when: "fileOpeners",
      },
    ],
  },
  projects: {
    keywords: [
      "repositories",
      "folders",
      "workspaces",
      "add project",
      "git checkout",
      "project settings",
      "Drag to change the order projects appear in the sidebar",
    ],
    settings: [],
  },
  machines: {
    keywords: [
      "hosts",
      "computers",
      "remote",
      "connection method",
      "default machine access",
      "add machine",
      "enroll",
      "Tailscale",
      "server address",
    ],
    settings: [],
  },
  mobile: {
    keywords: [
      "phone",
      "ios",
      "safari",
      "home screen",
      "private network",
      "Tailscale",
      "QR code",
      "tailnet",
      "scan",
      "Your Mac needs to stay awake and connected",
      "Add to Home Screen",
    ],
    settings: [],
  },
  "remote-access": {
    keywords: [
      "remote",
      "funnel",
      "public",
      "internet",
      "sign in",
      "login",
      "password",
      "passkey",
      "face id",
      "approve",
      "devices",
      "revoke",
      "lockout",
      "audit",
    ],
    settings: [
      {
        title: "Allow sign-in from other devices",
        keywords: ["remote access", "funnel", "gate", "listener"],
      },
      {
        title: "Sign-in methods",
        keywords: ["password", "passkey", "face id", "webauthn"],
      },
      {
        title: "Devices",
        keywords: ["approve", "deny", "revoke", "phone", "session"],
      },
      {
        title: "Recent activity",
        keywords: ["audit", "log", "failed sign-in", "blocked"],
      },
    ],
  },
  "environment-variables": {
    keywords: [
      "env",
      "secrets",
      "tokens",
      "gh_token",
      "scope",
      "override",
      "global",
      "import shell variables",
      "Pult passes these variables to its processes. Variables set for a project take precedence within that project.",
    ],
    settings: [],
  },
  plugins: {
    keywords: ["extensions", "manage", "uninstall"],
    settings: [],
  },
  experiments: {
    keywords: ["beta", "preview", "labs", "feature flags"],
    settings: visibleExperimentKeys(true).map((key) => ({
      title: EXPERIMENT_DEFINITIONS[key].label,
      keywords: [key, EXPERIMENT_DEFINITIONS[key].description],
      ...(key === "performanceDiagnostics" ? { when: key } : {}),
    })),
  },
  archived: {
    keywords: ["archive", "restore", "unarchive"],
    settings: [],
  },
};

export const BUNDLED_PLUGIN_SETTING_ROWS: Readonly<
  Record<
    string,
    readonly { key: string; label: string; keywords: readonly string[] }[]
  >
> = {
  "pult--mr-dashboard": [
    {
      key: "showOnThreadRows",
      label: "Merge request on thread rows",
      keywords: ["badge", "MR", "branch", "pipeline"],
    },
    {
      key: "openComments",
      label: "Open comments",
      keywords: ["review", "In Pult diff", "On the source site", "discussion"],
    },
    {
      key: "refreshInterval",
      label: "Refresh interval",
      keywords: ["sync", "2 minutes", "5 minutes", "15 minutes", "pipelines"],
    },
    {
      key: "hiddenStages",
      label: "Hidden pipeline stages",
      keywords: ["deploy", "verify", "jobs", "pipeline", "stage", "noise"],
    },
    {
      key: "collapseOlderThan",
      label: "Collapse merge requests older than",
      keywords: ["older", "stale", "days", "inactive", "archive"],
    },
    {
      key: "confirmStages",
      label: "Confirm runs in stages",
      keywords: ["deploy", "production", "release", "manual job", "run"],
    },
    {
      key: "startThread",
      label: "Start thread",
      keywords: ["watch", "worktree", "conflicts", "agent", "applications"],
    },
  ],
};

type SettingsSearchItemIcon =
  | { kind: "section"; name: IconName }
  | { kind: "plugin"; icon: string | null; pluginId: string };

export interface SettingsSearchItem {
  anchor: string | null;
  context: string | null;
  icon: SettingsSearchItemIcon;
  id: string;
  keywords: readonly string[];
  title: string;
  to: string;
}

export interface PluginSettingSearchEntry {
  description: string | null;
  options?: readonly string[];
  key: string;
  label: string;
  pluginId: string;
}

export interface SettingsSearchCatalog {
  rows?: Partial<Record<SettingsSectionId, readonly SettingsSearchSetting[]>>;
  optionKeywords?: Partial<
    Record<SettingsSectionId, Readonly<Record<string, readonly string[]>>>
  >;
}

interface BuildSettingsSearchItemsArgs extends SettingsSearchCatalog {
  translate?: Translate;
  commands?: readonly Pick<
    PluginCommandPaletteActionSlot,
    "title" | "id" | "pluginId"
  >[];
  openers?: readonly Pick<PluginFileOpenerSlot, "title" | "extensions">[];
  customSections?: readonly Pick<
    PluginSettingsSectionSlot,
    "id" | "title" | "description" | "pluginId" | "experimental_page"
  >[];
  conditions: ReadonlySet<SettingsSearchCondition>;
  pluginEntries: readonly PluginSettingsEntry[];
  pluginSettings: readonly PluginSettingSearchEntry[];
  sections: readonly SettingsNavSection[];
}

export function buildSettingsSearchItems(
  args: BuildSettingsSearchItemsArgs,
): SettingsSearchItem[] {
  const t = args.translate ?? english;
  return [
    ...args.sections.flatMap((section) => {
      const indexed = SETTINGS_SEARCH_INDEX[section.id];
      const icon = { kind: "section" as const, name: section.icon };
      const to = getSettingsSectionRoutePath(section.id);
      const dynamicSettings = [...(args.rows?.[section.id] ?? [])];
      if (section.id === "keyboard") {
        for (const command of args.commands ?? []) {
          dynamicSettings.push({
            title: command.title,
            anchor: pluginCommandId(command.pluginId, command.id),
            keywords: [command.pluginId, command.id, "plugin command"],
          });
        }
      }
      if (section.id === "appearance") {
        for (const custom of args.customSections ?? []) {
          if (custom.experimental_page !== "appearance") continue;
          dynamicSettings.push({
            title: custom.title
              ? t(custom.title)
              : custom.id.replace(/[-_]/gu, " "),
            anchor: custom.id,
            keywords: [
              custom.title ?? "",
              custom.description ?? "",
              t(custom.description ?? ""),
              custom.pluginId,
              "sidebar",
              "thread list",
            ],
          });
        }
      }
      if (section.id === "files") {
        const viewers = new Map<string, string[]>();
        for (const opener of args.openers ?? []) {
          for (const extension of opener.extensions) {
            const names = viewers.get(extension) ?? [];
            names.push(opener.title);
            viewers.set(extension, names);
          }
        }
        for (const [extension, names] of viewers) {
          dynamicSettings.push({
            title: `.${extension} files`,
            keywords: [
              "file opener",
              "viewer",
              "Automatic",
              "Built-in preview",
              ...names,
            ],
          });
        }
      }
      return [
        {
          anchor: null,
          context: null,
          icon,
          id: `section:${section.id}`,
          keywords: [section.label, ...indexed.keywords],
          title: t(section.label),
          to,
        },
        ...[...indexed.settings, ...dynamicSettings].flatMap(
          (setting, index) => {
            if (
              setting.when !== undefined &&
              !args.conditions.has(setting.when)
            )
              return [];
            const anchor =
              setting.anchor === undefined ? setting.title : setting.anchor;
            const localized = setting.localize?.(t);
            const description =
              anchor === null ? "" : settingDescription(setting.title);
            const target =
              setting.to && anchor !== null
                ? `${setting.to}:${anchor}`
                : (setting.to ?? anchor ?? setting.title);
            return [
              {
                anchor,
                context: t(section.label),
                icon,
                id: `setting:${section.id}:${target}`,
                keywords: [
                  setting.title,
                  section.label,
                  ...setting.keywords,
                  ...(localized?.keywords ?? []),
                  description,
                  t(description),
                  ...(args.optionKeywords?.[section.id]?.[
                    setting.anchor ?? setting.title
                  ] ?? []),
                ],
                title:
                  localized?.title ??
                  (index < indexed.settings.length ||
                  (section.id === "projects" && anchor !== null)
                    ? t(setting.title)
                    : setting.title),
                to: setting.to ?? to,
              },
            ];
          },
        ),
      ];
    }),
    ...args.pluginEntries.flatMap((plugin) => {
      const icon = {
        kind: "plugin" as const,
        icon: plugin.icon,
        pluginId: plugin.id,
      };
      const to = getPluginConfigurationRoutePath({ pluginId: plugin.id });
      return [
        {
          anchor: null,
          context: t("Plugin settings"),
          icon,
          id: `plugin:${plugin.id}`,
          keywords: [plugin.id],
          title: plugin.label,
          to,
        },
        ...(args.customSections ?? [])
          .filter(
            (section) =>
              section.pluginId === plugin.id &&
              (section.experimental_page === undefined ||
                (section.pluginId === PHONE_ACCESS_PLUGIN_ID &&
                  args.sections.some(
                    (page) => page.id === section.experimental_page,
                  ))),
          )
          .map((section) => ({
            anchor: section.id,
            context:
              section.experimental_page === "mobile" ? "iPhone" : plugin.label,
            icon,
            id: `plugin-section:${plugin.id}:${section.id}`,
            keywords: [
              section.id,
              plugin.label,
              section.title ?? "",
              section.description ?? "",
              t(section.description ?? ""),
            ],
            title: section.title
              ? t(section.title)
              : section.id.replace(/[-_]/gu, " "),
            to: section.experimental_page
              ? getSettingsSectionRoutePath(section.experimental_page)
              : to,
          })),
        ...(BUNDLED_PLUGIN_SETTING_ROWS[plugin.id] ?? []).map((setting) => ({
          anchor: setting.label,
          context: plugin.label,
          icon,
          id: `plugin-setting:${plugin.id}:${setting.key}`,
          keywords: [
            plugin.id,
            setting.key,
            settingDescription(setting.label),
            ...setting.keywords,
          ],
          title: setting.label,
          to,
        })),
        ...args.pluginSettings
          .filter((setting) => setting.pluginId === plugin.id)
          .map((setting) => ({
            anchor: setting.label,
            context: plugin.label,
            icon,
            id: `plugin-setting:${plugin.id}:${setting.key}`,
            keywords: [
              plugin.id,
              setting.key,
              setting.description ?? "",
              ...(setting.options ?? []),
            ],
            title: setting.label,
            to,
          })),
      ];
    }),
  ];
}

const TITLE_PREFIX_RANK = 0;
const TITLE_WORD_RANK = 1;
const TITLE_SUBSTRING_RANK = 2;
const TITLE_TOKENS_RANK = 3;
const KEYWORD_RANK = 4;

function normalizeSearchText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/gu, " ");
}

function rankSettingsSearchItem(
  item: SettingsSearchItem,
  query: string,
  tokens: readonly string[],
): number | null {
  const title = normalizeSearchText(item.title);
  if (title.startsWith(query)) return TITLE_PREFIX_RANK;
  if (title.includes(` ${query}`)) return TITLE_WORD_RANK;
  if (title.includes(query)) return TITLE_SUBSTRING_RANK;
  if (tokens.every((token) => title.includes(token))) return TITLE_TOKENS_RANK;
  const haystack = normalizeSearchText(
    [item.title, item.context ?? "", ...item.keywords].join(" "),
  );
  return tokens.every((token) => haystack.includes(token))
    ? KEYWORD_RANK
    : null;
}

export function searchSettings(
  query: string,
  items: readonly SettingsSearchItem[],
): SettingsSearchItem[] {
  const normalizedQuery = normalizeSearchText(query);
  if (normalizedQuery.length === 0) return [];
  const tokens = normalizedQuery.split(" ");
  return items
    .flatMap((item, index) => {
      const rank = rankSettingsSearchItem(item, normalizedQuery, tokens);
      return rank === null ? [] : [{ index, item, rank }];
    })
    .sort(
      (left, right) =>
        left.rank - right.rank ||
        Number(left.item.anchor !== null) -
          Number(right.item.anchor !== null) ||
        left.index - right.index,
    )
    .map((match) => match.item);
}

export const SETTINGS_SEARCH_ANCHOR_STATE_KEY = "settingsSearchAnchor";

export function readSettingsSearchAnchor(state: unknown): string | null {
  if (
    typeof state !== "object" ||
    state === null ||
    !(SETTINGS_SEARCH_ANCHOR_STATE_KEY in state)
  ) {
    return null;
  }
  const anchor = state[SETTINGS_SEARCH_ANCHOR_STATE_KEY];
  return typeof anchor === "string" ? anchor : null;
}
