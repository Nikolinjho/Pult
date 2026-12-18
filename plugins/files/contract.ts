import { defineRpcContract } from "@pult/plugin-sdk";
import { z } from "zod";

export const filesContract = defineRpcContract({
  tree: {
    input: z.object({ environmentId: z.string().min(1) }).strict(),
    output: z
      .object({
        root: z.string().nullable(),
        entries: z.array(
          z.object({ path: z.string(), kind: z.enum(["directory", "file"]) }),
        ),
        truncated: z.boolean(),
      })
      .strict(),
  },
});
