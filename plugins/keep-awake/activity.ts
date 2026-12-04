import { z } from "zod";

export const activitySchema = z.array(
  z.object({
    hostId: z.string(),
    name: z.string(),
    sleep: z.enum([
      "prevented",
      "allowed",
      "unsupported",
      "offline",
      "unknown",
    ]),
    threads: z
      .array(z.object({ id: z.string(), title: z.string() }))
      .nullable(),
  }),
);

export type KeepAwakeHostActivity = z.infer<typeof activitySchema>[number];
export const ACTIVITY_CHANGED = "activity-changed";
