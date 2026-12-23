import type { Thread, ThreadListEntry } from "@pult/domain";
import { Icon, type IconName } from "@pult/shared-ui/icon";
import { ThreadListEntryStatusGlyph } from "@/components/thread/ThreadListEntryStatusGlyph";
import { ThreadTitle } from "@/components/thread/ThreadTitleMentions";
import { useChildThreads, useThreads } from "@/hooks/queries/thread-queries";
import { fillTemplate, useTranslate } from "@/lib/i18n";
import { getThreadRoutePath } from "@/lib/route-paths";
import { getThreadDisplayTitle } from "@/lib/thread-title";
import { InfoListRow, InfoRowTime } from "@pult/shared-ui/info-list-row";
import { useCallback } from "react";
import { Link } from "react-router-dom";
import { useProjectDisplayName } from "@/hooks/queries/sidebar-navigation-query";
import { getThreadFixedTabOwnerId } from "@/lib/app-fixed-tab-navigation";
import { useAppNavigationHost } from "@/lib/app-navigation-host";
import { createGitDiffFixedPanelTab } from "@/lib/fixed-panel-tabs-state";
import {
  selectPluginThreadDiff,
  usePluginThreadDiffSelection,
} from "@/lib/plugin-thread-diff-selection";
import { InfoList, InfoSection } from "./info-list";

type RelatedThreadsParent = Pick<Thread, "id" | "projectId" | "environmentId">;

interface RelatedThreadsSectionProps {
  label: string;
  threads: readonly ThreadListEntry[];
  idleIcon?: IconName;
  parent?: RelatedThreadsParent;
}

const SUBTITLE_CLASS = "min-w-0 truncate text-2xs text-subtle-foreground";

function RelatedThreadSubtitle({
  parent,
  relatedThread,
}: {
  parent: RelatedThreadsParent;
  relatedThread: ThreadListEntry;
}) {
  const t = useTranslate();
  const { panel } = useAppNavigationHost();
  const projectName = useProjectDisplayName(relatedThread.projectId);
  const { environmentPath } = relatedThread;
  const { view } = usePluginThreadDiffSelection(parent.id);
  const openDiff = useCallback(() => {
    if (environmentPath === null) return;
    selectPluginThreadDiff(parent.id, {
      repositoryPath: environmentPath,
      mergeRequestKey: null,
      view,
    });
    const diffTab = createGitDiffFixedPanelTab();
    panel.openTab({
      tab: {
        ownerId: getThreadFixedTabOwnerId(diffTab.pluginId),
        tabId: diffTab.tabId,
      },
      availability: "fixed",
    });
  }, [environmentPath, panel, parent.id, view]);
  const sameEnvironment =
    relatedThread.projectId === parent.projectId &&
    relatedThread.environmentId === parent.environmentId;
  if (sameEnvironment) return null;
  const where =
    relatedThread.environmentBranchName ?? relatedThread.environmentName;
  const parts = [projectName, where].filter(
    (part): part is string => part !== undefined && part !== null,
  );
  const text =
    parts.length > 0
      ? parts.join(" · ")
      : (environmentPath?.split("/").filter(Boolean).at(-1) ??
        t("Other environment"));
  if (relatedThread.environmentIsWorktree === null || environmentPath === null)
    return (
      <span title={text} className={SUBTITLE_CLASS}>
        {text}
      </span>
    );
  return (
    <button
      type="button"
      title={fillTemplate(t("Open diff: {name}"), { name: text })}
      onClick={openDiff}
      className={`${SUBTITLE_CLASS} relative z-10 cursor-pointer text-left hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
    >
      {text}
    </button>
  );
}

export function RelatedThreadsSection({
  label,
  threads,
  idleIcon,
  parent,
}: RelatedThreadsSectionProps) {
  if (threads.length === 0) return null;
  return (
    <InfoSection label={label} count={threads.length}>
      <InfoList
        items={threads}
        getKey={(relatedThread) => relatedThread.id}
        renderItem={(relatedThread) => {
          const title = getThreadDisplayTitle(relatedThread);
          return (
            <InfoListRow
              leading={
                <span className="flex items-center text-subtle-foreground [&_[data-icon-root]]:size-3">
                  <ThreadListEntryStatusGlyph
                    thread={relatedThread}
                    idle={
                      idleIcon === undefined ? null : (
                        <Icon name={idleIcon} aria-hidden="true" />
                      )
                    }
                  />
                </span>
              }
              name={<ThreadTitle title={title} />}
              title={title}
              target={{
                kind: "custom",
                render: (primary) => (
                  <>
                    <Link
                      to={getThreadRoutePath({
                        projectId: relatedThread.projectId,
                        threadId: relatedThread.id,
                      })}
                      title={primary.title}
                      className={primary.className}
                    >
                      {primary.children}
                    </Link>
                    {parent === undefined ? null : (
                      <RelatedThreadSubtitle
                        parent={parent}
                        relatedThread={relatedThread}
                      />
                    )}
                  </>
                ),
              }}
              trailing={<InfoRowTime timestamp={relatedThread.updatedAt} />}
            />
          );
        }}
      />
    </InfoSection>
  );
}

export function ChildThreadsSection({ thread }: { thread: Thread }) {
  const t = useTranslate();
  const childThreadsQuery = useChildThreads({
    enabled: true,
    parentThreadId: thread.id,
  });
  return (
    <RelatedThreadsSection
      label={t("Child threads")}
      threads={(childThreadsQuery.data ?? []).filter(
        (childThread) => childThread.originKind === null,
      )}
      idleIcon="ChildThread"
      parent={thread}
    />
  );
}

export function ForksSection({ thread }: { thread: Thread }) {
  const t = useTranslate();
  const forksQuery = useThreads({
    projectId: thread.projectId,
    sourceThreadId: thread.id,
    originKind: "fork",
    archived: false,
  });
  return (
    <RelatedThreadsSection label={t("Forks")} threads={forksQuery.data ?? []} />
  );
}
