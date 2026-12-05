import { describe, expect, it } from "vitest";
import type { MergeRequestJob } from "./contract";
import {
  formatApprovals,
  isOlderThan,
  parseStageList,
  partitionJobs,
  reportedFailedJobs,
  sortMergeRequests,
} from "./merge-request-view";

function job(
  id: number,
  stage: string,
  status: MergeRequestJob["status"],
  allowFailure = false,
): MergeRequestJob {
  return {
    id,
    name: `job-${id}`,
    stage,
    status,
    durationSeconds: 10,
    webUrl: `https://gitlab.example.com/jobs/${id}`,
    allowFailure,
  };
}

const HIDDEN = ["deploy", "verify"];

describe("задания пайплайна", () => {
  it("сначала упавшие, затем идущие, остальные по порядку; ручные, пропущенные, созданные и скрытые стадии — в more", () => {
    const jobs = [
      job(1, "build", "success"),
      job(2, "test", "running"),
      job(3, "test", "failed", true),
      job(4, "test", "failed"),
      job(5, "test", "manual"),
      job(6, "test", "skipped"),
      job(7, "Deploy", "success"),
      job(8, "verify", "created"),
      job(9, "test", "pending"),
    ];
    const { shown, more } = partitionJobs(jobs, HIDDEN);
    expect(shown.map((entry) => entry.id)).toEqual([4, 3, 2, 9, 1]);
    expect(more.map((entry) => entry.id)).toEqual([5, 6, 7, 8]);
  });

  it("упавшая задача скрытой стадии видна, только если пайплайн упал из-за неё одной", () => {
    const onlyHidden = [job(1, "test", "success"), job(2, "deploy", "failed")];
    expect(reportedFailedJobs(onlyHidden, HIDDEN)).toEqual({
      jobs: [onlyHidden[1]],
      onlyHiddenStages: true,
    });
    expect(
      partitionJobs(onlyHidden, HIDDEN).shown.map((entry) => entry.id),
    ).toEqual([2, 1]);
    const both = [job(1, "test", "failed"), job(2, "deploy", "failed")];
    expect(reportedFailedJobs(both, HIDDEN)).toEqual({
      jobs: [both[0]],
      onlyHiddenStages: false,
    });
    expect(partitionJobs(both, HIDDEN).more.map((entry) => entry.id)).toEqual([
      2,
    ]);
    expect(
      reportedFailedJobs([job(1, "deploy", "failed", true)], HIDDEN),
    ).toEqual({ jobs: [], onlyHiddenStages: false });
  });

  it("разбирает список стадий без учёта регистра и повторов", () => {
    expect(parseStageList(" Deploy, verify ,,DEPLOY, qa ")).toEqual([
      "deploy",
      "verify",
      "qa",
    ]);
    expect(parseStageList("")).toEqual([]);
  });
});

describe("одобрения и порядок", () => {
  it("без обязательных одобрений показывает ✓ N, иначе N/M", () => {
    expect(formatApprovals({ given: 2, required: 0 })).toBe("✓ 2");
    expect(formatApprovals({ given: 0, required: 0 })).toBe("✓ 0");
    expect(formatApprovals({ given: 1, required: 2 })).toBe("1/2");
  });

  it("сортирует по обновлению, созданию и вниманию", () => {
    const rows = [
      {
        key: "old-attention",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-02-01T00:00:00.000Z",
        attention: ["review_requested" as const],
      },
      {
        key: "fresh",
        createdAt: "2026-01-05T00:00:00.000Z",
        updatedAt: "2026-03-01T00:00:00.000Z",
        attention: [],
      },
      {
        key: "newest-created",
        createdAt: "2026-02-10T00:00:00.000Z",
        updatedAt: "2026-02-15T00:00:00.000Z",
        attention: [],
      },
    ];
    const keys = (sort: "updated" | "created" | "attention") =>
      sortMergeRequests(rows, sort).map((row) => row.key);
    expect(keys("updated")).toEqual([
      "fresh",
      "newest-created",
      "old-attention",
    ]);
    expect(keys("created")).toEqual([
      "newest-created",
      "fresh",
      "old-attention",
    ]);
    expect(keys("attention")).toEqual([
      "old-attention",
      "fresh",
      "newest-created",
    ]);
  });

  it("считает MR старым только после порога", () => {
    const now = Date.parse("2026-12-01T00:00:00.000Z");
    expect(
      isOlderThan({ updatedAt: "2026-10-31T23:00:00.000Z" }, 30, now),
    ).toBe(true);
    expect(
      isOlderThan({ updatedAt: "2026-11-02T00:00:00.000Z" }, 30, now),
    ).toBe(false);
    expect(isOlderThan({ updatedAt: "2020-01-01T00:00:00.000Z" }, 0, now)).toBe(
      false,
    );
  });
});
