import { MachineLifecycleNoticeContent } from "@/components/machines/MachineLifecycleNotice";
import { useMemo, useState, type ComponentProps } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { Host, PermissionMode } from "@pult/domain";
import type { SystemMachineProvider } from "@pult/server-contract";
import type { HostPlatform } from "@pult/host-daemon-contract";
import { HOST_DAEMON_PROTOCOL_VERSION } from "@pult/host-daemon-contract/protocol";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import { ResourceOverflowMenu } from "@pult/shared-ui/resource-list";
import {
  machineActions,
  machineActionsLabel,
} from "@/components/machines/machine-actions";
import { MachineLifecycleActions } from "@/components/machines/MachineLifecycleActions";
import {
  MachineRemoveDialog,
  SERVER_MACHINE_REMOVE_DISABLED_REASON,
  machineRemovalConsequences,
} from "@/components/machines/MachineRemoveDialog";
import { MachineStatusDot } from "@/components/machines/MachineStatusDot";
import { MachineReconnectDialog } from "@/components/machines/MachineReconnectDialog";
import {
  machineStatusLabel,
  machineStatusTone,
} from "@/components/machines/machine-status";
import { MachineLabel } from "@/components/machines/MachineLabel";
import { PageShell } from "@/components/ui/page-shell.js";
import {
  SettingsBadge,
  SettingsDetailRow,
  SettingsRow,
  SettingsRowList,
  SettingsSection,
} from "@/components/ui/settings-section";
import { appToast } from "@/components/ui/app-toast";
import { MachineRenameDialog } from "@/components/settings/MachineRenameDialog";
import {
  useRenameHost,
  useResumeHost,
  useRetryHostCleanup,
  useRetryHostUpdate,
  useSuspendHost,
  useUpdateHostPermissionCeiling,
} from "@/hooks/mutations/host-mutations";
import { useHosts } from "@/hooks/queries/host-queries";
import { useSystemMachineProviders } from "@/hooks/queries/machine-provider-queries";
import { useSidebarNavigation } from "@/hooks/queries/sidebar-navigation-query";
import {
  useHostProviderCliStatus,
  useSystemConfig,
  useSystemProviders,
} from "@/hooks/queries/system-queries";
import { useHostDaemon } from "@/hooks/useHostDaemon";
import { hostCanRetryUpdate, hostNeedsUpdate } from "@/lib/host-update-status";
import {
  getMutationErrorMessage,
  showMutationErrorToast,
} from "@/lib/mutation-errors";
import { PERMISSION_MODE_OPTIONS } from "@/lib/permission-mode-options";
import { formatRelativeTime } from "@/lib/relative-time";
import {
  fillTemplate,
  useLanguage,
  useTranslate,
  type Translate,
} from "@/lib/i18n";
import type { InterfaceLanguage } from "@pult/domain";
import { ProviderIconMark } from "@/components/settings/ProviderIconMark";
import { getProviderIconInfo } from "@/lib/provider-icon";
import {
  getSettingsProjectRoutePath,
  getSettingsRoutePath,
} from "@/lib/route-paths";

const PERMISSION_LIMIT_DESCRIPTION =
  "Highest permission mode any thread on the selected machine may run with. Threads that ask for more resolve down to it, and a provider that supports nothing this low can't run here.";

const PLATFORM_LABELS: Record<HostPlatform, string | null> = {
  darwin: "macOS",
  linux: "Linux",
  wsl: "WSL",
  win32: "Windows",
  unknown: null,
};

interface MachineProject {
  id: string;
  name: string;
}

function headerMeta({
  host,
  platformLabel,
  now,
  language,
  t,
}: {
  host: Host;
  platformLabel: string | null;
  now: number;
  language: InterfaceLanguage;
  t: Translate;
}): string {
  const parts: string[] = [machineStatusLabel({ host, now, language })];
  if (platformLabel !== null) parts.push(platformLabel);
  parts.push(
    fillTemplate(t("paired {time}"), {
      time: formatRelativeTime({ timestamp: host.createdAt, now, language }),
    }),
  );
  return parts.join(" · ");
}

interface PermissionLimitCardProps {
  disabled: boolean;
  onSelect: (permissionMode: PermissionMode) => void;
  value: PermissionMode;
}

function PermissionLimitCards({
  disabled,
  onSelect,
  value,
}: PermissionLimitCardProps) {
  const t = useTranslate();
  return (
    <div role="radiogroup" aria-label={t("Permission limit")}>
      <SettingsRowList>
        {PERMISSION_MODE_OPTIONS.map((option) => {
          const selected = option.value === value;
          return (
            <SettingsRow key={option.value} className="items-start">
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={disabled}
                onClick={() => {
                  if (!selected) onSelect(option.value);
                }}
                className={cn(
                  "flex w-full items-start gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  disabled && "opacity-70",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                    selected ? "border-foreground" : "border-input",
                  )}
                >
                  {selected ? (
                    <span className="size-2 rounded-full bg-foreground" />
                  ) : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-foreground">
                    {t(option.label)}
                  </span>
                  {option.description ? (
                    <span className="mt-0.5 block text-xs leading-snug text-subtle-foreground">
                      {t(option.description)}
                    </span>
                  ) : null}
                </span>
              </button>
            </SettingsRow>
          );
        })}
      </SettingsRowList>
    </div>
  );
}

export function MachineSettingsHeader({
  host,
  machineProvider,
  platformLabel,
  now,
  isPrimary,
  isThisMachine,
  showServerBadge,
  lifecycleNotice,
  lifecycleActionPending,
  onSuspend,
  onResume,
  onRetryCleanup,
  onRename,
  onReconnect,
}: {
  host: Host;
  machineProvider: SystemMachineProvider | null;
  platformLabel: string | null;
  now: number;
  isPrimary: boolean;
  isThisMachine: boolean;
  showServerBadge: boolean;
  lifecycleNotice: ComponentProps<
    typeof MachineLifecycleNoticeContent
  >["notice"];
  lifecycleActionPending: boolean;
  onSuspend: () => void;
  onResume: () => void;
  onRetryCleanup: () => void;
  onRename: () => void;
  onReconnect: () => void;
}) {
  const t = useTranslate();
  const language = useLanguage();
  return (
    <div className="space-y-3">
      <Link
        to={getSettingsRoutePath("machines")}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <Icon name="ChevronLeft" className="size-3.5" />
        {t("Machines")}
      </Link>
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="min-w-0 text-sm font-semibold text-foreground">
              <MachineLabel host={host} machineProvider={machineProvider} />
            </h1>
            {isThisMachine ? (
              <SettingsBadge>{t("This machine")}</SettingsBadge>
            ) : null}
            {showServerBadge ? (
              <SettingsBadge>{t("Server")}</SettingsBadge>
            ) : null}
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <MachineStatusDot tone={machineStatusTone(host)} />
            <p className="min-w-0 text-xs text-subtle-foreground">
              {headerMeta({ host, platformLabel, now, language, t })}
            </p>
          </div>
          <MachineLifecycleNoticeContent notice={lifecycleNotice} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <MachineLifecycleActions
            host={host}
            machineProvider={machineProvider}
            pending={lifecycleActionPending}
            onSuspend={onSuspend}
            onResume={onResume}
            onRetryCleanup={onRetryCleanup}
          />
          <ResourceOverflowMenu
            label={machineActionsLabel(host.name, language)}
            items={machineActions({
              host,
              machineProvider,
              isPrimary,
              lifecycleActionPending,
              onRename,
              onReconnect,
              t,
            })}
          />
        </div>
      </div>
    </div>
  );
}

export function MachineSettingsView() {
  const t = useTranslate();
  const { hostId } = useParams<{ hostId: string }>();
  const navigate = useNavigate();
  const [openedAt] = useState(Date.now);
  const hostsQuery = useHosts();
  const { providers: machineProviders } = useSystemMachineProviders();
  const systemConfig = useSystemConfig();
  const { localDaemonHostId, platform: localDaemonPlatform } = useHostDaemon();
  const sidebarNavigationQuery = useSidebarNavigation();
  const providerCliStatusQuery = useHostProviderCliStatus({
    hostId: hostId ?? null,
  });
  const providerCliStatus = providerCliStatusQuery.data;
  const renameHost = useRenameHost();
  const retryHostUpdate = useRetryHostUpdate();
  const suspendHost = useSuspendHost();
  const resumeHost = useResumeHost();
  const retryHostCleanup = useRetryHostCleanup();
  const updatePermissionCeiling = useUpdateHostPermissionCeiling();
  const [renameOpen, setRenameOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [reconnectOpen, setReconnectOpen] = useState(false);

  const hosts = hostsQuery.data;
  const host = hosts?.find((candidate) => candidate.id === hostId) ?? null;
  const lifecycleMessage = host?.lifecycle.message ?? null;
  const lifecycleNotice =
    host === null
      ? null
      : { phase: host.lifecycle.phase, message: lifecycleMessage };
  const primaryHostId = systemConfig.data?.primaryHostId ?? null;
  const isPrimary = host !== null && host.id === primaryHostId;
  const showThisMachineBadge =
    (hosts?.filter((candidate) => candidate.type === "persistent").length ??
      0) > 1;
  const isThisMachine =
    showThisMachineBadge && host !== null && host.id === localDaemonHostId;
  const machineProvider =
    host?.machineProviderId === null || host?.machineProviderId === undefined
      ? null
      : (machineProviders?.find(
          (provider) => provider.id === host.machineProviderId,
        ) ?? null);

  const projects: MachineProject[] = useMemo(() => {
    const navigation = sidebarNavigationQuery.data?.projects ?? [];
    return navigation
      .filter((project) =>
        project.sources.some((source) => source.hostId === hostId),
      )
      .map((project) => ({ id: project.id, name: project.name }));
  }, [hostId, sidebarNavigationQuery.data]);

  const providerRoster = useSystemProviders().data;
  const installedProviders = useMemo(() => {
    const status = providerCliStatus;
    if (!status) return [];
    return Object.entries(status).flatMap(([providerId, entry]) => {
      if (!entry.installed) return [];
      const provider = providerRoster?.find(
        (candidate) => candidate.id === providerId,
      );
      return [
        {
          ...entry,
          providerId,
          provider,
          ProviderIcon: getProviderIconInfo(
            "agent",
            providerId,
            provider ?? null,
          )?.icon,
        },
      ];
    });
  }, [providerCliStatus, providerRoster]);

  const now = Math.max(openedAt, hostsQuery.dataUpdatedAt);
  const platformLabel =
    host !== null &&
    host.id === localDaemonHostId &&
    localDaemonPlatform !== null
      ? PLATFORM_LABELS[localDaemonPlatform]
      : isPrimary && systemConfig.data?.primaryHostPlatform
        ? PLATFORM_LABELS[systemConfig.data.primaryHostPlatform]
        : null;

  if (hosts === undefined) {
    return (
      <PageShell contentClassName="pt-4 md:pt-5">
        <div className="mx-auto w-full max-w-3xl">
          <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
        </div>
      </PageShell>
    );
  }

  if (host === null) {
    return (
      <PageShell contentClassName="pt-4 md:pt-5">
        <div className="mx-auto w-full max-w-3xl space-y-3">
          <Link
            to={getSettingsRoutePath("machines")}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <Icon name="ChevronLeft" className="size-3.5" />
            {t("Machines")}
          </Link>
          <p className="text-sm text-muted-foreground">
            {t("Machine is no longer paired.")}
          </p>
        </div>
      </PageShell>
    );
  }

  const updateStatus = hostNeedsUpdate(host)
    ? fillTemplate(
        t("Needs update · daemon protocol {daemon} · server protocol {server}"),
        {
          daemon: host.lastRejectedProtocolVersion ?? "",
          server: HOST_DAEMON_PROTOCOL_VERSION,
        },
      )
    : null;

  return (
    <PageShell contentClassName="pt-4 md:pt-5">
      <div className="mx-auto w-full max-w-3xl space-y-6 pb-10">
        <MachineSettingsHeader
          host={host}
          machineProvider={machineProvider}
          platformLabel={platformLabel}
          now={now}
          isPrimary={isPrimary}
          isThisMachine={isThisMachine}
          showServerBadge={isPrimary}
          lifecycleNotice={lifecycleNotice}
          lifecycleActionPending={
            suspendHost.isPending ||
            resumeHost.isPending ||
            retryHostCleanup.isPending
          }
          onSuspend={() => suspendHost.mutate(host.id)}
          onResume={() => resumeHost.mutate(host.id)}
          onRetryCleanup={() => retryHostCleanup.mutate(host.id)}
          onRename={() => {
            renameHost.reset();
            setRenameOpen(true);
          }}
          onReconnect={() => setReconnectOpen(true)}
        />

        <SettingsSection
          title="Permission limit"
          description={PERMISSION_LIMIT_DESCRIPTION}
        >
          <PermissionLimitCards
            value={host.maxPermissionMode}
            disabled={updatePermissionCeiling.isPending}
            onSelect={(maxPermissionMode) =>
              updatePermissionCeiling.mutate(
                { hostId: host.id, maxPermissionMode },
                {
                  onError: (error) => {
                    showMutationErrorToast({
                      error,
                      fallbackMessage: fillTemplate(
                        t("Couldn't change the permission limit for {name}."),
                        { name: host.name },
                      ),
                    });
                  },
                },
              )
            }
          />
        </SettingsSection>

        <SettingsSection title="Provider CLIs">
          <SettingsRowList>
            <SettingsDetailRow label="Installed">
              {host.status !== "connected" ? (
                <span>{t("Unavailable while offline")}</span>
              ) : providerCliStatusQuery.isPending ? (
                <span>{t("Checking…")}</span>
              ) : providerCliStatusQuery.isError ? (
                <span>{t("Status unavailable")}</span>
              ) : (
                <>
                  {installedProviders.length > 0 ? (
                    <span className="flex min-w-0 flex-wrap items-center justify-start gap-x-3 gap-y-1 @min-[36rem]/settings:justify-end">
                      {installedProviders.map((entry) => (
                        <span
                          key={entry.providerId}
                          className="inline-flex min-w-0 items-center gap-1.5"
                        >
                          {entry.ProviderIcon ? (
                            <span
                              data-provider-icon={entry.providerId}
                              aria-hidden
                              className="flex size-3.5 shrink-0 items-center justify-center"
                            >
                              {entry.provider === undefined ? (
                                <entry.ProviderIcon className="size-3.5" />
                              ) : (
                                <ProviderIconMark
                                  provider={entry.provider}
                                  icon={entry.ProviderIcon}
                                  className="size-3.5"
                                />
                              )}
                            </span>
                          ) : null}
                          <span>{entry.displayName}</span>
                          {entry.currentVersion ? (
                            <span>{entry.currentVersion}</span>
                          ) : null}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span>{t("None installed")}</span>
                  )}
                </>
              )}
            </SettingsDetailRow>
          </SettingsRowList>
        </SettingsSection>

        <SettingsSection title="Machine information">
          <SettingsRowList>
            <SettingsDetailRow label="Projects">
              {projects.length === 0 ? (
                <span>{t("None")}</span>
              ) : (
                <span className="min-w-0 truncate">
                  {projects.map((project, index) => (
                    <span key={project.id}>
                      {index > 0 ? " · " : ""}
                      <Link
                        to={getSettingsProjectRoutePath(project.id)}
                        className="hover:text-foreground"
                      >
                        {project.name}
                      </Link>
                    </span>
                  ))}
                </span>
              )}
            </SettingsDetailRow>
            <SettingsDetailRow label="Updates">
              <span>{updateStatus ?? t("Up to date")}</span>
              {hostCanRetryUpdate(host) ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  disabled={retryHostUpdate.isPending}
                  onClick={() =>
                    retryHostUpdate.mutate(host.id, {
                      onSuccess: () => {
                        appToast.success(
                          fillTemplate(t("Update retry requested for {name}"), {
                            name: host.name,
                          }),
                        );
                      },
                    })
                  }
                >
                  {t(retryHostUpdate.isPending ? "Retrying…" : "Retry update")}
                </Button>
              ) : null}
            </SettingsDetailRow>
          </SettingsRowList>
        </SettingsSection>

        <SettingsSection
          title="Danger zone"
          description={
            isPrimary
              ? SERVER_MACHINE_REMOVE_DISABLED_REASON
              : `${fillTemplate(t("Revokes {name}'s access to this server."), { name: host.name })} ${t(machineRemovalConsequences(host))}`
          }
        >
          <SettingsRowList>
            <SettingsRow>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={isPrimary}
                onClick={() => setRemoveOpen(true)}
              >
                {t("Remove machine")}
              </Button>
            </SettingsRow>
          </SettingsRowList>
        </SettingsSection>
      </div>

      <MachineRenameDialog
        target={renameOpen ? host : null}
        pending={renameHost.isPending}
        errorMessage={
          renameHost.isError
            ? getMutationErrorMessage({
                error: renameHost.error,
                fallbackMessage: t("Couldn't rename the machine."),
              })
            : null
        }
        onOpenChange={(open) => {
          if (!open && !renameHost.isPending) setRenameOpen(false);
        }}
        onRename={(target, name) =>
          renameHost.mutate(
            { hostId: target.id, name },
            { onSuccess: () => setRenameOpen(false) },
          )
        }
      />

      <MachineRemoveDialog
        target={removeOpen ? host : null}
        onOpenChange={setRemoveOpen}
        onRemoved={() => void navigate(getSettingsRoutePath("machines"))}
      />

      <MachineReconnectDialog
        target={reconnectOpen ? host : null}
        onOpenChange={setReconnectOpen}
      />
    </PageShell>
  );
}
