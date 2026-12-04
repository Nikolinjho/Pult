import { describe, expect, it } from "vitest";
import {
  defaultToolTimelineDetail,
  type ToolTimelineDetail,
} from "@pult/domain";
import type {
  TimelineCommandWorkRow,
  TimelineConversationRow,
  TimelineFileReadWorkRow,
  TimelineRowBase,
  TimelineToolWorkRow,
  TimelineTurnRow,
} from "@pult/server-contract";
import {
  buildTimelineViewRows,
  type ThreadTimelineViewRow,
} from "../src/timeline-view.js";
import {
  toolTimelineDetailLevelForWorkRow,
  toolTimelineKindForWorkRow,
  toolTimelineSummaryLine,
} from "../src/tool-timeline-detail.js";
import { buildTimelineRowTitle } from "../src/timeline-row-title.js";

function base(id: string, seq: number): TimelineRowBase {
  return {
    id,
    threadId: "thread-a",
    turnId: "turn-a",
    sourceSeqStart: seq,
    sourceSeqEnd: seq,
    startedAt: seq,
    createdAt: seq,
  };
}

function command(
  id: string,
  seq: number,
  overrides: Partial<TimelineCommandWorkRow> = {},
): TimelineCommandWorkRow {
  return {
    ...base(id, seq),
    kind: "work",
    workKind: "command",
    status: "completed",
    callId: `call-${id}`,
    command: "pnpm test",
    cwd: null,
    description: null,
    source: null,
    output: "",
    exitCode: 0,
    completedAt: seq + 1,
    approvalStatus: null,
    activityIntents: [],
    ...overrides,
  };
}

function fileRead(id: string, seq: number): TimelineFileReadWorkRow {
  return {
    ...base(id, seq),
    kind: "work",
    workKind: "file-read",
    status: "completed",
    callId: `call-${id}`,
    path: `src/${id}.ts`,
    cmd: null,
    completedAt: seq + 1,
  };
}

function tool(id: string, seq: number, output = ""): TimelineToolWorkRow {
  return {
    ...base(id, seq),
    kind: "work",
    workKind: "tool",
    status: "completed",
    callId: `call-${id}`,
    toolName: "mcp__notes__lookup",
    toolArgs: null,
    output,
    completedAt: seq + 1,
    approvalStatus: null,
  };
}

function assistant(id: string, seq: number): TimelineConversationRow {
  return {
    ...base(id, seq),
    kind: "conversation",
    messageSeq: seq,
    role: "assistant",
    text: "Done",
    attachments: null,
    turnRequest: null,
  };
}

function detail(overrides: Partial<ToolTimelineDetail>): ToolTimelineDetail {
  return { ...defaultToolTimelineDetail, ...overrides };
}

function shape(rows: readonly ThreadTimelineViewRow[]): unknown[] {
  return rows.map((row) => {
    switch (row.kind) {
      case "hidden-summary":
        return { hidden: row.children.map((child) => child.id) };
      case "bundle-summary":
      case "step-summary":
        return { [row.kind]: row.children.map((child) => child.id) };
      case "turn":
        return { turn: row.children === null ? null : shape(row.children) };
      default:
        return row.id;
    }
  });
}

describe("уровни подробности инструментов", () => {
  it("относит строки ленты к видам инструментов", () => {
    expect(toolTimelineKindForWorkRow(fileRead("r1", 1))).toBe("fileReads");
    expect(toolTimelineKindForWorkRow(command("c1", 1))).toBe("shell");
    expect(toolTimelineKindForWorkRow(tool("t1", 1))).toBe("tools");
  });

  it("не прячет и не сокращает команду, которая ждёт подтверждения", () => {
    const waiting = command("c1", 1, {
      approvalStatus: "waiting_for_approval",
    });
    expect(
      toolTimelineDetailLevelForWorkRow(waiting, detail({ shell: "hidden" })),
    ).toBe("full");
  });

  it("без настройки оставляет ленту без изменений", () => {
    const rows = [fileRead("r1", 1), command("c1", 2), assistant("a1", 3)];
    expect(shape(buildTimelineViewRows(rows))).toEqual(
      shape(
        buildTimelineViewRows(rows, {
          toolTimelineDetail: defaultToolTimelineDetail,
        }),
      ),
    );
  });

  it("сворачивает подряд идущие скрытые строки в одну строку «N hidden»", () => {
    const rows = [
      fileRead("r1", 1),
      fileRead("r2", 2),
      command("c1", 3),
      fileRead("r3", 4),
      assistant("a1", 5),
    ];
    const viewRows = buildTimelineViewRows(rows, {
      toolTimelineDetail: detail({ fileReads: "hidden" }),
    });
    expect(shape(viewRows)).toEqual([
      "c1",
      { hidden: ["r1", "r2", "r3"] },
      "a1",
    ]);
    const hidden = viewRows[1];
    if (hidden?.kind !== "hidden-summary") throw new Error("нет строки");
    expect(hidden.id).toBe("thread-a:turn-a:hidden-summary:r1");
    expect(
      buildTimelineRowTitle(hidden, {
        summaryStyle: "bundle",
        workStyle: "default",
      }).plain,
    ).toBe("3 hidden");
  });

  it("не разрывает пачку видимых строк скрытыми", () => {
    const rows = [
      command("c1", 1),
      tool("t1", 2),
      command("c2", 3),
      assistant("a1", 4),
    ];
    expect(
      shape(
        buildTimelineViewRows(rows, {
          toolTimelineDetail: detail({ tools: "hidden" }),
        }),
      ),
    ).toEqual([{ "step-summary": ["c1", "c2"] }, { hidden: ["t1"] }, "a1"]);
  });

  it("прячет строки внутри завершённого хода", () => {
    const turn: TimelineTurnRow = {
      ...base("turn-row", 1),
      kind: "turn",
      turnId: "turn-a",
      status: "completed",
      summaryCount: 2,
      completedAt: 10,
      children: [fileRead("r1", 1), command("c1", 2), assistant("a1", 3)],
    };
    expect(
      shape(
        buildTimelineViewRows([turn], {
          toolTimelineDetail: detail({ fileReads: "hidden", shell: "hidden" }),
        }),
      ),
    ).toEqual([{ turn: [{ hidden: ["r1", "c1"] }, "a1"] }]);
  });
});

describe("однострочный итог инструмента", () => {
  it("берёт последнюю непустую строку вывода команды без ANSI-цветов", () => {
    expect(
      toolTimelineSummaryLine(
        command("c1", 1, {
          output: "running\n\u001b[32m12 passed\u001b[0m\n\n",
        }),
      ),
    ).toBe("12 passed");
  });

  it("берёт первую строку вывода инструмента и обрезает длинную", () => {
    const long = "x".repeat(400);
    expect(toolTimelineSummaryLine(tool("t1", 1, `\n${long}\nnext`))).toBe(
      `${"x".repeat(239)}…`,
    );
  });

  it("не показывает итог у команды-чтения и у пустого вывода", () => {
    expect(
      toolTimelineSummaryLine(
        command("c1", 1, {
          output: "file body",
          activityIntents: [
            {
              type: "read",
              command: "cat src/a.ts",
              name: "a.ts",
              path: "src/a.ts",
            },
          ],
        }),
      ),
    ).toBeNull();
    expect(toolTimelineSummaryLine(command("c2", 1))).toBeNull();
  });
});
