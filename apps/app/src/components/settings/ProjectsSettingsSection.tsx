import { useLanguage, useTranslate } from "@/lib/i18n";
import { useMemo, useState } from "react";
import { useProjectDefaultBranchStatuses } from "@/hooks/queries/project-git-queries";
import { summarizeDefaultBranchFreshness } from "./ProjectGitSettingsSection";
import { Link, useNavigate } from "react-router-dom";
import { arrayMove } from "@dnd-kit/sortable";
import type { Host } from "@pult/domain";
import type { ProjectWithThreadsResponse } from "@pult/server-contract";
import { Button } from "@pult/shared-ui/button";
import "@pult/shared-ui/icon-extended";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  ResourceOverflowMenu,
  ResourceRowDetailChevron,
  targetsResourceAction,
} from "@pult/shared-ui/resource-list";
import { ProjectPathDialog } from "@/components/dialogs/ProjectPathDialog";
import {
  ProjectDeleteDialog,
  type ProjectDeleteDialogTarget,
} from "@/components/dialogs/ProjectDeleteDialog";
import {
  ProjectRenameDialog,
  type ProjectRenameDialogTarget,
} from "@/components/dialogs/ProjectRenameDialog";
import {
  SettingsBadge,
  SettingsLoadError,
  SettingsRow,
  SettingsSection,
} from "@/components/ui/settings-section";
import {
  useDeleteProject,
  useReorderProject,
  useUpdateProject,
} from "@/hooks/mutations/project-mutations";
import { selectHosts, useHosts } from "@/hooks/queries/host-queries";
import { useSidebarNavigation } from "@/hooks/queries/sidebar-navigation-query";
import { useQuickCreateProject } from "@/hooks/useQuickCreateProject";
import { getSettingsProjectRoutePath } from "@/lib/route-paths";
import {
  SortableSettingsRowList,
  useSortableSettingsRow,
} from "./sortable-settings-rows";

const PROJECTS_SECTION_DESCRIPTION =
  "Repositories Pult can work in. Drag to change the order projects appear in the sidebar.";

export function formatGitRemote(url: string): string {
  const sshMatch = /^[^@]+@([^:]+):(.+?)(?:\.git)?$/.exec(url);
  if (sshMatch) return `${sshMatch[1]}/${sshMatch[2]}`;
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname.replace(/\.git$/, "")}`;
  } catch {
    return url;
  }
}

export interface ProjectReorderRequest {
  order: string[];
  previousProjectId: string | null;
  nextProjectId: string | null;
}

export function buildProjectReorderRequest(
  ids: readonly string[],
  activeId: string,
  overId: string,
): ProjectReorderRequest | null {
  if (activeId === overId) return null;
  const from = ids.indexOf(activeId);
  const to = ids.indexOf(overId);
  if (from === -1 || to === -1) return null;
  const order = arrayMove([...ids], from, to);
  return {
    order,
    previousProjectId: order[to - 1] ?? null,
    nextProjectId: order[to + 1] ?? null,
  };
}

export function pluralize(count: number, singular: string): string {
  return `${count} ${count === 1 ? singular : `${singular}s`}`;
}

interface ProjectSummary {
  configuredMachineCount: number;
  onlineMachineCount: number;
  totalMachineCount: number;
}

function summarizeMachines(
  project: ProjectWithThreadsResponse,
  hostById: ReadonlyMap<string, Host>,
): ProjectSummary {
  let configuredMachineCount = 0;
  let onlineMachineCount = 0;
  for (const hostId of new Set(
    project.sources.map((source) => source.hostId),
  )) {
    const host = hostById.get(hostId);
    if (!host) continue;
    configuredMachineCount += 1;
    if (host.status === "connected") onlineMachineCount += 1;
  }
  return {
    configuredMachineCount,
    onlineMachineCount,
    totalMachineCount: hostById.size,
  };
}

function machineLabel(summary: ProjectSummary): string {
  if (summary.configuredMachineCount === 0) return "Not set up on any machine";
  if (summary.totalMachineCount <= 1) return "1 machine";
  return `${summary.configuredMachineCount} of ${summary.totalMachineCount} machines`;
}

interface SortableProjectRowProps {
  project: ProjectWithThreadsResponse;
  summary: ProjectSummary;
  freshness: { text: string; warning: boolean } | null;
  dragDisabled: boolean;
  onRename: () => void;
  onDelete: () => void;
}

function SortableProjectRow({
  project,
  summary,
  freshness,
  dragDisabled,
  onRename,
  onDelete,
}: SortableProjectRowProps) {
  const t = useTranslate();
  const language = useLanguage();
  const { setNodeRef, style, isDragging, handle } = useSortableSettingsRow({
    id: project.id,
    disabled: dragDisabled,
    label: project.name,
  });
  const navigate = useNavigate();
  const detailPath = getSettingsProjectRoutePath(project.id);
  const remoteLabel =
    project.gitRemoteUrl === null
      ? null
      : formatGitRemote(project.gitRemoteUrl);
  const needsSetup = summary.configuredMachineCount === 0;
  const allOffline =
    summary.configuredMachineCount > 0 && summary.onlineMachineCount === 0;

  return (
    <SettingsRow
      ref={setNodeRef}
      style={style}
      className={cn(
        "items-start",
        isDragging && "relative z-10 rounded-md bg-card opacity-90 shadow-lift",
      )}
    >
      {handle}
      <div
        data-project-row
        className="group -mx-2 flex min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-state-hover focus-within:bg-state-hover"
        onClick={(event) => {
          if (targetsResourceAction(event)) return;
          void navigate(detailPath);
        }}
      >
        <Link
          to={detailPath}
          aria-label={t("Open {name} settings").replace(
            "{name}",
            () => project.name,
          )}
          className="min-w-0 flex-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <Icon
                name="FolderGit"
                className="size-4 shrink-0 text-muted-foreground"
              />
              <span className="min-w-0 wrap-anywhere text-sm font-medium text-foreground">
                {project.name}
              </span>
              {needsSetup ? (
                <SettingsBadge>{t("needs setup")}</SettingsBadge>
              ) : null}
              {allOffline ? (
                <SettingsBadge>{t("offline")}</SettingsBadge>
              ) : null}
            </div>
            <div className="min-w-0 space-y-0.5 text-xs text-subtle-foreground">
              {remoteLabel === null ? (
                <div className="italic">{t("No git remote")}</div>
              ) : (
                <div className="wrap-anywhere">{remoteLabel}</div>
              )}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <span
                  className={cn("min-w-0", needsSetup && "text-warning-text")}
                >
                  {language === "ru"
                    ? needsSetup
                      ? "Нет рабочих копий"
                      : `Компьютеры ${summary.configuredMachineCount} из ${summary.totalMachineCount}`
                    : machineLabel(summary)}
                </span>
                <span className="shrink-0">
                  {language === "ru"
                    ? `Треды ${project.threads.length}`
                    : pluralize(project.threads.length, "thread")}
                </span>
                {freshness !== null ? (
                  <span
                    data-default-branch-freshness
                    className={cn(
                      "min-w-0 truncate",
                      freshness.warning && "text-warning-text",
                    )}
                  >
                    {freshness.text}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        </Link>
        <div className="flex shrink-0 items-center gap-1">
          <ResourceOverflowMenu
            label={t("{name} actions").replace("{name}", () => project.name)}
            items={[
              { label: t("Rename"), icon: "Edit", onSelect: onRename },
              {
                label: t("Delete project"),
                icon: "Trash2",
                tone: "destructive",
                onSelect: onDelete,
              },
            ]}
          />
          <ResourceRowDetailChevron />
        </div>
      </div>
    </SettingsRow>
  );
}

export function ProjectsSettingsSection() {
  const t = useTranslate();
  const language = useLanguage();
  const sidebarNavigationQuery = useSidebarNavigation();
  const hostsQuery = useHosts();
  const updateProject = useUpdateProject();
  const deleteProject = useDeleteProject();
  const reorderProject = useReorderProject();
  const quickCreateProject = useQuickCreateProject();
  const [renameTarget, setRenameTarget] =
    useState<ProjectRenameDialogTarget | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<ProjectDeleteDialogTarget | null>(null);
  const [optimisticOrder, setOptimisticOrder] = useState<string[] | null>(null);

  const serverProjects = sidebarNavigationQuery.data?.projects;
  const [orderedProjects, setOrderedProjects] = useState(serverProjects);
  if (orderedProjects !== serverProjects) {
    setOrderedProjects(serverProjects);
    setOptimisticOrder(null);
  }
  const projects = useMemo(() => {
    if (!serverProjects) return undefined;
    if (!optimisticOrder) return serverProjects;
    const byId = new Map(serverProjects.map((entry) => [entry.id, entry]));
    const ordered = optimisticOrder.flatMap((id) => byId.get(id) ?? []);
    const seen = new Set(optimisticOrder);
    return [
      ...ordered,
      ...serverProjects.filter((entry) => !seen.has(entry.id)),
    ];
  }, [optimisticOrder, serverProjects]);
  const projectIds = useMemo(
    () => projects?.map((project) => project.id) ?? [],
    [projects],
  );
  const hosts = useMemo(
    () => selectHosts(hostsQuery.data, "persistent"),
    [hostsQuery.data],
  );
  const hostById = useMemo(
    () => new Map<string, Host>(hosts.map((host) => [host.id, host])),
    [hosts],
  );

  const freshnessQuery = useProjectDefaultBranchStatuses();
  const freshnessByProjectId = useMemo(
    () =>
      new Map(
        (freshnessQuery.data ?? []).map((status) => [status.projectId, status]),
      ),
    [freshnessQuery.data],
  );
  const [now] = useState(Date.now);

  const dragDisabled = reorderProject.isPending || projectIds.length < 2;

  const handleReorder = (activeId: string, overId: string): void => {
    const request = buildProjectReorderRequest(projectIds, activeId, overId);
    if (request === null) return;
    setOptimisticOrder(request.order);
    reorderProject.mutate(
      {
        id: activeId,
        previousProjectId: request.previousProjectId,
        nextProjectId: request.nextProjectId,
      },
      { onError: () => setOptimisticOrder(null) },
    );
  };

  return (
    <>
      <SettingsSection
        title="Projects"
        description={PROJECTS_SECTION_DESCRIPTION}
        action={
          <Button
            variant="outline"
            size="sm"
            disabled={
              !quickCreateProject.isAvailable || quickCreateProject.isCreating
            }
            onClick={quickCreateProject.openCreateDialog}
          >
            <Icon name="Plus" className="size-3.5" />
            {t("Add a project")}
          </Button>
        }
      >
        {sidebarNavigationQuery.isError ? (
          <SettingsLoadError
            message="Couldn't load projects."
            retryLabel="Retry loading projects"
            onRetry={() => void sidebarNavigationQuery.refetch()}
          />
        ) : projects === undefined ? (
          <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
        ) : projects.length === 0 ? (
          <p className="text-sm text-subtle-foreground">
            {t(
              "No projects yet. Add a project to start running threads in a repository.",
            )}
          </p>
        ) : (
          <SortableSettingsRowList
            ids={projectIds}
            disabled={dragDisabled}
            onReorder={handleReorder}
          >
            {projects.map((project) => (
              <SortableProjectRow
                key={project.id}
                project={project}
                summary={summarizeMachines(project, hostById)}
                freshness={summarizeDefaultBranchFreshness(
                  freshnessByProjectId.get(project.id),
                  now,
                  language,
                )}
                dragDisabled={dragDisabled}
                onRename={() => {
                  updateProject.reset();
                  setRenameTarget({
                    id: project.id,
                    currentName: project.name,
                  });
                }}
                onDelete={() => {
                  deleteProject.reset();
                  setDeleteTarget({ id: project.id, name: project.name });
                }}
              />
            ))}
          </SortableSettingsRowList>
        )}
      </SettingsSection>

      <ProjectPathDialog
        target={quickCreateProject.projectPathDialog.target}
        pending={quickCreateProject.isCreating}
        platform={quickCreateProject.platform}
        hostId={quickCreateProject.hostId}
        hostName={quickCreateProject.hostName}
        hosts={quickCreateProject.hosts}
        onOpenChange={quickCreateProject.projectPathDialog.onOpenChange}
        onSubmit={quickCreateProject.submitProjectPath}
      />

      <ProjectRenameDialog
        target={renameTarget}
        pending={updateProject.isPending}
        onOpenChange={(open) => {
          if (!open && !updateProject.isPending) setRenameTarget(null);
        }}
        onRename={(projectId, name) =>
          updateProject.mutate(
            { id: projectId, name },
            { onSuccess: () => setRenameTarget(null) },
          )
        }
      />

      <ProjectDeleteDialog
        target={deleteTarget}
        pending={deleteProject.isPending}
        onOpenChange={(open) => {
          if (!open && !deleteProject.isPending) setDeleteTarget(null);
        }}
        onDelete={(projectId) =>
          deleteProject.mutate(projectId, {
            onSuccess: () => setDeleteTarget(null),
          })
        }
      />
    </>
  );
}
