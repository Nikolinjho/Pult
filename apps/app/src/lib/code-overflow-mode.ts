import type { BaseCodeOptions } from "@pierre/diffs/react";

export type CodeOverflowMode = NonNullable<BaseCodeOptions["overflow"]>;
export type CodeOverflowModeChangeHandler = (mode: CodeOverflowMode) => void;

export const LINE_WRAP_LABEL = "Wrap lines";

export function getNextCodeOverflowMode(
  mode: CodeOverflowMode,
): CodeOverflowMode {
  return mode === "wrap" ? "scroll" : "wrap";
}
