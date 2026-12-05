import { describe, expect, it } from "vitest";
import { highlightTokens } from "../../src/services/history-search/search.js";
import {
  CHUNK_TARGET_CHARS,
  CHUNKS_PER_MESSAGE_MAX,
  chunkMessageText,
  hashChunkText,
} from "../../src/services/history-search/chunking.js";

function sentence(index: number): string {
  return `Sentence number ${index} talks about the sticky header and its offset.`;
}

describe("разбиение сообщений на чанки", () => {
  it("оставляет короткое сообщение одним чанком без лишних пробелов", () => {
    expect(chunkMessageText("  fix   the header\r\n\r\n\r\nplease ")).toEqual([
      {
        index: 0,
        text: "fix the header\n\nplease",
        hash: hashChunkText("fix the header\n\nplease"),
      },
    ]);
  });

  it("пропускает пустые и почти пустые сообщения", () => {
    expect(chunkMessageText("")).toEqual([]);
    expect(chunkMessageText(" \n\t ")).toEqual([]);
    expect(chunkMessageText("ok")).toEqual([]);
  });

  it("режет длинный текст по границам предложений с перекрытием", () => {
    const text = Array.from({ length: 40 }, (_, index) => sentence(index)).join(" ");
    const chunks = chunkMessageText(text);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(CHUNK_TARGET_CHARS);
      expect(chunk.text).toBe(chunk.text.trim());
    }
    expect(chunks[0]?.text.endsWith(".")).toBe(true);
    const firstTail = chunks[0]?.text.slice(-40) ?? "";
    expect(chunks[1]?.text.includes(firstTail.slice(-20))).toBe(true);
  });

  it("предпочитает границу абзаца", () => {
    const first = "a".repeat(500).replace(/a{10}/gu, "aaaaaaaaa ");
    const text = `${first}\n\n${"b".repeat(700).replace(/b{10}/gu, "bbbbbbbbb ")}`;
    expect(chunkMessageText(text)[0]?.text).toBe(first.trim());
  });

  it("ограничивает число чанков на одно сообщение", () => {
    const text = Array.from({ length: 400 }, (_, index) => sentence(index)).join(" ");
    expect(chunkMessageText(text)).toHaveLength(CHUNKS_PER_MESSAGE_MAX);
  });

  it("не зависает на тексте без пробелов", () => {
    const chunks = chunkMessageText("x".repeat(CHUNK_TARGET_CHARS * 3));
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks.every((chunk) => chunk.text.length <= CHUNK_TARGET_CHARS)).toBe(true);
  });

  it("даёт одинаковый хэш одинаковому тексту", () => {
    expect(hashChunkText("same")).toBe(hashChunkText("same"));
    expect(hashChunkText("same")).not.toBe(hashChunkText("other"));
  });
});

describe("подсветка в сниппетах", () => {
  it("не подсвечивает служебные и короткие слова запроса", () => {
    expect(highlightTokens("where did we fix the pinned Header")).toEqual([
      "fix",
      "pinned",
      "Header",
    ]);
  });
});
