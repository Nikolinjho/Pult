import { z } from "zod/mini";

export const limitReachedChannel = "limit-reached";
export const limitRetryChannel = "limit-retry";

const id = z.number().check(z.int(), z.positive());
const timestamp = z.number().check(z.int(), z.nonnegative());

export const limitNotificationSchema = z.strictObject({
  id,
  providerId: z.string(),
  windowLabel: z.nullable(z.string()),
  usedPercent: z.nullable(z.number()),
  resetsAt: z.nullable(timestamp),
  retryAt: z.nullable(timestamp),
  blocked: z.boolean(),
});

export const limitRetrySchema = z.strictObject({
  id,
  retryAt: z.nullable(timestamp),
});
export type LimitNotification = z.infer<typeof limitNotificationSchema>;
