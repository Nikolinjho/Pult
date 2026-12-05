import {
  gitlabMarkdownForAgents,
  projectLinksFromMergeRequestUrl,
  type GitlabProjectLinks,
} from "../gitlab-markdown.js";
import type {
  PluginMentionItem,
  PluginMentionProviderRegistration,
} from "@pult/plugin-sdk";
import type {
  ActivityEntry,
  Application,
  MergeRequest,
  MergeRequestActivity,
  MergeRequestDetail,
} from "../contract.js";
import { formatApprovals, reportedFailedJobs } from "../merge-request-view.js";
import { parseMergeRequestKey } from "./model.js";

export const MENTION_RESULTS_MAX = 8;
export const MENTION_DISCUSSIONS_MAX = 10;
export const MENTION_DISCUSSION_BODY_MAX_CHARS = 500;
export const MENTION_ACTIVITY_MAX = 15;
export const MENTION_ACTIVITY_BODY_MAX_CHARS = 300;
export const MENTION_ACTIVITY_COMMITS_MAX = 5;

export interface MentionSource {
  mergeRequests: () => Promise<{
    mergeRequests: MergeRequest[];
    applications: Application[];
  }>;
  detail: (key: string) => Promise<MergeRequestDetail>;
  activity: (key: string) => Promise<MergeRequestActivity>;
  cached: (key: string) => Promise<MergeRequest | null>;
  hiddenStages: () => Promise<string[]>;
}

const STATE_ORDER: Record<MergeRequest["state"], number> = {
  open: 0,
  draft: 0,
  merged: 1,
  closed: 2,
};

function matches(
  mergeRequest: MergeRequest,
  appName: string,
  query: string,
): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = [
    mergeRequest.title,
    mergeRequest.projectPath,
    appName,
    mergeRequest.sourceBranch,
    mergeRequest.author.username,
  ]
    .join(" ")
    .toLowerCase();
  return terms.every((term) =>
    /^!?\d+$/.test(term)
      ? String(mergeRequest.iid).startsWith(term.replace("!", ""))
      : haystack.includes(term),
  );
}

export function searchMentions(
  input: { mergeRequests: MergeRequest[]; applications: Application[] },
  query: string,
  projectId: string | null,
): PluginMentionItem[] {
  const apps = new Map(input.applications.map((app) => [app.id, app]));
  const appName = (mergeRequest: MergeRequest) =>
    apps.get(mergeRequest.applicationId)?.name ?? mergeRequest.projectPath;
  const inProject = (mergeRequest: MergeRequest) =>
    projectId !== null &&
    apps.get(mergeRequest.applicationId)?.projectId === projectId;
  return input.mergeRequests
    .filter((mergeRequest) =>
      matches(mergeRequest, appName(mergeRequest), query.trim()),
    )
    .sort(
      (left, right) =>
        Number(inProject(right)) - Number(inProject(left)) ||
        STATE_ORDER[left.state] - STATE_ORDER[right.state] ||
        Date.parse(right.updatedAt) - Date.parse(left.updatedAt),
    )
    .slice(0, MENTION_RESULTS_MAX)
    .map((mergeRequest) => ({
      id: mergeRequest.key,
      title: `!${mergeRequest.iid} ${mergeRequest.title}`,
      subtitle: appName(mergeRequest),
    }));
}

function clip(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1)}…`;
}

function pipelineLine(mergeRequest: MergeRequest): string {
  const pipeline = mergeRequest.pipeline;
  return pipeline === null
    ? "Pipeline: none"
    : `Pipeline: ${pipeline.status} (#${pipeline.id}) ${pipeline.webUrl}`;
}

function stamp(iso: string): string {
  return iso.slice(0, 16).replace("T", " ");
}

export function describeActivityEntry(
  entry: ActivityEntry,
  links: GitlabProjectLinks | null,
): string {
  if (entry.type === "event") {
    const commits = entry.commits
      .slice(0, MENTION_ACTIVITY_COMMITS_MAX)
      .map((commit) => `${commit.sha} ${commit.title}`);
    const more = entry.commits.length - commits.length;
    return `- ${stamp(entry.createdAt)} @${entry.author.username} ${entry.text}${commits.length > 0 ? `: ${commits.join("; ")}${more > 0 ? `; …${more} more` : ""}` : ""}`;
  }
  const where =
    entry.position === null
      ? ""
      : ` on ${entry.position.path}:${entry.position.line}`;
  const flags = [
    ...(entry.resolvable ? [entry.resolved ? "resolved" : "unresolved"] : []),
    ...(entry.repliesCount > 0
      ? [`${entry.repliesCount} repl${entry.repliesCount === 1 ? "y" : "ies"}`]
      : []),
  ];
  return `- ${stamp(entry.createdAt)} @${entry.note.author.username}${where}${flags.length > 0 ? ` [${flags.join(", ")}]` : ""}: ${clip(gitlabMarkdownForAgents(entry.note.body, links), MENTION_ACTIVITY_BODY_MAX_CHARS).replaceAll("\n", " ")} (${entry.note.noteWebUrl})`;
}

export function renderMentionContext(
  mergeRequest: MergeRequest,
  detail: Omit<MergeRequestDetail, "mergeRequest"> | null,
  hiddenStages: readonly string[],
  activity: MergeRequestActivity | null,
): string {
  const ref = `${mergeRequest.projectPath}!${mergeRequest.iid}`;
  const links = projectLinksFromMergeRequestUrl(
    mergeRequest.webUrl,
    mergeRequest.projectPath,
  );
  const description = gitlabMarkdownForAgents(mergeRequest.description, links);
  const lines = [
    `# Merge request ${ref}: ${mergeRequest.title}`,
    "",
    `State: ${mergeRequest.state} · Author: @${mergeRequest.author.username} · ${mergeRequest.sourceBranch} → ${mergeRequest.targetBranch}`,
    `URL: ${mergeRequest.webUrl}`,
    pipelineLine(mergeRequest),
  ];
  if (detail !== null) {
    const failed = reportedFailedJobs(detail.jobs, hiddenStages);
    if (failed.jobs.length > 0)
      lines.push(
        `${failed.onlyHiddenStages ? "Failed jobs (only in hidden stages)" : "Failed jobs"}: ${failed.jobs.map((job) => `${job.name} (${job.webUrl})`).join(", ")}`,
      );
    const approvers = detail.approvals.approvedBy.map(
      (user) => `@${user.username}`,
    );
    lines.push(
      `Approvals: ${formatApprovals(detail.approvals)}${approvers.length > 0 ? ` by ${approvers.join(", ")}` : ""}`,
    );
  } else {
    lines.push(`Approvals: ${formatApprovals(mergeRequest.approvals)}`);
  }
  if (mergeRequest.hasConflicts) lines.push("Conflicts: yes");
  lines.push("", description.length > 0 ? description : "(no description)");
  if (detail !== null) {
    lines.push("", `## Unresolved discussions (${detail.discussions.length})`);
    if (detail.discussions.length === 0) lines.push("None.");
    for (const discussion of detail.discussions.slice(
      0,
      MENTION_DISCUSSIONS_MAX,
    )) {
      const where =
        discussion.position === null
          ? ""
          : ` on ${discussion.position.path}:${discussion.position.line}`;
      lines.push(
        `- @${discussion.author.username}${where}: ${clip(gitlabMarkdownForAgents(discussion.body, links), MENTION_DISCUSSION_BODY_MAX_CHARS).replaceAll("\n", " ")} (${discussion.noteWebUrl})`,
      );
    }
    const hidden = detail.discussions.length - MENTION_DISCUSSIONS_MAX;
    if (hidden > 0) lines.push(`- …and ${hidden} more`);
  } else {
    lines.push(
      "",
      `Unresolved discussions: ${mergeRequest.unresolvedDiscussions} (cached; the source was not reachable)`,
    );
  }
  if (activity !== null && activity.entries.length > 0) {
    const recent = [...activity.entries]
      .reverse()
      .slice(0, MENTION_ACTIVITY_MAX);
    lines.push(
      "",
      `## Recent activity (most recent first, ${recent.length} of ${activity.entries.length}${activity.complete ? "" : "+"})`,
      ...recent.map((entry) => describeActivityEntry(entry, links)),
    );
  }
  lines.push(
    "",
    `For jobs, logs, discussions and history run: pult mr show ${ref}, pult mr jobs ${ref}, pult mr log ${ref} <job>, pult mr activity ${ref}`,
  );
  return lines.join("\n");
}

export function createMergeRequestMentionProvider(
  source: MentionSource,
): PluginMentionProviderRegistration {
  return {
    id: "merge-request",
    label: "Merge requests",
    triggers: ["!"],
    async search({ query, projectId }) {
      return searchMentions(await source.mergeRequests(), query, projectId);
    },
    async resolve(itemId) {
      if (parseMergeRequestKey(itemId) === null)
        throw new Error(`Unknown merge request "${itemId}"`);
      try {
        const [detail, activity] = await Promise.all([
          source.detail(itemId),
          source.activity(itemId).catch(() => null),
        ]);
        return {
          context: renderMentionContext(
            detail.mergeRequest,
            detail,
            await source.hiddenStages(),
            activity,
          ),
        };
      } catch (error) {
        const cached = await source.cached(itemId);
        if (cached === null)
          throw error instanceof Error ? error : new Error(String(error));
        return { context: renderMentionContext(cached, null, [], null) };
      }
    },
  };
}
