import { z } from "zod";

export const PULT_DESKTOP_MAX_FIND_TEXT_LENGTH = 1024;
export const PULT_DESKTOP_MAX_FIND_TOP_OFFSET = 400;

export const pultDesktopWindowFindRequestSchema = z
  .object({
    topOffset: z.number().int().min(0).max(PULT_DESKTOP_MAX_FIND_TOP_OFFSET),
  })
  .strict();
export type PultDesktopWindowFindRequest = z.infer<
  typeof pultDesktopWindowFindRequestSchema
>;
