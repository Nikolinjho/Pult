import { describe, expect, it } from "vitest";
import {
  buildHandoffInstructions,
  pickHandoffProviderId,
} from "./ThreadHandoffDialog";
import { latestThreadContinuation } from "@/views/thread-detail/useThreadContinuationSection";

describe("pickHandoffProviderId", () => {
  it("предлагает первого провайдера, отличного от исходного", () => {
    expect(pickHandoffProviderId(["codex", "claude-code"], "codex")).toBe(
      "claude-code",
    );
  });

  it("оставляет исходного провайдера, когда другого нет", () => {
    expect(pickHandoffProviderId(["codex"], "codex")).toBe("codex");
    expect(pickHandoffProviderId([], "codex")).toBe("codex");
  });
});

describe("buildHandoffInstructions", () => {
  it("не отправляет пустые инструкции и обрезает пробелы", () => {
    expect(buildHandoffInstructions("   \n")).toEqual([]);
    expect(buildHandoffInstructions("  Finish the tests \n")).toEqual([
      { type: "text", text: "Finish the tests", mentions: [] },
    ]);
  });
});

describe("latestThreadContinuation", () => {
  it("выбирает самое новое продолжение, при равном времени — по id", () => {
    expect(
      latestThreadContinuation([
        { id: "thr_a", createdAt: 10 },
        { id: "thr_c", createdAt: 30 },
        { id: "thr_b", createdAt: 30 },
      ]),
    ).toEqual({ id: "thr_c", createdAt: 30 });
    expect(latestThreadContinuation([])).toBeNull();
  });
});
