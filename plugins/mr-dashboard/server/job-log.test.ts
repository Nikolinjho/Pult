import { describe, expect, it } from "vitest";
import { cleanJobLog, failedLineIndices } from "./job-log";

const ESC = "\u001b";

describe("cleanJobLog", () => {
  it("убирает метку времени и флаги потока раннера, оставляя текст", () => {
    const raw = [
      '2026-03-02T10:17:45.669604Z 000+Executing "step_script" stage of the job script',
      "2026-03-02T10:17:46.168870Z 010 $ apk add --no-cache git",
      "2026-03-02T10:17:46.670089Z 010 ( 1/13) Installing ca-certificates (20250101-r0)",
      "2026-03-02T10:17:51.674410Z 01E   indented warning",
    ].join("\n");
    expect(cleanJobLog(raw)).toBe(
      [
        'Executing "step_script" stage of the job script',
        "$ apk add --no-cache git",
        "( 1/13) Installing ca-certificates (20250101-r0)",
        "  indented warning",
      ].join("\n"),
    );
  });

  it("убирает маркеры секций и ANSI-последовательности", () => {
    const raw = [
      `2026-03-02T10:17:40.100000Z 00O section_start:1772446660:prepare_script\r${ESC}[0K${ESC}[0;m${ESC}[36;1mPreparing environment${ESC}[0;m`,
      "2026-03-02T10:17:40.200000Z 00O Running on runner-alpha",
      `2026-03-02T10:17:40.300000Z 00O section_end:1772446660:prepare_script\r${ESC}[0K`,
      `${ESC}[32;1m$ npm test${ESC}[0;m`,
    ].join("\n");
    expect(cleanJobLog(raw)).toBe(
      ["Preparing environment", "Running on runner-alpha", "$ npm test"].join(
        "\n",
      ),
    );
  });

  it("из перезаписей возврата каретки оставляет последнее состояние строки", () => {
    const raw =
      "2026-03-02T10:17:41.000000Z 010 Downloading 10%\rDownloading 55%\rDownloading 100%\r\n" +
      "2026-03-02T10:17:42.000000Z 010 done";
    expect(cleanJobLog(raw)).toBe("Downloading 100%\ndone");
  });

  it("схлопывает пустые строки раннера и не трогает обычный лог", () => {
    const raw = [
      "2026-03-02T10:17:45.669604Z 000",
      "2026-03-02T10:17:45.669607Z 000+",
      "2026-03-02T10:17:45.672751Z 010 first",
      "2026-03-02T10:17:45.672752Z 010",
      "2026-03-02T10:17:45.672753Z 010",
      "2026-03-02T10:17:45.672754Z 010 second",
      "",
    ].join("\n");
    expect(cleanJobLog(raw)).toBe("first\n\nsecond");
    expect(cleanJobLog("plain line\n2026 is a year\n")).toBe(
      "plain line\n2026 is a year",
    );
  });

  it("подсветка упавших строк работает на очищенном логе", () => {
    const raw = [
      "2026-03-02T10:17:55.679108Z 010 Failing the build, there is 1 fail.",
      "2026-03-02T10:17:57.681289Z 010 Feedback: https://gitlab.example.com/group/app/-/merge_requests/7#note_1",
      "2026-03-02T10:17:58.209037Z 000 ERROR: Job failed: command terminated with exit code 1",
    ].join("\n");
    const lines = cleanJobLog(raw).split("\n");
    expect(lines[2]).toBe(
      "ERROR: Job failed: command terminated with exit code 1",
    );
    expect(failedLineIndices(lines)).toEqual([0, 2]);
  });
});
