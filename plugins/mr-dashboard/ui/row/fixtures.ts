import type { MergeRequest } from "../../contract";

export function mergeRequestFixture(
  overrides: Partial<MergeRequest> = {},
): MergeRequest {
  return {
    key: "src_a:shop/storefront!482",
    sourceId: "src_a",
    applicationId: "src_a:shop/storefront",
    projectPath: "shop/storefront",
    iid: 482,
    webUrl: "https://gitlab.example.com/shop/storefront/-/merge_requests/482",
    title: "Payment: retry failed charges",
    description: "",
    author: { username: "dev-a", name: "Dev A" },
    state: "open",
    sourceBranch: "feat/payment-retry",
    targetBranch: "main",
    createdAt: "2026-11-20T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    relations: ["authored"],
    pipeline: {
      id: 900,
      status: "success",
      webUrl: "https://gitlab.example.com/shop/storefront/-/pipelines/900",
    },
    hasConflicts: false,
    approvals: { given: 2, required: 2 },
    unresolvedDiscussions: 0,
    attention: [],
    ...overrides,
  };
}
