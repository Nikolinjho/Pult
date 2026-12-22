import { useEffect, useId, useState } from "react";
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
  SettingsLoadError,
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
import {
  english,
  fillTemplate,
  pluralLabel,
  translateRussian,
  useLanguage,
} from "@/lib/i18n";
import type { InterfaceLanguage } from "@pult/domain";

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
  {
    key: "15m",
    title: "Every 15 minutes",
    description: "And before new worktrees.",
  },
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

function formatFuture(
  timestamp: number,
  now: number,
  language: InterfaceLanguage,
): string {
  const minutes = Math.max(0, Math.round((timestamp - now) / 60_000));
  if (minutes === 0) {
    return (language === "ru" ? translateRussian : english)("next run soon");
  }
  if (minutes < 60) {
    return pluralLabel(language, minutes, {
      en: ["next in {count} minute", "next in {count} minutes"],
      ru: [
        "следующий запуск через {count} минуту",
        "следующий запуск через {count} минуты",
        "следующий запуск через {count} минут",
      ],
    });
  }
  return pluralLabel(language, Math.round(minutes / 60), {
    en: ["next in {count} hour", "next in {count} hours"],
    ru: [
      "следующий запуск через {count} час",
      "следующий запуск через {count} часа",
      "следующий запуск через {count} часов",
    ],
  });
}

function newCommitsLabel(count: number, language: InterfaceLanguage): string {
  return pluralLabel(language, count, {
    en: ["{count} new commit", "{count} new commits"],
    ru: [
      "{count} новый коммит",
      "{count} новых коммита",
      "{count} новых коммитов",
    ],
  });
}

function describeOutcome(
  checkout: ProjectCheckoutRefreshStatus,
  language: InterfaceLanguage,
): string {
  if (language !== "ru") {
    return describeDefaultBranchRefreshOutcome(checkout);
  }
  const branch = checkout.defaultBranch ?? translateRussian("default branch");
  switch (checkout.outcome) {
    case "updated":
      return `${branch}: получено ${newCommitsLabel(checkout.newCommits, language)}`;
    case "up_to_date":
      return `${branch}: изменений нет`;
    case "skipped_dirty":
      return `${branch}: есть незакоммиченные изменения, обновление пропущено`;
    case "skipped_ahead":
      return `${branch}: есть неотправленные коммиты, обновление пропущено`;
    case "skipped_diverged":
      return `${branch}: локальная ветка разошлась с удалённой, обновление пропущено`;
    case "no_remote_branch":
      return "Основной ветки нет на сервере";
    case "no_local_branch":
      return `Локальной ветки ${branch} нет`;
    case "failed":
      return `Не удалось обновить ${branch}`;
  }
}

export function describeCheckoutStatus(
  checkout: ProjectCheckoutRefreshStatus,
  now: number,
  language: InterfaceLanguage = "en",
): string {
  if (isDefaultBranchRefreshWarning(checkout.outcome)) {
    return describeOutcome(checkout, language);
  }
  const t = language === "ru" ? translateRussian : english;
  const at = checkout.lastUpdatedAt ?? checkout.checkedAt;
  const parts = [
    fillTemplate(
      t(
        checkout.lastUpdatedAt === null ? "Checked {time}" : "Last pull {time}",
      ),
      { time: formatRelativeTime({ timestamp: at, now, language }) },
    ),
  ];
  if (checkout.outcome === "updated") {
    parts.push(newCommitsLabel(checkout.newCommits, language));
  } else {
    parts.push(describeOutcome(checkout, language));
  }
  return parts.join(" · ");
}

export function summarizeDefaultBranchFreshness(
  status: ProjectDefaultBranchStatus | undefined,
  now: number,
  language: InterfaceLanguage = "en",
): { text: string; warning: boolean } | null {
  if (status === undefined || !status.enabled) return null;
  const warning = status.checkouts.find((checkout) =>
    isDefaultBranchRefreshWarning(checkout.outcome),
  );
  if (warning !== undefined) {
    return {
      text: describeOutcome(warning, language),
      warning: true,
    };
  }
  const latest = status.checkouts
    .filter((checkout) => checkout.lastUpdatedAt !== null)
    .sort((a, b) => (b.lastUpdatedAt ?? 0) - (a.lastUpdatedAt ?? 0))[0];
  if (latest === undefined || latest.lastUpdatedAt === null) return null;
  return {
    text: fillTemplate(
      (language === "ru" ? translateRussian : english)(
        "{branch} pulled {time}",
      ),
      {
        branch:
          latest.defaultBranch ??
          (language === "ru" ? translateRussian : english)("default branch"),
        time: formatRelativeTime({
          timestamp: latest.lastUpdatedAt,
          now,
          language,
        }),
      },
    ),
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
  const t = useSettingsTranslate();
  const language = useLanguage();
  if (status.checkouts.length === 0) {
    return (
      <span className="text-xs text-subtle-foreground">
        {t(status.enabled ? "Not pulled yet" : "Off")}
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
              "min-w-0 wrap-anywhere text-xs",
              warning ? "text-warning-text" : "text-subtle-foreground",
            )}
          >
            {describeCheckoutStatus(checkout, now, language)}
            {status.checkouts.length > 1 ? (
              <span className="font-mono"> · {checkout.path}</span>
            ) : null}
            {warning && checkout.message !== null
              ? ` — ${checkout.message}`
              : null}
          </p>
        );
      })}
      {status.nextRunAt !== null ? (
        <p className="text-xs text-subtle-foreground">
          {formatFuture(status.nextRunAt, now, language)}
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
  const errorId = useId();
  const parsed = guardBranchPatternSchema.safeParse(draft);
  const invalid = !disabled && !parsed.success;
  const issue = invalid ? parsed.error.issues[0] : undefined;
  const commit = () => {
    if (!parsed.success || parsed.data === value) return;
    onSave(parsed.data);
  };
  return (
    <div className="w-full space-y-1 @min-[36rem]/settings:w-56">
      <Input
        aria-label={t("Branch name pattern")}
        aria-invalid={invalid}
        aria-describedby={invalid ? errorId : undefined}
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
      {invalid ? (
        <p id={errorId} role="alert" className="text-xs text-destructive-text">
          {issue?.code === "too_big"
            ? t("Use at most {count} characters.").replace(
                "{count}",
                String(issue.maximum),
              )
            : issue?.code === "too_small"
              ? t("Enter a pattern with <slug>.")
              : t(issue?.message ?? "Invalid pattern")}
        </p>
      ) : null}
    </div>
  );
}

export function ProjectGitSettingsSection({
  projectId,
}: {
  projectId: string;
}) {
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
        <SettingsLoadError
          message="Couldn't load git settings."
          retryLabel="Retry loading Git settings"
          onRetry={() => void settingsQuery.refetch()}
        />
      ) : null}
      {!settingsQuery.isError || settings !== undefined ? (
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
              onSave={(pattern) =>
                update.mutate({ branchNamePattern: pattern })
              }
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
              <span className="min-w-0 wrap-anywhere font-mono text-xs">
                {branchName ?? t("Detected from origin/HEAD")}
              </span>
            </SettingsDetailRow>
            <SettingsDetailRow label="Status">
              <div className="flex min-w-0 flex-wrap items-center gap-3">
                {statusQuery.isError ? (
                  <SettingsLoadError
                    message="Couldn't load the branch status."
                    retryLabel="Retry loading branch status"
                    onRetry={() => void statusQuery.refetch()}
                  />
                ) : status === undefined ? (
                  <span
                    role="status"
                    className="text-xs text-subtle-foreground"
                  >
                    {t("Loading…")}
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
                  {t(pull.isPending ? "Pulling…" : "Pull now")}
                </Button>
              </div>
            </SettingsDetailRow>
          </SettingsRowList>
        </div>
      ) : null}
    </SettingsSection>
  );
}
