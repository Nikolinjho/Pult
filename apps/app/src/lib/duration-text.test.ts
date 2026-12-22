import { expect, it } from "vitest";
import { durationText } from "./duration-text";

it.each([
  [120, "120ms", "120\u00a0мс"],
  [2_300, "2s", "2\u00a0с"],
  [62_000, "1m 2s", "1\u00a0мин 2\u00a0с"],
  [3_723_000, "1h 2m 3s", "1\u00a0ч 2\u00a0мин 3\u00a0с"],
])("показывает %d мс в одном формате для каждого языка", (ms, en, ru) => {
  expect(durationText(ms, "en")).toBe(en);
  expect(durationText(ms, "ru")).toBe(ru);
});
