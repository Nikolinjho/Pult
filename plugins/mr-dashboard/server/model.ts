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
  unresolvedDiscussions: number;
}): AttentionReason[] {
  if (input.state !== "open" && input.state !== "draft") return [];
  const reasons: AttentionReason[] = [];
  if (input.relations.includes("review")) reasons.push("review_requested");
  if (input.relations.includes("authored")) {
    if (input.pipeline?.status === "failed") reasons.push("pipeline_failed");
    if (input.hasConflicts) reasons.push("conflicts");
    if (input.unresolvedDiscussions > 0)
      reasons.push("unresolved_discussions");
  }
  return reasons;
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
  applicationIds: ReadonlySet<string>,
): MergeRequest {
  const id = `${mergeRequest.sourceId}:${mergeRequest.projectPath}`;
  return {
    ...mergeRequest,
    applicationId: applicationIds.has(id) ? id : null,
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
