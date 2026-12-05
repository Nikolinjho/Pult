import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { SkillProvider } from "@pult/server-contract";
import {
  ResourceInstallControl,
  ResourceListState,
  ResourceOverflowMenu,
} from "@pult/shared-ui/resource-list";
import { Switch } from "@pult/shared-ui/switch";
import { AddPluginDialog } from "@/components/plugin/management/AddPluginDialog";
import type { PluginCatalogSearchEntry } from "@/hooks/queries/plugin-catalog-queries";
import { pluginSourceQueryKey } from "@/hooks/queries/query-keys";
import type { PluginListItem } from "@/hooks/queries/plugin-settings-queries";
import {
  removePluginSlotRegistrations,
  setPluginSlotRegistrations,
} from "@/lib/plugin-slots";
import {
  CatalogPluginDetail,
  CatalogPluginDetailBanner,
  PluginDetail,
  PluginDetailBanners,
} from "@/components/tools/PluginDetail";
import {
  ProviderLogo,
  SkillProvenanceTooltip,
} from "@/components/tools/SkillsCollection";
import { PultLogo } from "@/components/ui/pult-logo";
import { ProvenancePill } from "@/components/tools/ProvenancePill";
import { SkillDetailView } from "@/components/tools/SkillDetailView";
import {
  makePluginListItem,
  makePluginRegistrationSet,
} from "@/test/fixtures/plugins";

export default {
  title: "Plugins and Skills/Detail states",
};

const noop = () => {};

function PluginStoryQueryBoundary({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => {
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          refetchOnMount: false,
          refetchOnReconnect: false,
          refetchOnWindowFocus: false,
        },
      },
    });
    for (const pluginId of [
      "github",
      "github-official",
      "github-app-surfaces",
      "enterprise-issue-tracker-synchronization",
    ]) {
      client.setQueryData(pluginSourceQueryKey(pluginId), {
        requested: `npm:@pult-plugins/${pluginId}`,
        resolved: "1.4.0",
        integrity: null,
        registry: "npm",
        engines: { pult: null, pultPluginSdk: null },
        installedAt: new Date(2026, 6, 8).getTime(),
        history: [],
      });
    }
    return client;
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function Story({
  title,
  description,
  renderedLabel = "Rendered page",
  renderedNote = "The real component",
  children,
}: {
  title: string;
  description: string;
  renderedLabel?: string;
  renderedNote?: string;
  children: ReactNode;
}) {
  return (
    <main
      className="mx-auto w-full max-w-[72rem] space-y-4 px-5 py-6"
      style={{ "--story-doc-width": "232px" } as CSSProperties}
    >
      <header>
        <h1 className="text-lg font-semibold text-foreground">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          {description}
        </p>
      </header>
      <div className="divide-y divide-border overflow-hidden rounded-md border border-border bg-card">
        <div className="grid grid-cols-[var(--story-doc-width)_minmax(0,1fr)] max-[900px]:hidden">
          <span className="flex flex-col border-r border-border bg-surface-recessed px-4 py-2">
            <span className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
              State
            </span>
            <span className="text-2xs text-subtle-foreground">
              When it happens
            </span>
          </span>
          <span className="flex flex-col px-4 py-2">
            <span className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
              {renderedLabel}
            </span>
            <span className="text-2xs text-subtle-foreground">
              {renderedNote}
            </span>
          </span>
        </div>
        {children}
      </div>
    </main>
  );
}

function State({
  name,
  note,
  children,
}: {
  name: string;
  note: string;
  children: ReactNode;
}) {
  return (
    <section className="grid grid-cols-[var(--story-doc-width)_minmax(0,1fr)] items-start max-[900px]:grid-cols-1">
      <div className="h-full border-r border-border bg-surface-recessed max-[900px]:border-b max-[900px]:border-r-0">
        <div className="sticky top-0 px-4 py-4">
          <h2 className="text-sm font-medium text-foreground">{name}</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {note}
          </p>
        </div>
      </div>
      <div className="min-w-0 px-5 py-5">{children}</div>
    </section>
  );
}

const SKILL_PATH = "/Users/you/.pult/skills/writing-voice/SKILL.md";

function SkillLeading({ provider }: { provider: SkillProvider | null }) {
  if (provider === null) {
    return <PultLogo />;
  }
  return <ProviderLogo providerId={provider} className="size-4" />;
}

function Skill({
  files = [SKILL_PATH],
  contentState = {
    kind: "ready" as const,
    content:
      "# writing-voice\n\nLead with the answer. Cut hedging. Prefer short sentences.",
  },
  titleBadge,
  headerActions,
  provider = null,
}: {
  files?: readonly string[];
  contentState?: Parameters<typeof SkillDetailView>[0]["contentState"];
  titleBadge?: Parameters<typeof SkillDetailView>[0]["titleBadge"];
  headerActions?: Parameters<typeof SkillDetailView>[0]["headerActions"];
  provider?: SkillProvider | null;
}) {
  return (
    <SkillDetailView
      leading={<SkillLeading provider={provider} />}
      title="writing-voice"
      path={SKILL_PATH}
      files={files}
      selectedPath={files[0] ?? SKILL_PATH}
      onSelectFile={noop}
      contentState={contentState}
      titleBadge={titleBadge}
      headerActions={headerActions}
    />
  );
}

export function SkillDetailStates() {
  return (
    <Story
      title="Skill detail states"
      description="A skill page is Files (only when there is more than one) then Definition. Everything else is a state of those two sections or of the route around them."
    >
      <State
        name="Single file"
        note="The common case: one SKILL.md, so no Files section is rendered."
      >
        <Skill />
      </State>

      <State
        name="Multiple files"
        note="Files appears above Definition and never below it."
      >
        <Skill
          files={[SKILL_PATH, "/Users/you/.pult/skills/writing-voice/tone.md"]}
        />
      </State>

      <State
        name="Provider-owned"
        note="A skill discovered under Claude Code or Codex carries that provider's logo where a Pult-owned skill carries the Pult mark."
      >
        <Skill provider="claude-code" />
      </State>

      <State
        name="Content loading"
        note="The selected file is still being read. The page keeps its shape."
      >
        <Skill contentState={{ kind: "loading" }} />
      </State>

      <State
        name="Content failed"
        note="Explains what failed and offers a specific retry inside the affected section. The copy stays neutral; the red icon carries failure severity."
      >
        <Skill
          contentState={{
            kind: "error",
            message: "Couldn't read SKILL.md.",
            onRetry: noop,
          }}
        />
      </State>

      <State
        name="Pult Official"
        note="A skill that ships with Pult uses the same publisher badge as a Pult Official plugin. Its read-only behavior remains a separate permission fact."
      >
        <Skill
          titleBadge={{
            label: "Pult Official",
            tooltip: "Ships with Pult",
          }}
        />
      </State>

      <State
        name="Included"
        note="A skill supplied by another plugin names that dependency without implying that the skill was acquired separately."
      >
        <Skill
          titleBadge={{
            label: "Included",
            tooltip: (
              <SkillProvenanceTooltip
                prefix="Included with"
                providerId={null}
                name="GitHub plugin"
              />
            ),
          }}
        />
      </State>

      <State
        name="Imported"
        note="Ownership is passive: a skill Pult cannot write shows its origin as a status, with no edit or acquisition control."
      >
        <Skill
          provider="claude-code"
          titleBadge={{
            label: "Imported",
            tooltip: (
              <SkillProvenanceTooltip
                prefix="Discovered from"
                providerId="claude-code"
                name="Claude Code"
              />
            ),
          }}
        />
      </State>

      <State
        name="Before ownership"
        note="A registry skill has no ownership badge. Fork is the acquisition action at the trailing edge of the detail header."
      >
        <Skill
          headerActions={
            <ResourceInstallControl
              accessibleLabel="Fork writing-voice into a new skill"
              label="Fork"
              icon="Fork"
              onAction={noop}
            />
          }
        />
      </State>

      <State
        name="Route loading"
        note="Before the skill itself resolves. Shares one treatment with plugins and automations."
      >
        <ResourceListState
          state="loading"
          message="Loading skill"
          layout="detail"
        />
      </State>

      <State name="Route not found" note="The skill does not exist locally.">
        <ResourceListState
          state="empty"
          message="Skill not found."
          layout="detail"
        />
      </State>

      <State
        name="Source unavailable"
        note="Deliberately distinct from not-found: the skill exists, its external source does not."
      >
        <ResourceListState
          state="error"
          message="This registry skill is no longer available from its source."
          layout="detail"
          onRetry={noop}
        />
      </State>
    </Story>
  );
}

const PLUGIN: PluginListItem = makePluginListItem({
  id: "github",
  source: "npm:@pult-plugins/github",
  rootDir: "/Users/you/.pult/plugins/github",
  version: "1.4.0",
  description: "Browse GitHub issues and pull requests without leaving Pult.",
  name: "GitHub",
  icon: "Github",
  sourceDisplay: "npm · @pult-plugins/github",
});

const NEXT_RUN_AT = new Date(2027, 0, 15, 9).getTime();

const STATIC_CAPABILITIES: PluginListItem["capabilities"] = [
  {
    kind: "skill",
    id: "skills",
    label: "skills",
    detail: "Skills bundled with this plugin",
  },
  {
    kind: "theme",
    id: "github.dark",
    label: "GitHub Dark",
    detail: "A dark palette matching github.com",
  },
];

const FULL_PLUGIN: PluginListItem = {
  ...PLUGIN,
  cliCommand: { name: "gh", summary: "Work with GitHub from the terminal" },
  services: [
    { name: "issue-sync", state: "running" },
    { name: "webhook-listener", state: "backoff" },
    { name: "indexer", state: "stopped" },
  ],
  schedules: [
    {
      name: "daily-digest",
      cron: "0 9 * * *",
      nextRunAt: NEXT_RUN_AT,
      lastRunAt: null,
      lastStatus: "ok",
      lastError: null,
    },
    {
      name: "stale-sweep",
      cron: "0 3 * * 0",
      nextRunAt: NEXT_RUN_AT,
      lastRunAt: null,
      lastStatus: "error",
      lastError: "GitHub API rate limit exceeded",
    },
  ],
  capabilities: [
    ...STATIC_CAPABILITIES,
    {
      kind: "agent-tool",
      id: "gh_search",
      label: "gh_search",
      detail: "Search issues and pull requests",
    },
    {
      kind: "thread-integration",
      id: "mention:pr",
      label: "Pull requests",
      detail: "Mentions with #",
    },
  ],
};

const APP_SURFACE_PLUGIN = {
  ...PLUGIN,
  id: "github-app-surfaces",
  app: { hasApp: true, bundle: null },
} satisfies PluginListItem;

const AWKWARD_PLUGIN: PluginListItem = {
  ...FULL_PLUGIN,
  id: "enterprise-issue-tracker-synchronization",
  name: "Enterprise Issue Tracker Synchronization",
  rootDir:
    "/Users/you/.pult/plugins/enterprise-issue-tracker-synchronization/packages/runtime",
  description:
    "Keeps issues, pull requests, review comments, and release checklists synchronized between Pult threads and your issue tracker, including bidirectional status mapping, attachment mirroring, and per-project field translation.",
  cliCommand: {
    name: "enterprise-issue-tracker-sync",
    summary:
      "Synchronize issues, pull requests, and release checklists in both directions",
  },
  capabilities: [
    ...FULL_PLUGIN.capabilities,
    {
      kind: "agent-tool",
      id: "enterprise_issue_tracker_bulk_transition",
      label: "enterprise_issue_tracker_bulk_transition",
      detail:
        "Transition many issues at once, respecting per-project workflow rules and required fields",
    },
    {
      kind: "thread-integration",
      id: "mention:release-checklist",
      label: "Release checklists",
      detail: "Mentions with @ and #",
    },
  ],
};

const BUNDLED_PLUGIN: PluginListItem = {
  ...PLUGIN,
  id: "github-bundled",
  source: "builtin:github",
  rootDir: "/managed/plugins/github",
  provenance: "builtin",
  sourceDisplay: "Ships with Pult",
  capabilities: STATIC_CAPABILITIES,
};

const UNINSTALLED_CATALOG_PLUGIN = {
  entryId: "github",
  marketplace: "pult-official",
  pluginId: "github",
  displayName: "GitHub",
  description: "Browse GitHub issues and pull requests without leaving Pult.",
  icon: "Github",
  iconUrl: null,
  iconTinted: false,
  categoryId: "code-and-reviews",
  category: "Code & Reviews",
  overview: `Review pull requests and triage issues from the thread you are working in.

## What you get

- A pull request panel with checks, reviews, and the diff for the current branch.
- Issue search that attaches an issue to the thread as context.
- A \`pult github\` command for agents to open, update, and comment on pull requests.

## How it works

Sign in once with \`gh auth login\`. The plugin reuses your GitHub CLI session and never stores a token of its own.`,
  screenshots: [],
  collections: [],
  source: "builtin:github",
  repositoryUrl: null,
  marketplaceDisplayName: "Pult Official",
  publisherKey: "pult-official",
  publisherLabel: "Pult Official",
  official: true,
  listings: [],
  author: null,
  installed: false,
  conflictingInstallSource: null,
  installedByDefault: false,
  installs: null,
  compatible: true,
  incompatibleReason: null,
} satisfies PluginCatalogSearchEntry;

function Plugin({
  plugin,
  isLoading = false,
}: {
  plugin: PluginListItem | null;
  isLoading?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      {plugin === null ? null : (
        <div className="-mx-4 md:-mx-5">
          <PluginDetailBanners
            plugin={plugin}
            catalogEntry={null}
            catalogEntries={[]}
            onOpenPlugin={noop}
          />
        </div>
      )}
      <div className="pt-3 md:pt-4">
        <PluginDetail
          isLoading={isLoading}
          plugin={plugin}
          pending={false}
          openSourceDisabled
          onToggle={noop}
          onEdit={noop}
          onOpenSource={noop}
          onDelete={noop}
          catalogEntries={[]}
          onOpenPlugin={noop}
        />
      </div>
    </div>
  );
}

function CatalogPlugin({
  entry = UNINSTALLED_CATALOG_PLUGIN,
}: {
  entry?: PluginCatalogSearchEntry;
}) {
  const [installOpen, setInstallOpen] = useState(false);
  return (
    <>
      <div className="-mx-4 md:-mx-5">
        <CatalogPluginDetailBanner entry={entry} onOpenPlugin={noop} />
      </div>
      <div className="pt-3 md:pt-4">
        <CatalogPluginDetail
          entry={entry}
          onInstall={() => setInstallOpen(true)}
          catalogEntries={[entry]}
          onOpenPlugin={noop}
        />
      </div>
      <AddPluginDialog
        open={installOpen}
        initial={{
          entryId: entry.entryId,
          pluginId: entry.pluginId,
          marketplace: "pult-official",
          publisherLabel: "Pult Official",
          displayName: entry.displayName,
          icon: entry.icon,
          iconUrl: entry.iconUrl,
          iconTinted: entry.iconTinted,
          source: entry.source,
        }}
        onOpenChange={setInstallOpen}
      />
    </>
  );
}

function PluginWithAppSurfaces() {
  useEffect(() => {
    setPluginSlotRegistrations(
      APP_SURFACE_PLUGIN.id,
      makePluginRegistrationSet({
        navPanels: [
          {
            id: "issues",
            title: "Issues",
            icon: "Github",
            path: "issues",
            component: () => null,
          },
        ],
        threadPanelActions: [
          {
            id: "open-pr",
            title: "Open pull request",
            icon: "GitPullRequest",
            component: () => null,
          },
        ],
        sidebarFooterActions: [],
        fileOpeners: [],
      }),
    );
    return () => removePluginSlotRegistrations(APP_SURFACE_PLUGIN.id);
  }, []);
  return <Plugin plugin={APP_SURFACE_PLUGIN} />;
}

export function PluginDetailStates() {
  return (
    <PluginStoryQueryBoundary>
      <Story
        title="Plugin detail states"
        description="An uninstalled Pult Official plugin shows the catalog facts Pult can verify and offers Install. Once installed, the page adds runtime capabilities, settings, services, and schedules when they apply."
      >
        <State
          name="Before ownership"
          note="An uninstalled Pult Official plugin opens as a real detail page. Install is the primary header action; the full-trust confirmation is the commit step."
        >
          <CatalogPlugin />
        </State>

        <State
          name="Before ownership · incompatible"
          note="The same page keeps Install visible but disabled. Its acquisition blocker uses the same full-width notice alignment as installed-plugin conditions, while the copy keeps the taxonomy clear."
        >
          <CatalogPlugin
            entry={{
              ...UNINSTALLED_CATALOG_PLUGIN,
              compatible: false,
              incompatibleReason: "Requires Pult 0.20 or newer.",
            }}
          />
        </State>

        <State
          name="Full"
          note="Capabilities names what the plugin adds. Background services use a conventional Status/Service table; scheduled jobs use a separate table for next-run and failure detail."
        >
          <Plugin plugin={FULL_PLUGIN} />
        </State>

        <State
          name="Minimal"
          note="Nothing user-facing is declared, so Capabilities says so rather than vanishing, and neither activity section renders."
        >
          <Plugin plugin={PLUGIN} />
        </State>

        <State
          name="Disabled"
          note="Manifest-declared skills and themes stay accurate; the live capabilities are deferred honestly."
        >
          <Plugin
            plugin={{
              ...PLUGIN,
              enabled: false,
              status: "disabled",
              capabilities: STATIC_CAPABILITIES,
            }}
          />
        </State>

        <State
          name="Unhealthy"
          note="Runtime health is the primary banner. It explains the user-facing condition and recovery without exposing the service identifier or unrelated cumulative handler failures."
        >
          <Plugin
            plugin={{
              ...FULL_PLUGIN,
              status: "degraded",
              statusDetail: "service issue-sync did not stop",
              handlerStats: {
                count: 12,
                totalMs: 340,
                maxMs: 90,
                errorCount: 3,
              },
            }}
          />
        </State>

        <State
          name="App surfaces"
          note="Surfaces a plugin frontend registers in the browser once it loads. They enrich Capabilities; the manifest alone cannot name them."
        >
          <PluginWithAppSurfaces />
        </State>

        <State
          name="Awkward content"
          note="Long unbroken names, a wordy description, and every capability group at once. Real plugins are messier than fixtures; this is where wrapping and truncation break."
        >
          <Plugin plugin={AWKWARD_PLUGIN} />
        </State>

        <State
          name="Pult Official · catalog"
          note="Installed from Pult's catalog. It shares the Pult Official badge with built-in plugins, while its install date and ownership menu preserve the lifecycle difference."
        >
          <Plugin plugin={CATALOG_PLUGIN} />
        </State>

        <State
          name="Pult Official · built-in"
          note="Ships with Pult. The badge matches catalog-installed official plugins; the missing install date and ownership menu show that it cannot be uninstalled separately."
        >
          <Plugin plugin={BUNDLED_PLUGIN} />
        </State>

        <State name="Route loading" note="Before the plugin list resolves.">
          <Plugin plugin={null} isLoading />
        </State>

        <State
          name="Route not found"
          note="No plugin with this id is installed."
        >
          <ResourceListState
            state="empty"
            message="Plugin not found."
            layout="detail"
          />
        </State>

        <State
          name="Route failed"
          note="The list request failed; retry is the only useful action."
        >
          <ResourceListState
            state="error"
            message="Couldn't load plugin."
            layout="detail"
            onRetry={noop}
          />
        </State>
      </Story>
    </PluginStoryQueryBoundary>
  );
}

export function PluginBannerStates() {
  return (
    <PluginStoryQueryBoundary>
      <Story
        title="Plugin health banners"
        description="Each present-tense runtime condition appears in its production position on the real plugin detail page: a full-width banner above the plugin identity and content it affects."
        renderedLabel="Rendered detail page"
        renderedNote="The real health banner above the plugin page"
      >
        <State
          name="Health · Failed"
          note="The plugin runtime or browser interface could not start. The banner gives Reload recovery without exposing the underlying process error."
        >
          <Plugin
            plugin={{
              ...PLUGIN,
              status: "error",
              statusDetail: "worker process exited unexpectedly",
            }}
          />
        </State>

        <State
          name="Health · Degraded"
          note="The plugin still runs while a background service finishes stopping. The banner gives the supported wait-and-reload recovery; service identifiers and cumulative handler failures remain diagnostic data."
        >
          <Plugin
            plugin={{
              ...FULL_PLUGIN,
              status: "degraded",
              statusDetail: "service issue-sync did not stop",
              handlerStats: {
                count: 12,
                totalMs: 340,
                maxMs: 90,
                errorCount: 3,
              },
            }}
          />
        </State>

        <State
          name="Health · Incompatible"
          note="The installed plugin cannot run with this version of Pult. The banner directs the user to install a compatible version without repeating the server's raw compatibility string."
        >
          <Plugin
            plugin={{
              ...PLUGIN,
              status: "incompatible",
              statusDetail: "requires Pult 0.20 or newer",
            }}
          />
        </State>

        <State
          name="Health · Missing"
          note="The installed entry remains, but its plugin files are missing. The banner gives the source-appropriate remove-and-reinstall resolution."
        >
          <Plugin
            plugin={{
              ...PLUGIN,
              status: "missing",
              statusDetail: "plugin directory was not found",
            }}
          />
        </State>

        <State
          name="Health · Needs configuration"
          note="Required settings are incomplete. Saving Settings reloads the plugin, so the banner adds no duplicate action."
        >
          <Plugin
            plugin={{
              ...PLUGIN,
              status: "needs-configuration",
              statusDetail: "an API token is required",
              hasSettings: true,
            }}
          />
        </State>

        <State
          name="Health · Needs configuration · external"
          note="The required value lives outside the Settings section. The plugin-authored message names it, and Reload becomes the supported action after the user adds it."
        >
          <Plugin
            plugin={{
              ...PLUGIN,
              status: "needs-configuration",
              statusDetail: "Set GITHUB_TOKEN in the server environment.",
              hasSettings: false,
            }}
          />
        </State>
      </Story>
    </PluginStoryQueryBoundary>
  );
}

function NoControl({ children }: { children: ReactNode }) {
  return (
    <span className="text-xs italic text-subtle-foreground">{children}</span>
  );
}

function ControlTable({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div>
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
      <div className="max-w-full overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
          <thead className="bg-surface-recessed/55 text-xs text-muted-foreground">
            <tr>
              <th className="w-48 px-3 py-2 text-left font-medium">State</th>
              <th className="w-64 px-3 py-2 text-left font-medium">
                Rendered control
              </th>
              <th className="px-3 py-2 text-left font-medium">Meaning</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">{children}</tbody>
        </table>
      </div>
    </section>
  );
}

function ControlRow({
  state,
  control,
  meaning,
}: {
  state: string;
  control: ReactNode;
  meaning: ReactNode;
}) {
  return (
    <tr>
      <th className="px-3 py-2.5 text-left align-top text-xs font-medium text-foreground">
        {state}
      </th>
      <td className="px-3 py-2.5 text-left align-top">
        <div className="flex min-h-7 items-start justify-start">{control}</div>
      </td>
      <td className="px-3 py-2.5 text-left align-top text-xs leading-relaxed text-muted-foreground">
        {meaning}
      </td>
    </tr>
  );
}

const CATALOG_PLUGIN = {
  ...PLUGIN,
  id: "github-official",
  provenance: "catalog",
  catalogEntryId: "github",
  publisherLabel: "Pult Community",
} satisfies PluginListItem;

const pluginUninstallItems = [
  {
    label: "Uninstall",
    icon: "Trash2" as const,
    tone: "destructive" as const,
    onSelect: noop,
  },
];

const pluginCatalogItems = [
  {
    label: "Uninstall",
    icon: "Trash2" as const,
    tone: "destructive" as const,
    onSelect: noop,
  },
];

const pluginLocalItems = [
  { label: "Edit", icon: "Edit" as const, onSelect: noop },
  { label: "Open source", icon: "ExternalLink" as const, onSelect: noop },
  {
    label: "Remove from Pult",
    icon: "Trash2" as const,
    tone: "destructive" as const,
    onSelect: noop,
  },
];

const skillLocalItems = [
  { label: "Edit", icon: "Edit" as const, onSelect: noop },
  { label: "Open source", icon: "ExternalLink" as const, onSelect: noop },
  { kind: "separator" as const },
  {
    label: "Delete",
    icon: "Trash2" as const,
    tone: "destructive" as const,
    onSelect: noop,
  },
];

export function ResourceControlStates() {
  return (
    <PluginStoryQueryBoundary>
      <main className="mx-auto w-full max-w-[72rem] space-y-8 px-5 py-6">
        <header>
          <h1 className="text-lg font-semibold text-foreground">
            Resource badge and button states
          </h1>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">
            The real controls used by Plugins and Skills, grouped by the meaning
            they carry. Cells are deliberately left-aligned so shape, weight,
            and vocabulary can be compared directly.
          </p>
        </header>

        <ControlTable
          title="Before ownership"
          description="Install and Fork are sibling acquisition actions. They share one control shape; their verbs describe what ownership means for each resource."
        >
          <ControlRow
            state="Plugin · Install"
            control={
              <ResourceInstallControl
                accessibleLabel="Install example plugin"
                onAction={noop}
              />
            }
            meaning="Canonical Pult Official plugin acquisition action on both Browse and the pre-ownership detail page."
          />
          <ControlRow
            state="Plugin · installing"
            control={
              <ResourceInstallControl
                accessibleLabel="Install example plugin"
                pending
                onAction={noop}
              />
            }
            meaning="The same acquisition action while installation is in flight."
          />
          <ControlRow
            state="Skill · Fork"
            control={
              <ResourceInstallControl
                accessibleLabel="Fork example skill into a new skill"
                label="Fork"
                icon="Fork"
                onAction={noop}
              />
            }
            meaning="Creates a new Pult-owned skill from a registry source on the skill detail page."
          />
          <ControlRow
            state="Skill · forking"
            control={
              <ResourceInstallControl
                accessibleLabel="Fork example skill into a new skill"
                label="Fork"
                icon="Fork"
                pending
                pendingLabel="Forking"
                onAction={noop}
              />
            }
            meaning="The sibling skill acquisition action while the fork is in flight."
          />
        </ControlTable>

        <ControlTable
          title="Owned detail-page badges"
          description="Badges appear only when provenance changes how the resource should be understood. Ordinary owned resources stay unlabelled in their detail-page stories."
        >
          <ControlRow
            state="Skill · Pult Official"
            control={
              <ProvenancePill label="Pult Official" tooltip="Ships with Pult" />
            }
            meaning="A skill that ships with Pult."
          />
          <ControlRow
            state="Skill · Included"
            control={
              <ProvenancePill
                label="Included"
                tooltip={
                  <SkillProvenanceTooltip
                    prefix="Included with"
                    providerId="claude-code"
                    name="GitHub plugin"
                  />
                }
              />
            }
            meaning="A skill bundled inside another plugin."
          />
          <ControlRow
            state="Skill · Imported"
            control={
              <ProvenancePill
                label="Imported"
                tooltip={
                  <SkillProvenanceTooltip
                    prefix="Discovered from"
                    providerId="claude-code"
                    name="Claude Code"
                  />
                }
              />
            }
            meaning="A skill discovered from another provider."
          />
        </ControlTable>

        <ControlTable
          title="Plugin lifecycle and ownership actions"
          description="The provenance badge never doubles as a control. Runtime lifecycle and destructive ownership actions remain separate."
        >
          <ControlRow
            state="Enabled"
            control={
              <Switch
                checked
                aria-label="Disable example plugin"
                onCheckedChange={noop}
              />
            }
            meaning="The plugin runtime is enabled."
          />
          <ControlRow
            state="Disabled"
            control={
              <Switch
                checked={false}
                aria-label="Enable example plugin"
                onCheckedChange={noop}
              />
            }
            meaning="The plugin remains installed but its runtime is disabled."
          />
          <ControlRow
            state="Lifecycle pending"
            control={
              <Switch
                checked
                disabled
                aria-label="Plugin update pending"
                onCheckedChange={noop}
              />
            }
            meaning="A plugin mutation is in flight, so the lifecycle switch cannot race it."
          />
          <ControlRow
            state="Direct installed actions"
            control={
              <ResourceOverflowMenu
                label="Direct plugin actions"
                items={pluginUninstallItems}
              />
            }
            meaning="Direct installs can be submitted to the marketplace or uninstalled."
          />
          <ControlRow
            state="Catalog installed actions"
            control={
              <ResourceOverflowMenu
                label="Catalog plugin actions"
                items={pluginCatalogItems}
              />
            }
            meaning="Official catalog installs are already published, so their ownership menu only offers uninstall."
          />
          <ControlRow
            state="Local actions"
            control={
              <ResourceOverflowMenu
                label="Local plugin actions"
                items={pluginLocalItems}
              />
            }
            meaning="Local sources can be edited, opened, submitted to the marketplace, or removed from Pult without deleting the source directory."
          />
          <ControlRow
            state="Pult Official built-in actions"
            control={<NoControl>No ownership menu</NoControl>}
            meaning="Built-in plugins cannot be uninstalled or source-edited here."
          />
        </ControlTable>

        <ControlTable
          title="Skill ownership actions"
          description="Only mutable local skills expose ownership actions; provenance badges remain passive."
        >
          <ControlRow
            state="Fork · browse card"
            control={
              <ResourceInstallControl
                accessibleLabel="Fork example skill into a new skill"
                label="Fork"
                icon="Fork"
                presentation="icon"
                tooltip="Fork example skill"
                onAction={noop}
              />
            }
            meaning="The same action in the compact card-header presentation."
          />
          <ControlRow
            state="Local actions"
            control={
              <ResourceOverflowMenu
                label="Local skill actions"
                items={skillLocalItems}
              />
            }
            meaning="A Pult-owned skill can be edited, opened, or deleted."
          />
          <ControlRow
            state="Read-only actions"
            control={<NoControl>No ownership menu</NoControl>}
            meaning="Pult Official, Included, and Imported skills expose provenance without pretending they are mutable."
          />
        </ControlTable>
      </main>
    </PluginStoryQueryBoundary>
  );
}
