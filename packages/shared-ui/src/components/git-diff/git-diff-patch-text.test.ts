import { describe, expect, it } from "vitest";
import { parseGitDiffFiles } from "./git-diff-parsing";
import { buildDiffLineCommentRequest } from "./git-diff-patch-text";

const PATCH = [
  "diff --git a/src/sample.ts b/src/sample.ts",
  "index 1111111..2222222 100644",
  "--- a/src/sample.ts",
  "+++ b/src/sample.ts",
  "@@ -10,4 +10,5 @@",
  " const first = 1;",
  "-const value = 3;",
  "+const value = 4;",
  "+const extra = 5;",
  " const last = 6;",
  "",
].join("\n");

function sampleFile() {
  const file = parseGitDiffFiles(PATCH)[0];
  if (file === undefined) throw new Error("sample patch did not parse");
  return file;
}

describe("buildDiffLineCommentRequest", () => {
  it("возвращает одну добавленную строку с номером новой стороны", () => {
    expect(
      buildDiffLineCommentRequest({
        displayStyle: "unified",
        fileDiff: sampleFile(),
        range: { start: 12, end: 12, side: "additions" },
      }),
    ).toEqual({
      side: "new",
      startLine: 12,
      endLine: 12,
      lines: [{ prefix: "+", text: "const extra = 5;" }],
    });
  });

  it("нумерует удалённую строку по старой стороне", () => {
    expect(
      buildDiffLineCommentRequest({
        displayStyle: "split",
        fileDiff: sampleFile(),
        range: { start: 11, end: 11, side: "deletions" },
      }),
    ).toEqual({
      side: "old",
      startLine: 11,
      endLine: 11,
      lines: [{ prefix: "-", text: "const value = 3;" }],
    });
  });

  it("для смешанного диапазона берёт сторону последней строки и цитирует все строки", () => {
    expect(
      buildDiffLineCommentRequest({
        displayStyle: "unified",
        fileDiff: sampleFile(),
        range: {
          start: 10,
          side: "additions",
          end: 12,
          endSide: "additions",
        },
      }),
    ).toEqual({
      side: "new",
      startLine: 10,
      endLine: 12,
      lines: [
        { prefix: " ", text: "const first = 1;" },
        { prefix: "-", text: "const value = 3;" },
        { prefix: "+", text: "const value = 4;" },
        { prefix: "+", text: "const extra = 5;" },
      ],
    });
  });

  it("возвращает null для строки вне патча", () => {
    expect(
      buildDiffLineCommentRequest({
        displayStyle: "unified",
        fileDiff: sampleFile(),
        range: { start: 99, end: 99, side: "additions" },
      }),
    ).toBeNull();
  });
});
