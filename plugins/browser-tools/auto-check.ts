import {
  experimental_PluginRpcRefusal,
  experimental_PultHttpError,
  type PluginAgentConfigurationContext,
  type PultPluginApi,
} from "@pult/plugin-sdk";
import { z } from "zod";
import type { AutoCheckProject, AutoCheckView } from "./contracts.js";

const storageKey = "auto-check";
const pageSize = 500;
const maxUrlLength = 2000;
const projectSchema = z.object({
  enabledAt: z.number().int().nullable(),
  url: z.string().max(maxUrlLength).nullable(),
});
type StoredProject = z.infer<typeof projectSchema>;
const storedSchema = z.object({ projects: z.record(z.string(), z.unknown()) });

export function parseCheckUrl(value: string): string | null {
  const text = value.trim();
  if (text === "") return null;
  const refuse = (message: string) =>
    new experimental_PluginRpcRefusal({ code: "invalid", message });
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw refuse("Page address must be a full http or https address");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw refuse("Page address must be a full http or https address");
  if (url.username || url.password)
    throw refuse("Page address must not contain a user name or password");
  if (url.href.length > maxUrlLength)
    throw refuse(`Page address must be at most ${maxUrlLength} characters`);
  return url.href;
}

export function renderAutoCheckInstructions({
  url,
  hostId,
  threadId,
}: {
  url: string | null;
  hostId: string;
  threadId: string;
}): string {
  const address =
    url === null
      ? "Take the page address from the task or from an application that already runs. If you find no address, the interface is not checked: go to step 7."
      : `The page address is ${JSON.stringify(url)}. If your change is on a different page of the same site, open that page.`;
  return `# Interface check

The user turned on the automatic interface check for this project. Do the check in each turn in which you changed the visible interface. Start it after your last edit and complete it before your final reply.

1. ${address}
2. Call \`browser_tabs\`. If no tab shows the page, open one with these commands. The first command gives the values of \`--instance\` and \`--generation\`.

   \`\`\`sh
   pult browser instances --host ${hostId} --json
   pult browser create --host ${hostId} --instance <instanceId> --generation <generation> --thread ${threadId} --url <address> --json
   \`\`\`

3. Call \`browser_snapshot\`. Then call \`browser_errors\` with that \`snapshotId\` and \`reload\` set to \`true\`.
4. Save an image of the page and look at the image. Use a new file name for each image.

   \`\`\`sh
   pult browser capture <tabId> --host ${hostId} --instance <instanceId> --generation <generation> --thread ${threadId} --output "$PULT_THREAD_STORAGE/interface-1.jpg"
   \`\`\`

5. Compare the layout, the text and the changed state with the task. A page can look wrong and have no errors. Make sure that the page contains your change. The running application can use a different checkout of the project.
6. Fix each defect that your change caused. Then do steps 3 to 5 again. Make a maximum of two attempts for each cause. After the second unsuccessful attempt, stop and report the cause.
7. In the final reply, show the last image as \`![Page after the change](<absolute path of the image>)\`. Keep the image file, because the reply reads it. List the defects that you fixed, the defects that remain, and the states that you did not check. If you did not check the interface, say so and give the reason.

The user starts the application. If the page does not open or does not contain your change, leave the servers as they are and go to step 7. Do not start a server for this check.

Only read the page during this check. Do not submit forms, and do not change data on the site. If your change is visible only after such an action, report that state as not checked.

This check is an addition to the tests of the project. Run the tests that the task requires.`;
}

export interface AutoCheck {
  get(projectId: string): Promise<AutoCheckProject>;
  list(): Promise<{ projects: AutoCheckView[] }>;
  set(input: {
    projectId: string;
    enabled?: boolean;
    url?: string;
  }): Promise<AutoCheckProject>;
  instructions(context: PluginAgentConfigurationContext): string | undefined;
}

export async function createAutoCheck(pult: PultPluginApi): Promise<AutoCheck> {
  const projects = new Map<string, StoredProject>();
  const earlierThreads = new Map<string, ReadonlySet<string>>();
  const stored = storedSchema.safeParse(
    await pult.storage.kv.get<unknown>(storageKey),
  );
  if (stored.success)
    for (const [projectId, value] of Object.entries(stored.data.projects)) {
      const project = projectSchema.safeParse(value);
      if (project.success) projects.set(projectId, project.data);
    }
  let writes = Promise.resolve();

  const view = (projectId: string): AutoCheckProject => {
    const project = projects.get(projectId);
    return {
      projectId,
      enabled: project !== undefined && project.enabledAt !== null,
      url: project?.url ?? null,
    };
  };

  async function requireProject(projectId: string): Promise<void> {
    try {
      await pult.sdk.projects.get({ projectId });
    } catch (error) {
      if (error instanceof experimental_PultHttpError && error.status === 404)
        throw new experimental_PluginRpcRefusal({
          code: "not_found",
          message: `Project ${projectId} not found`,
        });
      throw error;
    }
  }

  async function threadsBefore(
    projectId: string,
    enabledAt: number,
    signal?: AbortSignal,
  ): Promise<ReadonlySet<string>> {
    const ids = new Set<string>();
    for (let offset = 0; ; offset += pageSize) {
      const page = await pult.sdk.threads.list({
        projectId,
        includeHidden: true,
        limit: pageSize,
        offset,
        ...(signal === undefined ? {} : { signal }),
      });
      for (const thread of page)
        if (thread.createdAt < enabledAt) ids.add(thread.id);
      if (page.length < pageSize) return ids;
    }
  }

  function serialize<T>(action: () => Promise<T>): Promise<T> {
    const work = writes.then(action);
    writes = work.then(
      () => {},
      () => {},
    );
    return work;
  }

  pult.background.service("auto-check-threads", {
    async start(signal) {
      let failure: unknown = null;
      for (const [projectId, { enabledAt }] of [...projects]) {
        if (enabledAt === null || earlierThreads.has(projectId)) continue;
        try {
          const threads = await threadsBefore(projectId, enabledAt, signal);
          if (projects.get(projectId)?.enabledAt === enabledAt)
            earlierThreads.set(projectId, threads);
        } catch (error) {
          if (signal.aborted) return;
          if (
            error instanceof experimental_PultHttpError &&
            error.status === 404
          )
            continue;
          failure = error;
          pult.log.warn(
            `Interface check is paused for project ${projectId}: its threads could not be read.`,
          );
        }
      }
      if (failure !== null) throw failure;
    },
  });

  return {
    async get(projectId) {
      await requireProject(projectId);
      return view(projectId);
    },
    async list() {
      const known = await pult.sdk.projects.list({ includePersonal: true });
      return {
        projects: known.map((project) => ({
          ...view(project.id),
          name: project.name,
        })),
      };
    },
    set({ projectId, enabled, url }) {
      return serialize(async () => {
        const nextUrl = url === undefined ? undefined : parseCheckUrl(url);
        await requireProject(projectId);
        const current = projects.get(projectId) ?? {
          enabledAt: null,
          url: null,
        };
        const turnOn = enabled === true && current.enabledAt === null;
        const enabledAt = turnOn
          ? Date.now()
          : enabled === false
            ? null
            : current.enabledAt;
        const threads =
          turnOn && enabledAt !== null
            ? await threadsBefore(projectId, enabledAt)
            : null;
        const next = {
          enabledAt,
          url: nextUrl === undefined ? current.url : nextUrl,
        };
        await pult.storage.kv.set(storageKey, {
          projects: Object.fromEntries([...projects, [projectId, next]]),
        });
        projects.set(projectId, next);
        if (enabledAt === null) earlierThreads.delete(projectId);
        else if (threads !== null) earlierThreads.set(projectId, threads);
        return view(projectId);
      });
    },
    instructions({ thread, project, host, origin }) {
      const setting = projects.get(project.id);
      const earlier = earlierThreads.get(project.id);
      if (
        setting === undefined ||
        setting.enabledAt === null ||
        earlier === undefined ||
        earlier.has(thread.id) ||
        origin.pluginId === "side-chat"
      )
        return undefined;
      return renderAutoCheckInstructions({
        url: setting.url,
        hostId: host.id,
        threadId: thread.id,
      });
    },
  };
}
