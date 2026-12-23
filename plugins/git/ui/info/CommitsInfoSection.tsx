import { useThreadGitWorkspace } from "../thread-workspace.js";
import {
  experimental_copyToClipboard,
  experimental_InfoList as InfoList,
  experimental_InfoSection as InfoSection,
  type ExperimentalThreadInfoProps,
} from "@pult/plugin-sdk/app";
import { InfoListRow, InfoRowTime } from "@pult/shared-ui/info-list-row";
import { InfoListRail, InfoSubheading } from "./info-parts.js";
import { toast } from "sonner";
import { selectWorkspaceAheadCommits } from "../workspace-change-summary.js";
import {
  ChangedFilesList,
  ChangedFilesTally,
  selectChangedFilesSection,
  useChangedFileActions,
  type ChangedFileActions,
} from "../changed-files.js";
import { useGitStatus } from "../queries.js";
import type { WorkspaceStatus } from "../../contract.js";

function copyCommitSha(sha: string): void {
  const ru = document.documentElement.lang === "ru";
  void experimental_copyToClipboard({ text: sha }).then((written) => {
    if (written)
      toast.success(ru ? "SHA коммита скопирован" : "Commit SHA copied");
    else
      toast.error(
        ru ? "Не удалось скопировать SHA коммита" : "Failed to copy commit SHA",
      );
  });
}

export function CommitsSectionView({
  workspace,
  actions,
}: {
  workspace: WorkspaceStatus | undefined;
  actions: ChangedFileActions;
}) {
  const ru = document.documentElement.lang === "ru";
  const commits = selectWorkspaceAheadCommits(workspace);
  const committedFiles = selectChangedFilesSection(workspace, "committed");
  if (commits.length === 0 && committedFiles === undefined) return null;
  return (
    <InfoSection label={ru ? "Коммиты" : "Commits"} count={commits.length}>
      <InfoListRail count={commits.length}>
        <InfoList
          items={commits}
          getKey={(commit) => commit.sha}
          renderItem={(commit) => (
            <InfoListRow
              leading={
                <span className="size-[7px] rounded-full border border-subtle-foreground bg-background group-hover:border-subtle-foreground" />
              }
              name={commit.subject}
              title={commit.subject}
              target={{
                kind: "button",
                onSelect: () => actions.onCommitClick(commit.sha),
              }}
              actions={[
                {
                  icon: "ExternalLink",
                  label: ru ? "Открыть diff" : "Open diff",
                  onSelect: () => actions.onCommitClick(commit.sha),
                },
                {
                  icon: "Copy",
                  label: ru ? "Скопировать SHA коммита" : "Copy commit SHA",
                  onSelect: () => copyCommitSha(commit.sha),
                },
              ]}
              trailing={
                <InfoRowTime
                  timestamp={commit.authoredAt}
                  detail={`${commit.shortSha} · ${commit.authorName}`}
                />
              }
            />
          )}
        />
      </InfoListRail>
      {committedFiles ? (
        <>
          <InfoSubheading
            label={ru ? "Изменённые файлы" : "Files changed"}
            count={committedFiles.stats.fileCount}
            trailing={<ChangedFilesTally section={committedFiles} />}
          />
          <ChangedFilesList section={committedFiles} actions={actions} />
        </>
      ) : null}
    </InfoSection>
  );
}

function CommitsSectionContent({ environmentId }: { environmentId: string }) {
  const { workspace } = useGitStatus(environmentId);
  const actions = useChangedFileActions(environmentId);
  return <CommitsSectionView workspace={workspace} actions={actions} />;
}

export function CommitsInfoSection({
  threadId,
  environment,
}: ExperimentalThreadInfoProps) {
  const { workspaceId } = useThreadGitWorkspace(threadId, environment);
  return workspaceId === null ? null : (
    <CommitsSectionContent environmentId={workspaceId} />
  );
}
