import { z } from "zod";

export const gitRepositoryHeadsOutputSchema = z.object({
  repositories: z.array(
    z.object({
      path: z.string().min(1),
      branch: z.string().min(1).nullable(),
      remoteUrls: z.array(z.string().min(1)),
    }),
  ),
});
