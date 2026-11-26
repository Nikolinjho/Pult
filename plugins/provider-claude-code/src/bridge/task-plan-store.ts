import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { ClaudeTaskPlanState } from "../plan-fold.js";

const storedTaskSchema = z.object({
  id: z.string(),
  subject: z.string().trim(),
  activeForm: z.string().trim().nullish(),
  status: z.enum(["pending", "in_progress", "completed"]),
});

export async function readClaudeTaskPlan(
  configDirectory: string,
  taskListId: string,
): Promise<ClaudeTaskPlanState | null> {
  if (
    !taskListId ||
    /[/\\]/u.test(taskListId) ||
    [".", ".."].includes(taskListId)
  ) {
    return null;
  }
  const directory = join(configDirectory, "tasks", taskListId);
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    const files = entries
      .filter((entry) => entry.isFile() && /^\d+\.json$/u.test(entry.name))
      .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
    const plan: ClaudeTaskPlanState = new Map();
    for (const file of files) {
      const contents = await readFile(join(directory, file.name), "utf8");
      const task = storedTaskSchema.parse(JSON.parse(contents));
      if (file.name !== `${task.id}.json`) return null;
      plan.set(task.id, { ...task, activeForm: task.activeForm || null });
    }
    return plan;
  } catch {
    return null;
  }
}
