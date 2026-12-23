import { defineRpcContract } from "@pult/plugin-sdk";
import { z } from "zod";

export const concurrencyLimitHostContract = defineRpcContract({
  getCapacity: {
    input: z.null(),
    output: z
      .object({
        availableParallelism: z.number().int().positive(),
        totalMemoryBytes: z.number().int().positive(),
      })
      .strict(),
  },
});

export const pushSlotClaimSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("granted") }).strict(),
  z
    .object({
      status: z.literal("waiting"),
      ahead: z.number().int().nonnegative(),
      running: z.array(z.string()),
    })
    .strict(),
]);
