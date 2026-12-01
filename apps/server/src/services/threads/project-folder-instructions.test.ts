import { expect, it } from "vitest";
import { LEGACY_WORKSPACE_DIR } from "@pult/config/legacy-names";
import { withTestHarness } from "../../../test/helpers/test-app.js";
import { seedHostSession } from "../../../test/helpers/seed.js";
import { registerHostRpcResponder } from "../../../test/helpers/host-rpc.js";
import { readProjectFolderInstructions } from "./project-folder-instructions.js";

it.each([
  {
    name: "предпочитает текущий каталог",
    canonical: "Текущие правила",
    expected: "Текущие правила",
    readLegacy: false,
  },
  {
    name: "читает прежний каталог при отсутствии текущего",
    canonical: null,
    expected: "Прежние правила",
    readLegacy: true,
  },
  {
    name: "не заменяет пустой текущий файл прежними правилами",
    canonical: "",
    expected: null,
    readLegacy: false,
  },
])(
  "инструкции дополнительного проекта: $name",
  async ({ canonical, expected, readLegacy }) => {
    await withTestHarness(async (harness) => {
      const { host, session } = seedHostSession(harness.deps);
      const files = new Map([
        ["/work/velora/AGENTS.md", "Корневые правила"],
        [`/work/velora/${LEGACY_WORKSPACE_DIR}/AGENTS.md`, "Прежние правила"],
      ]);
      if (canonical !== null)
        files.set("/work/velora/.pult/AGENTS.md", canonical);
      const responder = registerHostRpcResponder(harness, {
        hostId: host.id,
        sessionId: session.id,
        handle: ({ command }) => {
          if (command.type !== "host.read_file")
            throw new Error("Unexpected command");
          const content = files.get(command.path);
          if (content === undefined)
            return {
              ok: false,
              errorCode: "file_not_found",
              errorMessage: "Missing file",
            };
          return {
            ok: true,
            result: {
              path: command.path,
              content,
              contentEncoding: "utf8",
              sizeBytes: content.length,
              sha256: "test",
            },
          };
        },
      });
      const instructions = await readProjectFolderInstructions(harness.deps, {
        hostId: host.id,
        folders: [
          {
            id: "folder-velora",
            kind: "checkout",
            projectId: "project-velora",
            name: "velora",
            path: "/work/velora",
            hostId: host.id,
            branchName: null,
          },
        ],
      });
      expect(instructions.join("\n")).toContain("Корневые правила");
      if (expected !== null)
        expect(instructions.join("\n")).toContain(expected);
      if (!readLegacy)
        expect(instructions.join("\n")).not.toContain("Прежние правила");
      expect(
        responder.requests.some(
          ({ command }) =>
            command.type === "host.read_file" &&
            command.path === `/work/velora/${LEGACY_WORKSPACE_DIR}/AGENTS.md`,
        ),
      ).toBe(readLegacy);
    });
  },
);
