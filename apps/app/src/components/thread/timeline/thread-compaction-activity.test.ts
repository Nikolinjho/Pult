import type { TimelineRow } from "@pult/server-contract";
import { createStandaloneBuiltinCompactCommandInput } from "@pult/domain";
import { describe, expect, it } from "vitest";
import {
  conversationRow,
  systemRow,
} from "@/test/fixtures/thread-timeline-rows";
import { readThreadCompactionActivity } from "./thread-compaction-activity";

type CompactionRowStatus = "pending" | "completed" | "error";

const compaction = (status: CompactionRowStatus, seq = 3) =>
  systemRow({
    id: `compaction-${seq}`,
    operationKind: "compaction",
    seq,
    status,
    title: "Context compacted",
  });

const message = (text: string): TimelineRow =>
  conversationRow({ id: "message", role: "user", seq: 1, text });

function compactRequest(): TimelineRow {
  const row = message("/compact");
  const [input] = createStandaloneBuiltinCompactCommandInput();
  if (
    row.kind !== "conversation" ||
    row.role !== "user" ||
    input?.type !== "text"
  )
    throw new Error("Expected a user message with text input");
  return { ...row, mentions: input.mentions ?? [] };
}

describe("readThreadCompactionActivity", () => {
  it("видит сжатие, которое ещё идёт, кто бы его ни запустил", () => {
    expect(
      readThreadCompactionActivity(
        [message("Проверь сборку"), compaction("pending")],
        "active",
      ),
    ).toBe("running");
  });

  it("считает сжатие запущенным сразу после запроса, до первой строки агента", () => {
    expect(readThreadCompactionActivity([compactRequest()], "active")).toBe(
      "running",
    );
  });

  it("не принимает текст «/compact» без команды за запрос на сжатие", () => {
    expect(readThreadCompactionActivity([message("/compact")], "active")).toBe(
      null,
    );
  });

  it("не считает сжатие идущим, когда после него агент продолжил ход", () => {
    expect(
      readThreadCompactionActivity(
        [message("Проверь сборку"), compaction("completed")],
        "active",
      ),
    ).toBe(null);
  });

  it("не держит кнопку занятой, если тред остановился, а строка осталась незавершённой", () => {
    expect(
      readThreadCompactionActivity(
        [compactRequest(), compaction("pending")],
        "idle",
      ),
    ).toBe(null);
  });

  it("сообщает о неудаче последнего сжатия, пока не пришло новое сообщение", () => {
    const failed = [compactRequest(), compaction("error")];
    expect(readThreadCompactionActivity(failed, "idle")).toBe("failed");
    expect(readThreadCompactionActivity([compactRequest()], "error")).toBe(
      "failed",
    );
    expect(
      readThreadCompactionActivity([...failed, message("Продолжай")], "idle"),
    ).toBe(null);
  });

  it("смотрит только на последнее сжатие", () => {
    expect(
      readThreadCompactionActivity(
        [compaction("error", 1), compaction("completed", 2)],
        "idle",
      ),
    ).toBe(null);
  });

  it("молчит, когда сжатия не было", () => {
    expect(readThreadCompactionActivity([], "idle")).toBe(null);
  });
});
