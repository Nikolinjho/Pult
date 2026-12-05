import type { PultPluginApi } from "@pult/plugin-sdk";
import { z } from "zod";

export function registerDelegation(pult: PultPluginApi, enabled: () => boolean) {
  const name = "pult_spawn_child_thread";
  pult.agents.registerTool({
    name,
    description:
      "Start a child thread for a delegated task in this thread’s workspace. The child inherits execution defaults from the parent and reports its result back to this thread.",
    instructions:
      "When the user authorizes delegation, use pult_spawn_child_thread for each subagent. Pass a self-contained prompt with its task and relevant context. Refer to the returned @thread link when reporting progress. The parent receives completion and blocker notifications automatically. Use pult thread tell to steer the child.",
    presentation: {
      label: { pending: "Starting subagent", completed: "Started subagent" },
      icon: { glyph: "GitBranch" },
    },
    parameters: z
      .object({
        prompt: z.string().trim().min(1),
        title: z.string().trim().min(1).optional(),
      })
      .strict(),
    async execute({ prompt, title }, ctx) {
      const parent = await pult.sdk.threads.get({ threadId: ctx.threadId });
      if (!parent.environmentId)
        throw new Error("Parent thread has no workspace");
      ctx.signal.throwIfAborted();
      const child = await pult.sdk.threads.spawn({
        projectId: ctx.projectId,
        parentThreadId: ctx.threadId,
        senderThreadId: ctx.threadId,
        parentNotifications: "auto",
        environment: { type: "reuse", environmentId: parent.environmentId },
        prompt,
        ...(title === undefined ? {} : { title }),
      });
      return `Started subagent @thread:${child.id}`;
    },
  });
  pult.agents.configure((context) => ({
    tools: context.provider.id === "codex" && enabled() ? [name] : [],
    skills: ["codex-provider"],
  }));
}
