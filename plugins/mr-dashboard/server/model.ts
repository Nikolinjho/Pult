import type {
  AttentionReason,
  MergeRequest,
  MergeRequestRelation,
  MergeRequestRelationFilter,
} from "../contract.js";
import type { CachedMergeRequest } from "./cache.js";

export function mergeRequestKey(
  sourceId: string,
  projectPath: string,
  iid: number,
): string {
  return `${sourceId}:${projectPath}!${iid}`;
}

export function parseMergeRequestKey(
  key: string,
): { sourceId: string; projectPath: string; iid: number } | null {
  const colon = key.indexOf(":");
  const bang = key.lastIndexOf("!");
  if (colon <= 0 || bang <= colon + 1) return null;
  const iid = Number(key.slice(bang + 1));
  if (!Number.isInteger(iid) || iid <= 0) return null;
  return {
    sourceId: key.slice(0, colon),
    projectPath: key.slice(colon + 1, bang),
    iid,
  };
}

export const RELATION_ORDER: readonly MergeRequestRelation[] = [
  "authored",
  "review",
  "assigned",
];

export function sortRelations(
  relations: Iterable<MergeRequestRelation>,
): MergeRequestRelation[] {
  const set = new Set(relations);
  return RELATION_ORDER.filter((relation) => set.has(relation));
}

export function attentionReasons(input: {
  state: MergeRequest["state"];
  relations: readonly MergeRequestRelation[];
  pipeline: MergeRequest["pipeline"];
  hasConflicts: boolean;
  unresolvedFromOthers: number;
}): AttentionReason[] {
  if (input.state !== "open" && input.state !== "draft") return [];
  const reasons: AttentionReason[] = [];
  if (input.relations.includes("review")) reasons.push("review_requested");
  if (input.relations.includes("authored")) {
    if (input.pipeline?.status === "failed") reasons.push("pipeline_failed");
    if (input.hasConflicts) reasons.push("conflicts");
    if (input.unresolvedFromOthers > 0) reasons.push("unresolved_discussions");
  }
  return reasons;
}

export function isReadyToMerge(
  mergeRequest: Pick<
    MergeRequest,
    | "state"
    | "relations"
    | "pipeline"
    | "hasConflicts"
    | "approvals"
    | "unresolvedDiscussions"
  >,
): boolean {
  const { approvals, pipeline, relations } = mergeRequest;
  return (
    mergeRequest.state === "open" &&
    (relations.includes("authored") || relations.includes("assigned")) &&
    (pipeline === null || pipeline.status === "success") &&
    !mergeRequest.hasConflicts &&
    mergeRequest.unresolvedDiscussions === 0 &&
    approvals.given >= Math.max(1, approvals.required)
  );
}

export function matchesRelation(
  mergeRequest: { relations: readonly MergeRequestRelation[] },
  filter: MergeRequestRelationFilter,
): boolean {
  switch (filter) {
    case "all":
      return true;
    case "mine":
      return mergeRequest.relations.includes("authored");
    case "review":
      return mergeRequest.relations.includes("review");
    case "assigned":
      return mergeRequest.relations.includes("assigned");
  }
}

export function withApplication(
  mergeRequest: CachedMergeRequest,
): MergeRequest {
  return {
    ...mergeRequest,
    applicationId: `${mergeRequest.sourceId}:${mergeRequest.projectPath}`,
  };
}

const STATE_RANK: Record<MergeRequest["state"], number> = {
  open: 0,
  draft: 0,
  merged: 1,
  closed: 2,
};

export function preferredForBranch<
  T extends { state: MergeRequest["state"]; updatedAt: string },
>(candidates: readonly T[]): T | null {
  return (
    [...candidates].sort(
      (left, right) =>
        STATE_RANK[left.state] - STATE_RANK[right.state] ||
        Date.parse(right.updatedAt) - Date.parse(left.updatedAt),
    )[0] ?? null
  );
}

export function unresolvedFromOthers(
  discussions: readonly { author: { username: string } }[],
  viewerUsername: string,
): number {
  return discussions.filter(
    (discussion) => discussion.author.username !== viewerUsername,
  ).length;
}

export function priorUnresolvedFromOthers(
  prior: Pick<MergeRequest, "attention"> | undefined,
): number {
  return prior?.attention.includes("unresolved_discussions") === true ? 1 : 0;
}
