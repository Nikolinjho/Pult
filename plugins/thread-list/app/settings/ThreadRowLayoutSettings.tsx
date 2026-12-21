import { useTranslate } from "../language.js";
import { useId, type ReactNode } from "react";
import { useAtom } from "jotai";
import {
  experimental_ProviderIcon as ProviderIcon,
  experimental_useProviders,
  type PluginProvidersState,
} from "@pult/plugin-sdk/app";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { COARSE_POINTER_ROW_HEIGHT_CLASS } from "@/components/ui/coarse-pointer-sizing";
import {
  SIDEBAR_ROW_BASE_CLASS,
  SIDEBAR_ROW_TEXT_CLASS,
  getSidebarThreadRowPaddingLeft,
} from "@/components/ui/sidebar-row-classes";
import { cn } from "@/lib/utils";
import {
  rowMetadataPlacementSchema,
  type RowMetadataPlacement,
} from "../../shared/preferences.js";
import { PreferencesSync } from "../preferences/PreferencesSync.js";
import {
  sidebarRowMetadataPlacementAtom,
  sidebarShowProviderIconsAtom,
  sidebarShowRowBranchAtom,
  sidebarShowRowDiffStatsAtom,
  sidebarShowRowMetadataAtom,
  sidebarShowRowUpdatedAtAtom,
} from "../preferences/atoms.js";
import {
  ThreadRowBranch,
  ThreadRowUpdatedAt,
} from "../rows/ThreadRowDetails.js";

const PREVIEW_NOW = Date.UTC(2026, 0, 15, 12, 0, 0);
const MINUTE_MS = 60_000;

interface PreviewThread {
  title: string;
  branch: string;
  updatedAgoMs: number;
  diff: { insertions: number; deletions: number } | null;
  pullRequest: { number: number; className: string } | null;
}

const PREVIEW_THREADS: readonly PreviewThread[] = [
  {
    title: "Fix flaky login test",
    branch: "fix/login-timeout",
    updatedAgoMs: 4 * MINUTE_MS,
    diff: { insertions: 42, deletions: 7 },
    pullRequest: { number: 128, className: "text-success-foreground" },
  },
  {
    title: "Add dark mode toggle",
    branch: "feat/dark-mode",
    updatedAgoMs: 3 * 60 * MINUTE_MS,
    diff: { insertions: 318, deletions: 64 },
    pullRequest: { number: 131, className: "text-subtle-foreground" },
  },
  {
    title: "Explain the billing service",
    branch: "main",
    updatedAgoMs: 2 * 24 * 60 * MINUTE_MS,
    diff: null,
    pullRequest: null,
  },
];

export interface ThreadRowPreviewLayout {
  providerIcon: boolean;
  branch: boolean;
  updatedAt: boolean;
  diffStats: boolean;
  pullRequest: boolean;
  placement: RowMetadataPlacement;
}

function PreviewDetails({
  thread,
  layout,
  className,
}: {
  thread: PreviewThread;
  layout: ThreadRowPreviewLayout;
  className?: string;
}) {
  const items: ReactNode[] = [];
  if (layout.branch) {
    items.push(<ThreadRowBranch key="branch" branchName={thread.branch} />);
  }
  if (layout.pullRequest && thread.pullRequest) {
    items.push(
      <span
        key="pull-request"
        data-has-items=""
        className={cn(
          "shrink-0 text-xs leading-3.5 tabular-nums",
          thread.pullRequest.className,
        )}
      >
        #{thread.pullRequest.number}
      </span>,
    );
  }
  if (layout.diffStats && thread.diff) {
    items.push(
      <span
        key="diff"
        data-has-items=""
        className="shrink-0 text-xs leading-3.5 tabular-nums"
      >
        <span className="text-diff-added">+{thread.diff.insertions}</span>{" "}
        <span className="text-diff-removed">-{thread.diff.deletions}</span>
      </span>,
    );
  }
  if (layout.updatedAt) {
    items.push(
      <ThreadRowUpdatedAt
        key="updated"
        timestamp={PREVIEW_NOW - thread.updatedAgoMs}
        now={PREVIEW_NOW}
      />,
    );
  }
  if (items.length === 0) return null;
  return (
    <span
      data-thread-row-details={layout.placement}
      className={cn("flex min-w-0 items-center gap-2", className)}
    >
      {items}
    </span>
  );
}

function PreviewRow({
  thread,
  layout,
  provider,
}: {
  thread: PreviewThread;
  layout: ThreadRowPreviewLayout;
  provider: PluginProvidersState["providers"][number] | undefined;
}) {
  const t = useTranslate();
  const showProvider = layout.providerIcon && provider !== undefined;
  const below = layout.placement === "below";
  const title = (
    <span className="flex min-w-0 flex-1 items-center">
      {showProvider ? (
        <span className="mr-2 flex size-4 shrink-0 items-center justify-center text-muted-foreground">
          <ProviderIcon
            providerKind="agent"
            provider={provider}
            className="size-3.5"
          />
        </span>
      ) : null}
      <span
        className="pult-thread-title min-w-0 truncate"
        title={t(thread.title)}
      >
        {t(thread.title)}
      </span>
    </span>
  );
  return (
    <div
      role="listitem"
      aria-label={t(thread.title)}
      data-thread-row-preview=""
      className={cn(
        SIDEBAR_ROW_BASE_CLASS,
        SIDEBAR_ROW_TEXT_CLASS,
        COARSE_POINTER_ROW_HEIGHT_CLASS,
        below &&
          "has-[[data-thread-row-details]_[data-has-items]]:h-auto has-[[data-thread-row-details]_[data-has-items]]:min-h-[var(--pult-sidebar-row-height)] has-[[data-thread-row-details]_[data-has-items]]:py-1.25 has-[[data-thread-row-details]_[data-has-items]]:[&_.pult-thread-title]:leading-4",
        "pr-2",
      )}
      style={{ paddingLeft: getSidebarThreadRowPaddingLeft(0) }}
    >
      {below ? (
        <span className="flex min-w-0 flex-1 flex-col justify-center">
          {title}
          <PreviewDetails
            thread={thread}
            layout={layout}
            className={cn("mt-px", showProvider && "pl-6")}
          />
        </span>
      ) : (
        <>
          {title}
          <PreviewDetails
            thread={thread}
            layout={layout}
            className="max-w-1/2 shrink-0 justify-end"
          />
        </>
      )}
    </div>
  );
}

export function ThreadRowLayoutPreview({
  layout,
  provider,
}: {
  layout: ThreadRowPreviewLayout;
  provider: PluginProvidersState["providers"][number] | undefined;
}) {
  const t = useTranslate();
  return (
    <div
      role="list"
      aria-label={t("Thread row preview")}
      className="flex min-w-0 flex-col gap-px self-start rounded-lg bg-sidebar p-1.5"
    >
      {PREVIEW_THREADS.map((thread) => (
        <PreviewRow
          key={thread.title}
          thread={thread}
          layout={layout}
          provider={provider}
        />
      ))}
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onCheckedChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const t = useTranslate();
  const id = useId();
  return (
    <div
      data-settings-anchor={label}
      className="flex items-start justify-between gap-5"
    >
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="text-sm text-foreground">
          {t(label)}
        </label>
        <p className="mt-0.5 text-xs leading-normal text-subtle-foreground">
          {t(description)}
        </p>
      </div>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label={t(label)}
      />
    </div>
  );
}

const PLACEMENT_OPTIONS: readonly {
  value: RowMetadataPlacement;
  label: string;
}[] = [
  { value: "below", label: "Below the title" },
  { value: "inline", label: "Inline, at the right" },
];

export function ThreadRowLayoutSettings() {
  const [providerIcon, setProviderIcon] = useAtom(sidebarShowProviderIconsAtom);
  const [branch, setBranch] = useAtom(sidebarShowRowBranchAtom);
  const [updatedAt, setUpdatedAt] = useAtom(sidebarShowRowUpdatedAtAtom);
  const [diffStats, setDiffStats] = useAtom(sidebarShowRowDiffStatsAtom);
  const [pullRequest, setPullRequest] = useAtom(sidebarShowRowMetadataAtom);
  const [placement, setPlacement] = useAtom(sidebarRowMetadataPlacementAtom);
  const { providers } = experimental_useProviders();
  const t = useTranslate();
  const placementId = useId();
  const layout: ThreadRowPreviewLayout = {
    providerIcon,
    branch,
    updatedAt,
    diffStats,
    pullRequest,
    placement,
  };
  return (
    <div className="@container/thread-row-layout">
      <PreferencesSync />
      <div className="grid grid-cols-1 gap-5 @min-[36rem]/thread-row-layout:grid-cols-[minmax(0,1fr)_minmax(0,17rem)]">
        <div className="min-w-0 space-y-4">
          <ToggleRow
            label="Provider icon"
            description="The agent's icon before the title."
            checked={providerIcon}
            onCheckedChange={setProviderIcon}
          />
          <ToggleRow
            label="Branch"
            description="The thread's git branch."
            checked={branch}
            onCheckedChange={setBranch}
          />
          <ToggleRow
            label="Updated time"
            description="How long ago the thread changed."
            checked={updatedAt}
            onCheckedChange={setUpdatedAt}
          />
          <ToggleRow
            label="Diff size"
            description="Lines added and removed in the workspace, from the Git plugin."
            checked={diffStats}
            onCheckedChange={setDiffStats}
          />
          <ToggleRow
            label="Pull request"
            description="Pull request number and checks, plus other plugins' row details."
            checked={pullRequest}
            onCheckedChange={setPullRequest}
          />
          <div data-settings-anchor="Metadata position" className="space-y-2">
            <p id={placementId} className="text-sm text-foreground">
              {t("Metadata position")}
            </p>
            <RadioGroup
              aria-labelledby={placementId}
              value={placement}
              onValueChange={(value) => {
                const parsed = rowMetadataPlacementSchema.safeParse(value);
                if (parsed.success) setPlacement(parsed.data);
              }}
              className="flex flex-wrap gap-x-4 gap-y-2"
            >
              {PLACEMENT_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  className="flex items-center gap-2 text-sm text-foreground"
                >
                  <RadioGroupItem value={option.value} />
                  {t(option.label)}
                </label>
              ))}
            </RadioGroup>
          </div>
        </div>
        <ThreadRowLayoutPreview layout={layout} provider={providers[0]} />
      </div>
    </div>
  );
}
