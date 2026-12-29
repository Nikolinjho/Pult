import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CLI_RUNTIME_ENV_NAME } from "@pult/config/cli-command";
import { runOnSupportedNode } from "../node-runtime.js";

const ENTRY_SOURCE = `
import { writeFileSync } from "node:fs";
writeFileSync(
  process.env.FIXTURE_OUTPUT,
  JSON.stringify({
    args: process.argv.slice(2),
    electronRunAsNode: process.env.ELECTRON_RUN_AS_NODE,
  }),
);
if (process.argv[2] === "terminate") process.kill(process.pid, "SIGTERM");
else process.exit(7);
`;

describe("runOnSupportedNode", () => {
  let directory: string;
  let entryPath: string;
  let outputPath: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "pult-node-runtime-"));
    entryPath = join(directory, "entry.mjs");
    outputPath = join(directory, "output.json");
    await writeFile(entryPath, ENTRY_SOURCE);
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  function run(options: {
    nodeVersion: string;
    runtimePath?: string;
    args?: string[];
  }) {
    return runOnSupportedNode({
      args: options.args ?? ["browser", "tabs", "--json"],
      entryPath,
      env: {
        ...process.env,
        FIXTURE_OUTPUT: outputPath,
        [CLI_RUNTIME_ENV_NAME]: options.runtimePath,
      },
      nodeVersion: options.nodeVersion,
    });
  }

  it.each(["18.20.0", "20.11.1", "22.18.9"])(
    "runs the command on the Pult runtime when the shell has Node %s",
    async (nodeVersion) => {
      await expect(
        run({ nodeVersion, runtimePath: process.execPath }),
      ).resolves.toEqual({ exitCode: 7, signal: null });
      expect(JSON.parse(await readFile(outputPath, "utf8"))).toEqual({
        args: ["browser", "tabs", "--json"],
        electronRunAsNode: "1",
      });
    },
  );

  it.each(["22.19.0", "24.0.0", "26.1.0"])(
    "stays on Node %s",
    async (nodeVersion) => {
      await expect(
        run({ nodeVersion, runtimePath: process.execPath }),
      ).resolves.toBeNull();
      await expect(readFile(outputPath, "utf8")).rejects.toThrow();
    },
  );

  it("stays on the shell Node when Pult named no runtime", async () => {
    await expect(run({ nodeVersion: "20.11.1" })).resolves.toBeNull();
  });

  it("stays on the shell Node when the runtime is gone", async () => {
    await expect(
      run({
        nodeVersion: "20.11.1",
        runtimePath: join(directory, "removed", "node"),
      }),
    ).resolves.toBeNull();
  });

  it.skipIf(process.platform === "win32")(
    "reports the signal that ended the command",
    async () => {
      await expect(
        run({
          nodeVersion: "20.11.1",
          runtimePath: process.execPath,
          args: ["terminate"],
        }),
      ).resolves.toEqual({ exitCode: null, signal: "SIGTERM" });
    },
  );
});
