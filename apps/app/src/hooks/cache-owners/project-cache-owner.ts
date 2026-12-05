import type { QueryClient } from "@tanstack/react-query";
import type {
  ProjectResponse,
  ProjectWithThreadsResponse,
  SidebarBootstrapResponse,
} from "@pult/server-contract";
import type {
  ProjectDefaultBranchStatus,
  ProjectGitSettings,
} from "@pult/domain";
import {
  projectDefaultBranchStatusesQueryKey,
  projectDefaultBranchStatusQueryKey,
  projectGitQueryKeyPrefix,
  projectGitSettingsQueryKey,
  projectsQueryKey,
  sidebarNavigationQueryKey,
} from "../queries/query-keys";
import { invalidateProjectDeleteQueries } from "./mutation-cache-effects";
import { patchCachedQueryData } from "./cache-effect-utils";

interface ApplyProjectCreateResultArgs {
  project: ProjectResponse;
  queryClient: QueryClient;
}

interface ApplyProjectDeleteResultArgs {
  projectId: string;
  queryClient: QueryClient;
}

function removeProjectFromProjectList(
  currentProjects: readonly ProjectResponse[],
  projectId: string,
): ProjectResponse[] {
  return currentProjects.filter((project) => project.id !== projectId);
}

function removeProjectFromSidebarNavigation(
  currentNavigation: SidebarBootstrapResponse,
  projectId: string,
): SidebarBootstrapResponse {
  return {
    ...currentNavigation,
    projects: currentNavigation.projects.filter(
      (project) => project.id !== projectId,
    ),
  };
}

function projectToSidebarProject(
  project: ProjectResponse,
): ProjectWithThreadsResponse {
  return {
    ...project,
    threads: [],
    defaultExecutionOptions: null,
  };
}

function applyProjectToProjectList(
  currentProjects: readonly ProjectResponse[],
  project: ProjectResponse,
): ProjectResponse[] {
  if (
    !currentProjects.some((currentProject) => currentProject.id === project.id)
  ) {
    return [...currentProjects, project];
  }

  return currentProjects.map((currentProject) =>
    currentProject.id === project.id ? project : currentProject,
  );
}

function applyProjectToSidebarNavigation(
  currentNavigation: SidebarBootstrapResponse,
  project: ProjectResponse,
): SidebarBootstrapResponse {
  if (currentNavigation.personalProject.id === project.id) {
    return {
      ...currentNavigation,
      personalProject: {
        ...currentNavigation.personalProject,
        ...project,
      },
    };
  }

  const existingProject = currentNavigation.projects.find(
    (currentProject) => currentProject.id === project.id,
  );
  if (!existingProject) {
    return {
      ...currentNavigation,
      projects: [
        ...currentNavigation.projects,
        projectToSidebarProject(project),
      ],
    };
  }

  return {
    ...currentNavigation,
    projects: currentNavigation.projects.map((currentProject) =>
      currentProject.id === project.id
        ? {
            ...currentProject,
            ...project,
          }
        : currentProject,
    ),
  };
}

export function applyProjectCreateResult({
  project,
  queryClient,
}: ApplyProjectCreateResultArgs): void {
  queryClient.setQueryData<ProjectResponse[]>(
    projectsQueryKey(),
    (currentProjects) =>
      currentProjects
        ? applyProjectToProjectList(currentProjects, project)
        : [project],
  );
  patchCachedQueryData<SidebarBootstrapResponse>(
    queryClient,
    sidebarNavigationQueryKey(),
    (currentNavigation) =>
      currentNavigation
        ? applyProjectToSidebarNavigation(currentNavigation, project)
        : currentNavigation,
  );
}

export function applyProjectUpdateResult({
  project,
  queryClient,
}: ApplyProjectCreateResultArgs): void {
  queryClient.setQueryData<ProjectResponse[]>(projectsQueryKey(), (projects) =>
    projects?.map((current) => (current.id === project.id ? project : current)),
  );
  queryClient.setQueryData<SidebarBootstrapResponse>(
    sidebarNavigationQueryKey(),
    (navigation) =>
      navigation
        ? {
            ...navigation,
            projects: navigation.projects.map((current) =>
              current.id === project.id ? { ...current, ...project } : current,
            ),
          }
        : navigation,
  );
}

export function applyProjectDeleteResult({
  projectId,
  queryClient,
}: ApplyProjectDeleteResultArgs): void {
  queryClient.setQueryData<ProjectResponse[]>(
    projectsQueryKey(),
    (currentProjects) =>
      currentProjects
        ? removeProjectFromProjectList(currentProjects, projectId)
        : currentProjects,
  );
  patchCachedQueryData<SidebarBootstrapResponse>(
    queryClient,
    sidebarNavigationQueryKey(),
    (currentNavigation) =>
      currentNavigation
        ? removeProjectFromSidebarNavigation(currentNavigation, projectId)
        : currentNavigation,
  );
  invalidateProjectDeleteQueries({ queryClient });
}

export function applyProjectGitSettingsUpdate(args: {
  projectId: string;
  settings: ProjectGitSettings;
  queryClient: QueryClient;
}): void {
  args.queryClient.setQueryData(
    projectGitSettingsQueryKey(args.projectId),
    args.settings,
  );
  void args.queryClient.invalidateQueries({
    queryKey: projectGitQueryKeyPrefix(),
  });
}

export function applyProjectDefaultBranchPull(args: {
  projectId: string;
  status: ProjectDefaultBranchStatus;
  queryClient: QueryClient;
}): void {
  args.queryClient.setQueryData(
    projectDefaultBranchStatusQueryKey(args.projectId),
    args.status,
  );
  void args.queryClient.invalidateQueries({
    queryKey: projectDefaultBranchStatusesQueryKey(),
  });
}
