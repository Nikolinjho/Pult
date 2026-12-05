import { describe, expect, it } from "vitest";
import {
  describeMergeRequestStatus,
  mergeRequestBadgeLabel,
  mergeRequestCounts,
  mergeRequestGlyph,
  mergeRequestStep,
} from "./display";
import { mergeRequestFixture } from "./fixtures";

const RUNNING = {
  id: 901,
  status: "running" as const,
  webUrl: "https://gitlab.example.com/shop/storefront/-/pipelines/901",
};

describe("отображение статуса merge request", () => {
  it("ставит красный крест, когда моему MR нужно действие", () => {
    const failed = mergeRequestFixture({
      pipeline: { ...RUNNING, status: "failed" },
      attention: ["pipeline_failed"],
    });
    expect(mergeRequestGlyph(failed)).toBe("blocked");
    expect(mergeRequestStep(failed)).toEqual({
      label: "Pipeline failed",
      tone: "action",
    });
    expect(
      mergeRequestGlyph(mergeRequestFixture({ attention: ["conflicts"] })),
    ).toBe("blocked");
    expect(
      mergeRequestGlyph(
        mergeRequestFixture({
          unresolvedDiscussions: 2,
          attention: ["unresolved_discussions"],
        }),
      ),
    ).toBe("blocked");
  });

  it("не ставит крест за запрос ревью: это не действие по моему MR", () => {
    const review = mergeRequestFixture({
      relations: ["review"],
      attention: ["review_requested"],
    });
    expect(mergeRequestGlyph(review)).toBeNull();
    expect(mergeRequestStep(review)?.label).toBe("Review requested");
  });

  it("крест важнее жёлтой точки, точка горит пока идёт pipeline", () => {
    expect(mergeRequestGlyph(mergeRequestFixture({ pipeline: RUNNING }))).toBe(
      "running",
    );
    expect(
      mergeRequestGlyph(
        mergeRequestFixture({ pipeline: RUNNING, attention: ["conflicts"] }),
      ),
    ).toBe("blocked");
    expect(
      mergeRequestGlyph(
        mergeRequestFixture({
          pipeline: { ...RUNNING, status: "pending" },
        }),
      ),
    ).toBe("running");
  });

  it("у влитого MR нет ни глифа, ни следующего шага", () => {
    const merged = mergeRequestFixture({
      state: "merged",
      pipeline: RUNNING,
      hasConflicts: true,
    });
    expect(mergeRequestGlyph(merged)).toBeNull();
    expect(mergeRequestStep(merged)).toBeNull();
    expect(describeMergeRequestStatus(merged)).toBe("Merged");
    expect(mergeRequestCounts(merged)).not.toContain("conflicts");
  });

  it("ждёт одобрений, пока их меньше обязательных", () => {
    const waiting = mergeRequestFixture({
      approvals: { given: 1, required: 2 },
    });
    expect(mergeRequestStep(waiting)).toEqual({
      label: "Needs approval",
      tone: "waiting",
    });
    expect(mergeRequestStep(mergeRequestFixture())).toEqual({
      label: "Ready to merge",
      tone: "ready",
    });
    expect(
      mergeRequestStep(mergeRequestFixture({ state: "draft" })),
    ).toBeNull();
  });

  it("перечисляет счётчики в подсказке", () => {
    expect(
      mergeRequestCounts(
        mergeRequestFixture({
          approvals: { given: 1, required: 2 },
          unresolvedDiscussions: 1,
          hasConflicts: true,
        }),
      ),
    ).toEqual([
      "pipeline passed",
      "1 of 2 approvals",
      "1 unresolved thread",
      "conflicts",
    ]);
    expect(
      mergeRequestCounts(
        mergeRequestFixture({
          pipeline: null,
          approvals: { given: 0, required: 0 },
        }),
      ),
    ).toEqual([]);
    expect(
      mergeRequestCounts(
        mergeRequestFixture({
          pipeline: null,
          approvals: { given: 3, required: 0 },
        }),
      ),
    ).toEqual(["✓ 3 approvals"]);
  });

  it("собирает доступную подпись бейджа", () => {
    expect(
      mergeRequestBadgeLabel(
        mergeRequestFixture({
          pipeline: RUNNING,
          unresolvedDiscussions: 1,
          attention: ["unresolved_discussions"],
        }),
      ),
    ).toBe("Merge request !482, open, unresolved threads, pipeline running");
  });
});
