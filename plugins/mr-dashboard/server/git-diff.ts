import { z } from "zod";
import { DISCUSSION_DIFF_MAX_BYTES } from "../contract.js";
import type { GitDiffRead } from "./agent-links.js";

export const GIT_PLUGIN_ID = "pult--git";

export const gitDiffOutputSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("available"),
    diff: z.object({ diff: z.string(), truncated: z.boolean() }),
  }),
  z.object({ outcome: z.literal("not_applicable"), message: z.string() }),
  z.object({
    outcome: z.literal("unavailable"),
    failure: z.object({ message: z.string() }),
  }),
]);

export function gitDiffInput(input: {
  environmentId: string;
  mergeBaseBranch: string;
}) {
  return {
    environmentId: input.environmentId,
    target: { type: "all", mergeBaseBranch: input.mergeBaseBranch },
    maxDiffBytes: DISCUSSION_DIFF_MAX_BYTES,
  } as const;
}

export function toDiffRead(
  output: z.infer<typeof gitDiffOutputSchema>,
): GitDiffRead {
  switch (output.outcome) {
    case "available":
      return {
        outcome: "available",
        diff: output.diff.diff,
        truncated: output.diff.truncated,
      };
    case "not_applicable":
      return { outcome: "unavailable", message: output.message };
    case "unavailable":
      return { outcome: "unavailable", message: output.failure.message };
  }
}
