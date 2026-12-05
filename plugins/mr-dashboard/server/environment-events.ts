const BRANCH_AFFECTING_CHANGES: ReadonlySet<string> = new Set([
  "environment-created",
  "environment-deleted",
  "metadata-changed",
  "git-branches-changed",
]);

export function changesAffectBranch(changes: readonly string[]): boolean {
  return changes.some((change) => BRANCH_AFFECTING_CHANGES.has(change));
}
