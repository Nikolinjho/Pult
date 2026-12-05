import { createAsyncTtlMemo } from "@pult/async-cache";
import { cliCommand, defineCli, type PultPluginApi } from "@pult/plugin-sdk";
import {
  hostContract,
  serverContract,
  type LocalServer,
  type Stop,
} from "./contract.js";

export default function localServers(pult: PultPluginApi) {
  const reads = createAsyncTtlMemo<string, LocalServer[]>({
    ttlMs: () => 2000,
    maxEntries: 64,
  });
  const host = pult.hosts.experimental_client({ contract: hostContract });
  async function resolve(threadId: string) {
    const thread = await pult.sdk.threads.get({ threadId });
    if (thread.environmentId === null)
      throw new Error("Thread has no workspace.");
    const [environment, terminals] = await Promise.all([
      pult.sdk.environments.get({ environmentId: thread.environmentId }),
      pult.sdk.terminals.list({ scope: { kind: "thread", threadId } }),
    ]);
    if (!environment.path || environment.status !== "ready")
      throw new Error("Workspace is unavailable.");
    return {
      target: { hostId: environment.hostId, timeoutMs: 20000 },
      scope: {
        path: environment.path,
        threadId,
        terminalIds: terminals.sessions.map((session) => session.id),
      },
    };
  }
  async function list({ threadId }: { threadId: string }) {
    return reads.run(threadId, async () => {
      const { scope, target } = await resolve(threadId);
      return host.call("list", scope, target);
    });
  }
  async function stop(input: Stop & { threadId: string }) {
    const { scope, target } = await resolve(input.threadId);
    const result = await host.call(
      "stop",
      {
        ...scope,
        identity: input.identity,
        confirmExternal: input.confirmExternal,
      },
      target,
    );
    reads.clear();
    pult.rpc.experimental_invalidate([`local-servers:${input.threadId}`]);
    return result;
  }
  pult.rpc.register(serverContract, { list, stop });
  const thread = {
    name: "thread-id",
    description: "Thread whose workspace to inspect",
    required: true,
  } as const;
  pult.cli.register(
    defineCli({
      name: "local-servers",
      summary: "Inspect and stop a thread's local TCP servers",
      commands: {
        list: cliCommand({
          summary: "List listeners with their ports and process identities",
          positionals: [thread],
          options: { json: { type: "boolean", description: "Print JSON" } },
          async run({ positionals, options }) {
            const rows = await list({ threadId: positionals["thread-id"] });
            return {
              exitCode: 0,
              stdout: options.json
                ? JSON.stringify(rows) + "\n"
                : rows
                    .map(
                      (row) =>
                        `${row.name} :${row.port}  PID ${row.pid}  ${row.source}  ${row.identity}  ${row.command}\n`,
                    )
                    .join(""),
            };
          },
        }),
        stop: cliCommand({
          summary: "Stop the listener identified in a previous list",
          positionals: [
            thread,
            {
              name: "identity",
              description: "Identity returned by list",
              required: true,
            },
          ],
          options: {
            "confirm-external": {
              type: "boolean",
              description:
                "Allow stopping a process started outside this thread",
            },
          },
          async run({ positionals, options }) {
            await stop({
              threadId: positionals["thread-id"],
              identity: positionals.identity,
              confirmExternal: options["confirm-external"] === true,
            });
            return { exitCode: 0, stdout: "Port released.\n" };
          },
        }),
      },
    }),
  );
}
