import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ProjectDefaultBranchStatus,
  ProjectGitSettings,
  ProjectGitSettingsUpdate,
} from "@pult/domain";
import { sdk } from "@/lib/sdk";
import { useProjectDetailRealtimeSubscription } from "@/hooks/useRealtimeSubscription";
import {
  projectDefaultBranchStatusesQueryKey,
  projectDefaultBranchStatusQueryKey,
  projectGitQueryKeyPrefix,
  projectGitSettingsQueryKey,
} from "./query-keys";

const STATUS_REFETCH_MS = 60_000;

export function useProjectGitSettings(projectId: string) {
  useProjectDetailRealtimeSubscription(projectId, { enabled: true });
  return useQuery<ProjectGitSettings>({
    queryKey: projectGitSettingsQueryKey(projectId),
    queryFn: ({ signal }) => sdk.projects.git.settings({ projectId, signal }),
    staleTime: 10_000,
  });
}

export function useProjectDefaultBranchStatus(projectId: string) {
  return useQuery<ProjectDefaultBranchStatus>({
    queryKey: projectDefaultBranchStatusQueryKey(projectId),
    queryFn: ({ signal }) =>
      sdk.projects.git.defaultBranchStatus({ projectId, signal }),
    staleTime: 10_000,
    refetchInterval: STATUS_REFETCH_MS,
  });
}

export function useProjectDefaultBranchStatuses() {
  return useQuery<ProjectDefaultBranchStatus[]>({
    queryKey: projectDefaultBranchStatusesQueryKey(),
    queryFn: ({ signal }) => sdk.projects.git.defaultBranchStatuses({ signal }),
    staleTime: 10_000,
    refetchInterval: STATUS_REFETCH_MS,
  });
}

export function useUpdateProjectGitSettings(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { errorMessage: "Failed to update git settings." },
    mutationFn: (update: ProjectGitSettingsUpdate) =>
      sdk.projects.git.updateSettings({ projectId, update }),
    onSuccess: (settings) => {
      queryClient.setQueryData(projectGitSettingsQueryKey(projectId), settings);
      void queryClient.invalidateQueries({
        queryKey: projectGitQueryKeyPrefix(),
      });
    },
  });
}

export function usePullProjectDefaultBranch(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { errorMessage: "Failed to pull the default branch." },
    mutationFn: () => sdk.projects.git.pullDefaultBranch({ projectId }),
    onSuccess: (status) => {
      queryClient.setQueryData(
        projectDefaultBranchStatusQueryKey(projectId),
        status,
      );
      void queryClient.invalidateQueries({
        queryKey: projectDefaultBranchStatusesQueryKey(),
      });
    },
  });
}
