import { useMemo, useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { PERSONAL_PROJECT_ID } from "@pult/domain";
import type { SidebarBootstrapResponse } from "@pult/server-contract";
import { sidebarNavigationQueryKey } from "@/hooks/queries/query-keys";
import {
  UNAVAILABLE_APP_PANEL_CONTROLLER,
  type AppPanelController,
} from "@/lib/app-fixed-tab-navigation";
import { AppNavigationHostProvider } from "@/lib/app-navigation-host";
import { createAppQueryClient } from "@/lib/query-client";
import {
  makeProject,
  makeThreadListEntry,
} from "../../../../.ladle/story-fixtures";
import { PanelStage } from "../ThreadMetadataContent.fixtures";
import { RelatedThreadsSection } from "./RelatedThreadsSection";

export default {
  title: "right-panel/Info/Child threads",
};

const ORBIT_ID = "proj_orbit";
const ATLAS_ID = "proj_atlas";
const NOTES_ID = "proj_notes";

const PARENT = {
  id: "thr_orbit_plan",
  projectId: PERSONAL_PROJECT_ID,
  environmentId: "env_personal",
};

function navigation(): SidebarBootstrapResponse {
  const project = (id: string, name: string) => ({
    ...makeProject({ id, name }),
    defaultExecutionOptions: null,
    threads: [],
  });
  return {
    sections: [],
    projects: [
      project(ORBIT_ID, "Orbit"),
      project(ATLAS_ID, "Atlas"),
      project(NOTES_ID, "notes"),
    ],
    personalProject: {
      ...makeProject({
        id: PERSONAL_PROJECT_ID,
        kind: "personal",
        name: "Personal",
        sources: [],
      }),
      defaultExecutionOptions: null,
      threads: [],
    },
  };
}

const CHILDREN = [
  makeThreadListEntry({
    id: "thr_atlas_search",
    title: "Add search to Atlas",
    titleFallback: "Add search to Atlas",
    projectId: ATLAS_ID,
    parentThreadId: PARENT.id,
    environmentId: "env_atlas_search",
    environmentBranchName: "feature/search",
    environmentPath: "/work/worktrees/atlas-search",
    environmentIsWorktree: true,
    updatedAt: Date.now() - 4 * 60_000,
  }),
  makeThreadListEntry({
    id: "thr_notes_sync",
    title: "Resolve sync conflicts",
    titleFallback: "Resolve sync conflicts",
    projectId: NOTES_ID,
    parentThreadId: PARENT.id,
    environmentId: "env_notes_sync",
    environmentBranchName: "fix/sync-conflicts",
    environmentPath: "/work/worktrees/notes-sync",
    environmentIsWorktree: true,
    updatedAt: Date.now() - 40 * 60_000,
  }),
  makeThreadListEntry({
    id: "thr_orbit_research",
    title: "Research Orbit release notes",
    titleFallback: "Research Orbit release notes",
    projectId: ORBIT_ID,
    parentThreadId: PARENT.id,
    environmentId: "env_orbit_scratch",
    environmentName: "Scratch",
    environmentPath: "/work/scratch",
    environmentIsWorktree: null,
    updatedAt: Date.now() - 3 * 60 * 60_000,
  }),
  makeThreadListEntry({
    id: "thr_orbit_followup",
    title: "Follow up in the same environment",
    titleFallback: "Follow up in the same environment",
    projectId: PERSONAL_PROJECT_ID,
    parentThreadId: PARENT.id,
    environmentId: PARENT.environmentId,
    updatedAt: Date.now() - 26 * 60 * 60_000,
  }),
];

function ChildThreadsStage() {
  const [opened, setOpened] = useState<string | null>(null);
  const queryClient = useMemo(() => {
    const client = createAppQueryClient({
      showMutationErrorToasts: false,
      defaultOptions: {
        queries: { gcTime: Infinity, retry: false, staleTime: Infinity },
      },
    });
    client.setQueryData(sidebarNavigationQueryKey(), navigation());
    return client;
  }, []);
  const panel = useMemo<AppPanelController>(
    () => ({
      ...UNAVAILABLE_APP_PANEL_CONTROLLER,
      openTab: (intent) => {
        setOpened(intent.tab.tabId);
        return true;
      },
    }),
    [],
  );
  return (
    <QueryClientProvider client={queryClient}>
      <AppNavigationHostProvider capabilities={{ panel }}>
        <div className="p-6">
          <PanelStage>
            <RelatedThreadsSection
              label="Child threads"
              threads={CHILDREN}
              idleIcon="ChildThread"
              parent={PARENT}
            />
          </PanelStage>
          <div className="pt-3 text-xs text-muted-foreground">
            Opened tab: {opened ?? "none"}
          </div>
        </div>
      </AppNavigationHostProvider>
    </QueryClientProvider>
  );
}

export function WithLocations() {
  return <ChildThreadsStage />;
}
