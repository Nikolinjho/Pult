import { defineRpcContract } from "@pult/plugin-sdk";
import { z } from "zod";

const thread = z.object({ threadId: z.string().min(1) }).strict();
const scope = thread.extend({
  path: z.string().min(1),
  terminalIds: z.array(z.string()),
});
const listener = z
  .object({
    pid: z.number().int().positive(),
    port: z.number().int().min(1).max(65535),
    name: z.string().min(1),
    command: z.string(),
    startedAt: z.number().int().nullable(),
    identity: z.string().regex(/^[0-9a-f]{64}$/),
    source: z.enum(["thread", "workspace"]),
  })
  .strict();

export type LocalServer = z.infer<typeof listener>;
export type Scope = z.infer<typeof scope>;
const stop = z
  .object({ identity: listener.shape.identity, confirmExternal: z.boolean() })
  .strict();
export type Stop = z.infer<typeof stop>;
const listed = z.array(listener);
const stopped = z.object({ stopped: z.literal(true) }).strict();
export const serverContract = defineRpcContract({
  list: {
    input: thread,
    output: listed,
    tags: ({ threadId }) => [`local-servers:${threadId}`],
  },
  stop: { input: thread.extend(stop.shape), output: stopped },
});
export const hostContract = defineRpcContract({
  list: { input: scope, output: listed },
  stop: { input: scope.extend(stop.shape), output: stopped },
});
