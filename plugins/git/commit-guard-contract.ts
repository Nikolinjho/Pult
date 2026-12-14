import { gitGuardOperationKindSchema } from "@pult/domain";
import { z } from "zod";

export const COMMIT_GUARD_RENDERER_ID = "commit-guard";

export const commitGuardPayloadSchema = z
  .object({
    operation: gitGuardOperationKindSchema,
    command: z.string().min(1),
    defaultBranch: z.string().min(1),
    branchName: z.string().min(1),
    repositoryName: z.string(),
    projectName: z.string().nullable(),
  })
  .strict();
export type CommitGuardPayload = z.infer<typeof commitGuardPayloadSchema>;

export const commitGuardResponseSchema = z
  .object({ choice: z.enum(["branch", "allow", "cancel"]) })
  .strict();
export type CommitGuardResponse = z.infer<typeof commitGuardResponseSchema>;
