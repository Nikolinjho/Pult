import {
  pluginApplyUpdateRequestSchema,
  pluginUpdateCheckRequestSchema,
} from "@pult/server-contract";
import type { PluginService } from "../services/plugins/plugin-service.js";
import { prefersRespondAsync } from "./plugin-install-jobs.js";
import type { Hono } from "hono";
import type { PluginUpdateJobs } from "../services/plugins/plugin-update-jobs.js";

export function registerPluginUpdateRoutes(
  app: Hono,
  plugins: PluginService,
  updateJobs: PluginUpdateJobs,
): void {
  app.get("/plugins/update-jobs", (context) =>
    context.json({ jobs: updateJobs.list() }),
  );
  app.get("/plugins/update-jobs/:jobId", (context) => {
    const job = updateJobs.get(context.req.param("jobId"));
    if (job === undefined) {
      return context.json(
        { error: "unknown update job; the server may have restarted" },
        404,
      );
    }
    return context.json({ job });
  });

  app.post("/plugins/updates/check", async (context) => {
    const json: unknown = await context.req.json().catch(() => null);
    const body = pluginUpdateCheckRequestSchema.safeParse(json);
    if (!body.success) {
      return context.json({ error: 'expected { "id"?: string }' }, 400);
    }
    try {
      const results = await plugins.checkForUpdates(body.data.id);
      return context.json({ results });
    } catch (error) {
      return context.json(
        { error: error instanceof Error ? error.message : String(error) },
        422,
      );
    }
  });

  app.get("/plugins/updates", (context) => {
    try {
      return context.json({ results: plugins.listUpdateResults() });
    } catch (error) {
      return context.json(
        { error: error instanceof Error ? error.message : String(error) },
        422,
      );
    }
  });

  app.post("/plugins/:id/update", async (context) => {
    const json: unknown = await context.req.json().catch(() => null);
    const body = pluginApplyUpdateRequestSchema.safeParse(json);
    if (!body.success) {
      return context.json(
        { error: 'expected { "range"?: string, "expectedVersion"?: string }' },
        400,
      );
    }
    const pluginId = context.req.param("id");
    const job = updateJobs.start({
      pluginId,
      displayName: plugins.getDisplayName(pluginId),
      run: async () => {
        const outcome = await plugins.applyUpdate(pluginId, body.data);
        if (!outcome.ok) throw new Error(outcome.error);
        return outcome.result;
      },
    });
    if (prefersRespondAsync(context)) return context.json({ job }, 202);
    const settled = (await updateJobs.settled(job.id)) ?? job;
    return settled.state === "completed"
      ? context.json(settled.result)
      : context.json(
          {
            error:
              settled.state === "failed"
                ? settled.error
                : "update did not complete",
          },
          422,
        );
  });
}
