import { describe, expect, it } from "vitest";
import type { MergeRequestJob } from "./contract";
import {
  aggregateJobStatus,
  describeNeedsMe,
  formatApprovals,
  groupOpenByDefault,
  groupPipelineJobs,
  isOlderThan,
  jobGroupName,
  parseJobVariable,
  parseStageList,
  reportedFailedJobs,
  runConfirmation,
  sortMergeRequests,
  stageNeedsConfirmation,
  stageOpenByDefault,
  summarizeNeedsMe,
} from "./merge-request-view";

function job(
  id: number,
  stage: string,
  status: MergeRequestJob["status"],
  allowFailure = false,
  name = `job-${id}`,
): MergeRequestJob {
  return {
    id,
    name,
    stage,
    status,
    durationSeconds: 10,
    webUrl: `https://gitlab.example.com/jobs/${id}`,
    allowFailure,
    environment: null,
  };
}

const HIDDEN = ["deploy", "verify"];

describe("задания пайплайна", () => {
  it("сводит параллельные и матричные задания к одному имени, как GitLab", () => {
    expect(jobGroupName("test:ui 1/4")).toBe("test:ui");
    expect(jobGroupName("test:ui 12/12")).toBe("test:ui");
    expect(jobGroupName("build: [linux, amd64]")).toBe("build");
    expect(jobGroupName("build: [linux, amd64] 2/3")).toBe("build");
    expect(jobGroupName("test:ui:typecheck")).toBe("test:ui:typecheck");
    expect(jobGroupName("deploy:review")).toBe("deploy:review");
    expect(jobGroupName("1/4")).toBe("1/4");
  });

  it("сводный статус: упавшее важнее идущего, разрешённые падения не валят группу", () => {
    const status = (...jobs: MergeRequestJob[]) => aggregateJobStatus(jobs);
    expect(
      status(job(1, "t", "success"), job(2, "t", "failed"), job(3, "t", "running")),
    ).toBe("failed");
    expect(status(job(1, "t", "success"), job(2, "t", "running"))).toBe(
      "running",
    );
    expect(status(job(1, "t", "success"), job(2, "t", "pending"))).toBe(
      "pending",
    );
    expect(status(job(1, "t", "success"), job(2, "t", "failed", true))).toBe(
      "success",
    );
    expect(status(job(1, "t", "manual"), job(2, "t", "skipped"))).toBe(
      "manual",
    );
    expect(status(job(1, "t", "skipped"))).toBe("skipped");
    expect(status(job(1, "t", "success"), job(2, "t", "canceled"))).toBe(
      "canceled",
    );
    expect(status(job(1, "t", "success"), job(2, "t", "manual"))).toBe(
      "success",
    );
  });

  it("группирует задания по стадиям в порядке пайплайна, параллельные — в одну строку", () => {
    const jobs = [
      job(30, "quality", "failed", false, "test:ui 2/4"),
      job(10, ".pre", "failed", false, "danger"),
      job(11, ".pre", "failed", true, "notify"),
      job(20, "install", "success", false, "install"),
      job(31, "quality", "success", false, "test:ui 10/4"),
      job(29, "quality", "success", false, "test:ui 1/4"),
      job(32, "quality", "success", false, "lint"),
      job(40, "publish", "manual", false, "publish:mr"),
      job(41, "Deploy", "success", false, "deploy: [eu]"),
      job(42, "Deploy", "success", false, "deploy: [us]"),
    ];
    const stages = groupPipelineJobs(jobs, HIDDEN);
    expect(stages.map((stage) => [stage.name, stage.status, stage.jobCount])).toEqual([
      [".pre", "failed", 2],
      ["install", "success", 1],
      ["quality", "failed", 4],
      ["publish", "manual", 1],
      ["Deploy", "success", 2],
    ]);
    expect(stages[0]!.allowedFailures).toBe(1);
    const quality = stages[2]!;
    expect(quality.groups.map((group) => [group.name, group.status])).toEqual([
      ["test:ui", "failed"],
      ["lint", "success"],
    ]);
    expect(quality.groups[0]!.jobs.map((entry) => entry.name)).toEqual([
      "test:ui 1/4",
      "test:ui 2/4",
      "test:ui 10/4",
    ]);
    expect(stages[4]!.hidden).toBe(true);
    expect(stages[4]!.groups).toHaveLength(1);
    expect(stages[4]!.groups[0]!.jobs).toHaveLength(2);
  });

  it("скрытые стадии свёрнуты, пока в них нет падения; упавшие группы раскрыты", () => {
    const stages = groupPipelineJobs(
      [
        job(1, "test", "success"),
        job(2, "deploy", "manual"),
        job(3, "verify", "failed"),
      ],
      HIDDEN,
    );
    expect(stages.map(stageOpenByDefault)).toEqual([true, false, true]);
    expect(stages.map((stage) => stage.hidden)).toEqual([false, true, true]);
    expect(groupOpenByDefault({ status: "failed" })).toBe(true);
    expect(groupOpenByDefault({ status: "success" })).toBe(false);
  });

  it("упавшая задача скрытой стадии видна, только если пайплайн упал из-за неё одной", () => {
    const onlyHidden = [job(1, "test", "success"), job(2, "deploy", "failed")];
    expect(reportedFailedJobs(onlyHidden, HIDDEN)).toEqual({
      jobs: [onlyHidden[1]],
      onlyHiddenStages: true,
    });
    const both = [job(1, "test", "failed"), job(2, "deploy", "failed")];
    expect(reportedFailedJobs(both, HIDDEN)).toEqual({
      jobs: [both[0]],
      onlyHiddenStages: false,
    });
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

describe("что требует пользователя", () => {
  const now = Date.parse("2026-12-01T12:00:00.000Z");
  const recent = "2026-11-30T12:00:00.000Z";

  it("считает MR один раз, причины — отдельно, старые пропускает", () => {
    const summary = summarizeNeedsMe(
      [
        { attention: ["review_requested"], updatedAt: recent },
        {
          attention: ["pipeline_failed", "conflicts", "unresolved_discussions"],
          updatedAt: recent,
        },
        { attention: ["pipeline_failed"], updatedAt: "2026-08-01T00:00:00.000Z" },
        { attention: [], updatedAt: recent },
      ],
      30,
      now,
    );
    expect(summary).toEqual({
      count: 2,
      review: 1,
      failedPipelines: 1,
      conflicts: 1,
      unresolvedDiscussions: 1,
    });
    expect(describeNeedsMe(summary)).toBe(
      "1 to review · 1 failed pipeline · 1 conflict · 1 with unresolved threads",
    );
  });

  it("без порога Older учитывает все MR и не пишет пустые причины", () => {
    const summary = summarizeNeedsMe(
      [
        { attention: ["pipeline_failed"], updatedAt: "2020-01-01T00:00:00.000Z" },
        { attention: ["pipeline_failed"], updatedAt: recent },
      ],
      0,
      now,
    );
    expect(summary.count).toBe(2);
    expect(describeNeedsMe(summary)).toBe("2 failed pipelines");
  });
});

describe("подтверждение запуска джобы", () => {
  const confirmStages = ["deploy", "production", "release"];

  it("узнаёт deploy-подобные стадии по слову в названии", () => {
    expect(stageNeedsConfirmation("deploy", confirmStages)).toBe(true);
    expect(stageNeedsConfirmation("Deploy-Staging", confirmStages)).toBe(true);
    expect(stageNeedsConfirmation("pre_release", confirmStages)).toBe(true);
    expect(stageNeedsConfirmation("deployment", confirmStages)).toBe(false);
    expect(stageNeedsConfirmation("test", confirmStages)).toBe(false);
    expect(stageNeedsConfirmation("deploy", [])).toBe(false);
  });

  it("называет окружение из GitLab, иначе из имени джобы или стадии", () => {
    const base = { name: "deploy:review", stage: "deploy" };
    expect(
      runConfirmation({ ...base, environment: "review/feat" }, "feat", confirmStages),
    ).toEqual({ environment: "review/feat", branch: "feat" });
    expect(
      runConfirmation({ ...base, environment: null }, "feat", confirmStages),
    ).toEqual({ environment: "review", branch: "feat" });
    expect(
      runConfirmation(
        { name: "ship", stage: "production", environment: null },
        "feat",
        confirmStages,
      ),
    ).toEqual({ environment: "production", branch: "feat" });
    expect(
      runConfirmation(
        { name: "lint", stage: "test", environment: null },
        "feat",
        confirmStages,
      ),
    ).toBeNull();
  });

  it("разбирает переменные KEY=value", () => {
    expect(parseJobVariable("A_1=x=y")).toEqual({ key: "A_1", value: "x=y" });
    expect(parseJobVariable("EMPTY=")).toEqual({ key: "EMPTY", value: "" });
    expect(parseJobVariable("=x")).toBeNull();
    expect(parseJobVariable("1A=x")).toBeNull();
    expect(parseJobVariable("NOVALUE")).toBeNull();
  });
});
