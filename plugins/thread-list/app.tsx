import {
  definePluginApp,
  type PluginThreadListProps,
} from "@pult/plugin-sdk/app";
import { CompactViewportOverrideProvider } from "@/components/ui/hooks/use-compact-viewport";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThreadListLanguage } from "./app/language.js";
import { PreferencesSync } from "./app/preferences/PreferencesSync.js";
import { ProjectList } from "./app/list/ProjectList.js";
import { useSidebarThreadReveal } from "./app/list/useSidebarThreadReveal.js";
import { moveThreadAction } from "./app/rows/moveThreadAction.js";
import { ThreadRowLayoutSettings } from "./app/settings/ThreadRowLayoutSettings.js";
import { ThreadSelectionProvider } from "./app/selection/threadSelection.js";

function ThreadList({
  activeThreadId,
  isCompactViewport,
  onNavigate,
}: PluginThreadListProps) {
  useSidebarThreadReveal();
  return (
    <CompactViewportOverrideProvider isCompactViewport={isCompactViewport}>
      <ThreadListLanguage>
        <TooltipProvider>
          <PreferencesSync />
          <ThreadSelectionProvider activeThreadId={activeThreadId}>
            <ProjectList
              activeThreadId={activeThreadId}
              onProjectSelect={onNavigate}
            />
          </ThreadSelectionProvider>
        </TooltipProvider>
      </ThreadListLanguage>
    </CompactViewportOverrideProvider>
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_threadList({
    id: "thread-list",
    title: "Thread list",
    description:
      "Pinned threads, custom sections, projects, machines, and nested threads.",
    component: ThreadList,
  });
  app.slots.experimental_threadAction(moveThreadAction);
  app.slots.settingsSection({
    id: "thread-rows",
    experimental_page: "appearance",
    title: "Thread rows",
    description:
      "Choose what each sidebar thread row shows: provider icon, branch, updated time, diff size, and pull request.",
    component: () => (
      <ThreadListLanguage>
        <ThreadRowLayoutSettings />
      </ThreadListLanguage>
    ),
  });
});
