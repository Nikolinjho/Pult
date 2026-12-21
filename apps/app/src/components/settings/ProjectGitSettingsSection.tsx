import { useEffect, useState } from "react";
import {
  describeDefaultBranchRefreshOutcome,
  guardBranchPatternSchema,
  isDefaultBranchRefreshWarning,
  type DefaultBranchCommitPolicy,
  type DefaultBranchRefreshInterval,
  type ProjectCheckoutRefreshStatus,
  type ProjectDefaultBranchStatus,
} from "@pult/domain";
import { Button } from "@pult/shared-ui/button";
import { Input } from "@pult/shared-ui/input";
import { Switch } from "@pult/shared-ui/switch";
import { cn } from "@pult/shared-ui/lib/utils";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import {
  SettingsDetailRow,
  SettingsRowList,
  SettingsSection,
  SettingsWithControl,
} from "@/components/ui/settings-section";
import {
  useProjectDefaultBranchStatus,
  useProjectGitSettings,
  usePullProjectDefaultBranch,
  useUpdateProjectGitSettings,
} from "@/hooks/queries/project-git-queries";
import { formatRelativeTime } from "@/lib/relative-time";
import { ChoiceDropdownSetting } from "./ChoiceDropdownSetting";
import { settingDescriptions } from "./setting-descriptions";
import { useSettingsTranslate } from "./settings-i18n";

const COMMIT_POLICY_OPTIONS = [
  {
    key: "ask",
    title: "Ask",
    description: "Show a card in the thread before the command runs.",
  },
  {
    key: "branch",
    title: "Always create a branch",
    description: "Create a branch from the pattern below and commit there.",
  },
  {
    key: "allow",
    title: "Allow",
    description: "Let agents commit and push to the default branch.",
  },
] as const satisfies readonly {
  key: DefaultBranchCommitPolicy;
  title: string;
  description: string;
}[];

const REFRESH_INTERVAL_OPTIONS = [
  { key: "15m", title: "Every 15 minutes", description: "And before new worktrees." },
  { key: "1h", title: "Every hour", description: "And before new worktrees." },
  {
    key: "before_worktree",
    title: "Only before new worktrees",
    description: "No background pulls.",
  },
] as const satisfies readonly {
  key: DefaultBranchRefreshInterval;
  title: string;
  description: string;
}[];

function formatFuture(timestamp: number, now: number): string {
  const minutes = Math.max(0, Math.round((timestamp - now) / 60_000));
  if (minutes === 0) return "next run soon";
  if (minutes < 60) return `next in ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const hours = Math.round(minutes / 60);
  return `next in ${hours} ${hours === 1 ? "hour" : "hours"}`;
}

export function describeCheckoutStatus(
  checkout: ProjectCheckoutRefreshStatus,
  now: number,
): string {
  if (isDefaultBranchRefreshWarning(checkout.outcome)) {
    return describeDefaultBranchRefreshOutcome(checkout);
  }
  const parts = [
    checkout.lastUpdatedAt === null
      ? `Checked ${formatRelativeTime({ timestamp: checkout.checkedAt, now })}`
      : `Last pull ${formatRelativeTime({ timestamp: checkout.lastUpdatedAt, now })}`,
  ];
  if (checkout.outcome === "updated") {
    parts.push(
      `${checkout.newCommits} new ${checkout.newCommits === 1 ? "commit" : "commits"}`,
    );
  } else {
    parts.push(describeDefaultBranchRefreshOutcome(checkout));
  }
  return parts.join(" · ");
}

export function summarizeDefaultBranchFreshness(
  status: ProjectDefaultBranchStatus | undefined,
  now: number,
): { text: string; warning: boolean } | null {
  if (status === undefined || !status.enabled) return null;
  const warning = status.checkouts.find((checkout) =>
    isDefaultBranchRefreshWarning(checkout.outcome),
  );
  if (warning !== undefined) {
    return { text: describeDefaultBranchRefreshOutcome(warning), warning: true };
  }
  const latest = status.checkouts
    .filter((checkout) => checkout.lastUpdatedAt !== null)
    .sort((a, b) => (b.lastUpdatedAt ?? 0) - (a.lastUpdatedAt ?? 0))[0];
  if (latest === undefined || latest.lastUpdatedAt === null) return null;
  return {
    text: `${latest.defaultBranch ?? "default branch"} pulled ${formatRelativeTime({ timestamp: latest.lastUpdatedAt, now })}`,
    warning: false,
  };
}

function StatusLine({
  status,
  now,
}: {
  status: ProjectDefaultBranchStatus;
  now: number;
}) {
  if (status.checkouts.length === 0) {
    return (
      <span className="text-xs text-subtle-foreground/75">
        {status.enabled ? "Not pulled yet" : "Off"}
      </span>
    );
  }
  return (
    <div className="min-w-0 space-y-0.5">
      {status.checkouts.map((checkout) => {
        const warning = isDefaultBranchRefreshWarning(checkout.outcome);
        return (
          <p
            key={checkout.hostId}
            className={cn(
              "min-w-0 text-xs",
              warning ? "text-warning-text" : "text-subtle-foreground/75",
            )}
          >
            {describeCheckoutStatus(checkout, now)}
            {status.checkouts.length > 1 ? (
              <span className="font-mono"> · {checkout.path}</span>
            ) : null}
            {warning && checkout.message !== null ? ` — ${checkout.message}` : null}
          </p>
        );
      })}
      {status.nextRunAt !== null ? (
        <p className="text-xs text-subtle-foreground/75">
          {formatFuture(status.nextRunAt, now)}
        </p>
      ) : null}
    </div>
  );
}

function BranchPatternInput({
  value,
  disabled,
  onSave,
}: {
  value: string;
  disabled: boolean;
  onSave: (pattern: string) => void;
}) {
  const t = useSettingsTranslate();
  const [draft, setDraft] = useState(value);
  const parsed = guardBranchPatternSchema.safeParse(draft);
  const commit = () => {
    if (!parsed.success || parsed.data === value) return;
    onSave(parsed.data);
  };
  return (
    <div className="w-full space-y-1 @min-[36rem]/settings:w-56">
      <Input
        aria-label={t("Branch name pattern")}
        aria-invalid={!parsed.success}
        className="h-8 font-mono text-xs"
        value={draft}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (isNonImeKey(event, "Enter")) commit();
          if (isNonImeKey(event, "Escape")) setDraft(value);
        }}
      />
      {!parsed.success ? (
        <p className="text-xs text-destructive">
          {parsed.error.issues[0]?.message ?? "Invalid pattern"}
        </p>
      ) : null}
    </div>
  );
}

export function ProjectGitSettingsSection({ projectId }: { projectId: string }) {
  const t = useSettingsTranslate();
  const settingsQuery = useProjectGitSettings(projectId);
  const statusQuery = useProjectDefaultBranchStatus(projectId);
  const update = useUpdateProjectGitSettings(projectId);
  const pull = usePullProjectDefaultBranch(projectId);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const settings = settingsQuery.data;
  const status = statusQuery.data;
  const branchName =
    status?.checkouts.find((checkout) => checkout.defaultBranch !== null)
      ?.defaultBranch ?? null;
  const disabled = settings === undefined || update.isPending;
  const policy =
    COMMIT_POLICY_OPTIONS.find(
      (option) => option.key === settings?.defaultBranchCommits,
    ) ?? COMMIT_POLICY_OPTIONS[0];
  const interval =
    REFRESH_INTERVAL_OPTIONS.find(
      (option) => option.key === settings?.defaultBranchRefreshInterval,
    ) ?? REFRESH_INTERVAL_OPTIONS[0];

  return (
    <SettingsSection
      title="Default branch"
      description="Keep agents off the default branch and keep it in sync with origin."
    >
      {settingsQuery.isError ? (
        <p className="text-sm text-destructive" role="alert">
          Couldn't load git settings.
        </p>
      ) : (
        <div className="space-y-5">
          <ChoiceDropdownSetting
            label="Commits to the default branch"
            description={settingDescriptions["Commits to the default branch"]}
            triggerAriaLabel="Commits to the default branch"
            options={COMMIT_POLICY_OPTIONS}
            selected={policy}
            disabled={disabled}
            onSelect={(key) => update.mutate({ defaultBranchCommits: key })}
          />
          <SettingsWithControl
            label="Branch name pattern"
            description={settingDescriptions["Branch name pattern"]}
          >
            <BranchPatternInput
              key={settings?.branchNamePattern ?? ""}
              value={settings?.branchNamePattern ?? ""}
              disabled={disabled}
              onSave={(pattern) => update.mutate({ branchNamePattern: pattern })}
            />
          </SettingsWithControl>
          <SettingsWithControl
            label="Keep the default branch fresh"
            description={settingDescriptions["Keep the default branch fresh"]}
          >
            <Switch
              aria-label={t("Keep the default branch fresh")}
              checked={settings?.keepDefaultBranchFresh ?? false}
              disabled={disabled}
              onCheckedChange={(checked) =>
                update.mutate({ keepDefaultBranchFresh: checked })
              }
            />
          </SettingsWithControl>
          <ChoiceDropdownSetting
            label="Default branch refresh"
            description={settingDescriptions["Default branch refresh"]}
            triggerAriaLabel="Default branch refresh"
            options={REFRESH_INTERVAL_OPTIONS}
            selected={interval}
            disabled={disabled || settings?.keepDefaultBranchFresh === false}
            onSelect={(key) =>
              update.mutate({ defaultBranchRefreshInterval: key })
            }
          />
          <SettingsRowList>
            <SettingsDetailRow label="Default branch">
              <span className="font-mono text-xs">
                {branchName ?? "Detected from origin/HEAD"}
              </span>
            </SettingsDetailRow>
            <SettingsDetailRow label="Status">
              <div className="flex min-w-0 items-center gap-3">
                {status === undefined ? (
                  <span className="text-xs text-subtle-foreground/75">
                    Loading…
                  </span>
                ) : (
                  <StatusLine status={status} now={now} />
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pull.isPending}
                  onClick={() => pull.mutate()}
                >
                  {pull.isPending ? "Pulling…" : "Pull now"}
                </Button>
              </div>
            </SettingsDetailRow>
          </SettingsRowList>
        </div>
      )}
    </SettingsSection>
  );
}
