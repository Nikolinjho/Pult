import { z } from "zod";

export const RETRY_CONFIRMATION_RENDERER_ID = "rate-limit-confirmation";
export const retryConfirmationPayloadSchema = z.object({
  usedTokens: z.number().nonnegative(),
});
export const retryConfirmationSchema = z.object({
  confirm: z.boolean(),
});
