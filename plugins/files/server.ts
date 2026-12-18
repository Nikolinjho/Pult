import { cliCommand, defineCli, type PultPluginApi } from "@pult/plugin-sdk";
import { filesContract } from "./contract.js";

export default function files(pult: PultPluginApi) {
  async function tree({ environmentId }: { environmentId: string }) {
    const { hostId, path } = await pult.sdk.environments.get({ environmentId });
    if (!path) return { root: null, entries: [], truncated: false };
    const result = await pult.sdk.files.listPaths({
      hostId,
      path,
      includeFiles: true,
      includeDirectories: true,
      includeHidden: true,
      excludeNames: [".git"],
      limit: 10_000,
    });
    return {
      root: path,
      entries: result.paths.map(({ kind, path }) => ({ kind, path })),
      truncated: result.truncated,
    };
  }
  pult.rpc.register(filesContract, { tree });
  pult.cli.register(
    defineCli({
      name: "tree",
      summary: "Browse the workspace file tree",
      commands: {
        list: cliCommand({
          summary: "List files and folders in a thread environment",
          positionals: [
            {
              name: "environment-id",
              description: "Environment to browse",
              required: true,
            },
          ] as const,
          options: { json: { type: "boolean", description: "Print JSON" } },
          async run({ positionals, options }) {
            const result = await tree({
              environmentId: positionals["environment-id"],
            });
            const lines = result.entries.map(
              (e) => e.path + (e.kind === "directory" ? "/" : ""),
            );
            if (result.truncated)
              lines.push("Only the first 10,000 entries are shown.");
            return {
              exitCode: 0,
              stdout:
                (options.json ? JSON.stringify(result) : lines.join("\n")) +
                "\n",
            };
          },
        }),
      },
    }),
  );
}
