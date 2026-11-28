import { z } from "zod";
import { PULT_DESKTOP_MAX_FIND_TEXT_LENGTH } from "@pult/desktop-contract";

export const PULT_DESKTOP_FIND_BAR_QUERY_CHANNEL = "pult-desktop:find-bar:query";
export const PULT_DESKTOP_FIND_BAR_STEP_CHANNEL = "pult-desktop:find-bar:step";
export const PULT_DESKTOP_FIND_BAR_CLOSE_CHANNEL = "pult-desktop:find-bar:close";
export const PULT_DESKTOP_FIND_BAR_RESULT_CHANNEL = "pult-desktop:find-bar:result";
export const PULT_DESKTOP_FIND_BAR_ACTIVATE_CHANNEL =
  "pult-desktop:find-bar:activate";

export const findBarQueryRequestSchema = z
  .object({
    text: z.string().max(PULT_DESKTOP_MAX_FIND_TEXT_LENGTH),
  })
  .strict();
export type FindBarQueryRequest = z.infer<typeof findBarQueryRequestSchema>;

export const findBarStepRequestSchema = z
  .object({
    forward: z.boolean(),
  })
  .strict();
export type FindBarStepRequest = z.infer<typeof findBarStepRequestSchema>;

export const findBarResultSchema = z
  .object({
    activeMatchOrdinal: z.number().int().nonnegative(),
    matches: z.number().int().nonnegative(),
  })
  .strict();
export type FindBarResult = z.infer<typeof findBarResultSchema>;
