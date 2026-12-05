import { describe, expect, it, vi } from "vitest";
import { toDiffFile } from "./changes";
import { createHelperAgent } from "./helper-agent";
import {
  REMAINING_STEP_TITLE,
  buildGuidePrompt,
  parseGuideAnswer,
  splitHunks,
} from "./review-guide";

const file = toDiffFile(
  {
    old_path: "src/a.ts",
    new_path: "src/a.ts",
    diff: "@@ -1,2 +1,2 @@ fn\n-a\n+b\n@@ -9,1 +9,2 @@\n x\n+y\n",
  },
  "sha1",
);
const other = toDiffFile(
  {
    old_path: "src/old-b.ts",
    new_path: "src/b.ts",
    renamed_file: true,
    diff: "@@ -1 +1 @@\n-c\n+d\n",
  },
  "sha1",
);

describe("путеводитель: разбор диффа и ответа", () => {
  it("делит патч на ханки с заголовками", () => {
    expect(splitHunks(file.patch)).toEqual([
      { header: "@@ -1,2 +1,2 @@ fn", patch: "@@ -1,2 +1,2 @@ fn\n-a\n+b\n" },
      { header: "@@ -9,1 +9,2 @@", patch: "@@ -9,1 +9,2 @@\n x\n+y\n" },
    ]);
  });

  it("нумерует ханки по порядку и считает размер диффа", () => {
    const { prompt, hunks, chars } = buildGuidePrompt({
      ref: "group/app!1",
      title: "Change",
      description: "",
      files: [file, other],
    });
    expect([...hunks.keys()]).toEqual(["h1", "h2", "h3"]);
    expect(prompt).toContain("### src/b.ts (renamed from src/old-b.ts)\n[h3]");
    expect(prompt).toContain("Description: (none)");
    expect(chars).toBe(
      splitHunks(file.patch).reduce((sum, hunk) => sum + hunk.patch.length, 0) +
        other.patch.length,
    );
  });

  it("собирает непокрытые ханки в последний шаг и пропускает неизвестные и повторные", () => {
    const { hunks } = buildGuidePrompt({
      ref: "group/app!1",
      title: "Change",
      description: "",
      files: [file, other],
    });
    const steps = parseGuideAnswer(
      '```json\n{"steps":[{"title":"Rename","why":null,"hunks":["[h3]","h3"]},{"title":"Empty","hunks":["h7"]},{"title":"  Body ","why":" Why ","hunks":["h2"]}]}\n```',
      hunks,
    );
    expect(
      steps.map((step) => [
        step.title,
        step.why,
        step.files.map((entry) => [entry.path, entry.oldPath, entry.hunks.length]),
      ]),
    ).toEqual([
      ["Rename", "", [["src/b.ts", "src/old-b.ts", 1]]],
      ["Body", "Why", [["src/a.ts", "src/a.ts", 1]]],
      [REMAINING_STEP_TITLE, "Changes the guide did not place in a step.", [["src/a.ts", "src/a.ts", 1]]],
    ]);
  });

  it("отвергает ответ без JSON и без шагов", () => {
    const { hunks } = buildGuidePrompt({
      ref: "group/app!1",
      title: "Change",
      description: "",
      files: [],
    });
    expect(() => parseGuideAnswer("no json here", hunks)).toThrow(
      "The agent's answer had no JSON guide.",
    );
    expect(() => parseGuideAnswer('{"steps":[]}', hunks)).toThrow(
      "The agent's answer had no reading steps.",
    );
    expect(() => parseGuideAnswer('{"steps": nope}', hunks)).toThrow(
      "The agent's answer was not valid JSON.",
    );
  });

  it("помечает слишком большой файл и меняет отпечаток при новом содержимом", () => {
    const large = toDiffFile(
      { old_path: "big", new_path: "big", diff: "", too_large: true },
      "sha9",
    );
    expect(large).toMatchObject({ tooLarge: true, fingerprint: "large:sha9" });
    const changed = toDiffFile(
      { old_path: "src/a.ts", new_path: "src/a.ts", diff: "@@ -1 +1 @@\n-a\n+c\n" },
      "sha2",
    );
    expect(changed.fingerprint).not.toBe(file.fingerprint);
    expect(
      toDiffFile(
        {
          old_path: "src/a.ts",
          new_path: "src/a.ts",
          diff: file.patch,
        },
        "sha3",
      ).fingerprint,
    ).toBe(file.fingerprint);
  });
});

describe("вспомогательный агент", () => {
  function setup(timeoutMs = 1_000) {
    const archived: string[] = [];
    const agent = createHelperAgent({
      spawn: async () => ({ threadId: "thr_h", providerId: "codex" }),
      providerName: async () => null,
      archive: async (threadId) => {
        archived.push(threadId);
      },
      timeoutMs,
    });
    return { agent, archived };
  }

  it("возвращает ответ треда и архивирует его", async () => {
    const { agent, archived } = setup();
    const run = agent.run({ title: "t", prompt: "p" });
    await Promise.resolve();
    await Promise.resolve();
    agent.onIdle("thr_h", "answer");
    await expect(run).resolves.toEqual({ text: "answer", generatedBy: "codex" });
    expect(archived).toEqual(["thr_h"]);
    expect(agent.pendingCount()).toBe(0);
  });

  it("сообщает об ошибке треда и о пустом ответе", async () => {
    const failing = setup();
    const failed = failing.agent.run({ title: "t", prompt: "p" });
    await Promise.resolve();
    await Promise.resolve();
    failing.agent.onFailed("thr_h", "quota exceeded");
    await expect(failed).rejects.toThrow(
      "The helper agent stopped with an error: quota exceeded",
    );
    const empty = setup();
    const silent = empty.agent.run({ title: "t", prompt: "p" });
    await Promise.resolve();
    await Promise.resolve();
    empty.agent.onIdle("thr_h", "  ");
    await expect(silent).rejects.toThrow(
      "The helper agent finished without an answer.",
    );
  });

  it("прекращает ждать по таймауту", async () => {
    vi.useFakeTimers();
    try {
      const { agent, archived } = setup(60_000);
      const run = agent.run({ title: "t", prompt: "p" });
      const assertion = expect(run).rejects.toThrow(
        "The helper agent did not answer within 1 minutes.",
      );
      await vi.advanceTimersByTimeAsync(60_000);
      await assertion;
      expect(archived).toEqual(["thr_h"]);
    } finally {
      vi.useRealTimers();
    }
  });
});
