import { Buffer } from "node:buffer";
import {
  LEGACY_WORKSPACE_DIR,
  WORKSPACE_DIR_CANDIDATES,
  reportLegacyNameUsed,
} from "@pult/config/legacy-names";
import type { ThreadWorkspaceFolder } from "@pult/server-contract";
import type { LoggedWorkSessionDeps } from "../../types.js";
import { ApiError } from "../../errors.js";
import { COMMAND_TIMEOUT_MS } from "../../constants.js";
import { callHostRetryableOnlineRpc } from "../hosts/online-rpc.js";
import { joinHostPathSegments } from "../lib/host-path.js";

export async function readProjectFolderInstructions(
  deps: LoggedWorkSessionDeps,
  args: { hostId: string; folders: readonly ThreadWorkspaceFolder[] },
): Promise<string[]> {
  return (
    await Promise.all(
      args.folders.map(async (folder) => {
        const read = async (relativePath: string) => {
          const filePath = joinHostPathSegments(
            folder.path,
            ...relativePath.split("/"),
          );
          try {
            const result = await callHostRetryableOnlineRpc(deps, {
              hostId: args.hostId,
              timeoutMs: COMMAND_TIMEOUT_MS,
              command: {
                type: "host.read_file",
                path: filePath,
                rootPath: folder.path,
                followRootSymlink: true,
              },
            });
            if (!("content" in result)) return null;
            const text = (
              result.contentEncoding === "utf8"
                ? result.content
                : Buffer.from(result.content, "base64").toString("utf8")
            ).trim();
            return { filePath, text };
          } catch (error) {
            if (
              !(
                error instanceof ApiError &&
                ["file_not_found", "path_not_found", "not_found"].includes(
                  error.body.code,
                )
              )
            ) {
              deps.logger.warn(
                { err: error, filePath },
                "Could not read additional project instructions",
              );
            }
            return null;
          }
        };
        const readWorkspace = async () => {
          for (const directory of WORKSPACE_DIR_CANDIDATES) {
            const file = await read(`${directory}/AGENTS.md`);
            if (file !== null) {
              if (directory === LEGACY_WORKSPACE_DIR)
                reportLegacyNameUsed(`${directory}/AGENTS.md`);
              return file;
            }
          }
          return null;
        };
        const instructions = await Promise.all([
          read("AGENTS.md"),
          readWorkspace(),
        ]);
        return [
          `The conversation now includes project "${folder.name}" at ${folder.path}. Use this project's instructions when working on it; read its AGENTS.md and relevant referenced rules before changing or reviewing code.`,
          ...instructions.flatMap((file) =>
            file?.text
              ? [
                  `Project instructions from ${file.filePath} (apply to files in ${folder.path}):\n${file.text}`,
                ]
              : [],
          ),
        ];
      }),
    )
  ).flat();
}
