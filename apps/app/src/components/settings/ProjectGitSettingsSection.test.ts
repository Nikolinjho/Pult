import { describe, expect, it } from "vitest";
import type {
  ProjectCheckoutRefreshStatus,
  ProjectDefaultBranchStatus,
} from "@pult/domain";
import {
  describeCheckoutStatus,
  summarizeDefaultBranchFreshness,
} from "./ProjectGitSettingsSection";

const NOW = 10 * 60 * 60 * 1000;

function checkout(
  overrides: Partial<ProjectCheckoutRefreshStatus>,
): ProjectCheckoutRefreshStatus {
  return {
    hostId: "host_alpha",
    path: "/work/storefront",
    defaultBranch: "main",
    outcome: "updated",
    newCommits: 3,
    message: null,
    trigger: "schedule",
    checkedAt: NOW - 4 * 60 * 1000,
    lastUpdatedAt: NOW - 4 * 60 * 1000,
    ...overrides,
  };
}

function status(
  checkouts: ProjectCheckoutRefreshStatus[],
  enabled = true,
): ProjectDefaultBranchStatus {
  return {
    projectId: "proj_alpha",
    enabled,
    interval: "15m",
    nextRunAt: NOW + 11 * 60 * 1000,
    checkouts,
  };
}

describe("статус основной ветки", () => {
  it("показывает время последнего pull и число новых коммитов", () => {
    expect(describeCheckoutStatus(checkout({}), NOW)).toBe(
      "Last pull 4m ago · 3 new commits",
    );
  });

  it("предупреждает о разошедшейся ветке в списке проектов", () => {
    expect(
      summarizeDefaultBranchFreshness(
        status([
          checkout({}),
          checkout({
            hostId: "host_beta",
            outcome: "skipped_diverged",
            newCommits: 0,
          }),
        ]),
        NOW,
      ),
    ).toEqual({ text: "local main diverged — not pulled", warning: true });
  });

  it("тихо показывает последний pull и ничего, когда обновление выключено", () => {
    expect(summarizeDefaultBranchFreshness(status([checkout({})]), NOW)).toEqual(
      { text: "main pulled 4m ago", warning: false },
    );
    expect(
      summarizeDefaultBranchFreshness(status([checkout({})], false), NOW),
    ).toBeNull();
  });
});
