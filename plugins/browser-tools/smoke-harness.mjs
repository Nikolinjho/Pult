import { createFakePluginHost } from "@pult/plugin-sdk/testing";
import { experimental_createHostEntryHarness } from "@pult/plugin-sdk/testing/host";
import { createNodePultSdk } from "../../packages/sdk/src/node.ts";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function createBuiltWorker(dataDir) {
  const { PluginHostManager } =
    await import("../../apps/host-daemon/src/plugin-host-manager.ts");
  const bytes = await readFile(new URL("./dist/host.js", import.meta.url));
  const artifact = {
    digest: createHash("sha256").update(bytes).digest("hex"),
    byteLength: bytes.length,
  };
  const manager = new PluginHostManager({
    dataDir,
    logger: { debug() {}, info() {}, warn() {} },
    fetchArtifact: async () =>
      (async function* () {
        yield bytes;
      })(),
  });
  return {
    async experimental_call(method, input, { signal } = {}) {
      const command = {
        type: "plugin.host.call",
        contributedEnv: [],
        pluginId: "pult--browser-tools",
        generation: "native-smoke",
        artifact,
        callId: randomUUID(),
        method,
        input,
        timeoutMs: 45000,
      };
      const cancel = () =>
        manager.cancel({
          type: "plugin.host.cancel",
          pluginId: command.pluginId,
          generation: command.generation,
          callId: command.callId,
        });
      signal?.addEventListener("abort", cancel, { once: true });
      try {
        if (signal?.aborted) throw new Error("Host call cancelled");
        return (await manager.call(command)).output;
      } finally {
        signal?.removeEventListener("abort", cancel);
      }
    },
    experimental_dispose: () => manager.shutdown(),
  };
}

export async function createSmokeHarness(threadId, built) {
  const isolated = await mkdtemp(join(tmpdir(), "pult-browser-tools-host-"));
  await mkdir(join(isolated, "temp"));
  await mkdir(join(isolated, "data"));
  const { default: plugin } = await import(
    built ? "./dist/server.js" : "./server.ts"
  );
  const sdk = createNodePultSdk();
  const worker = built
    ? await createBuiltWorker(isolated)
    : experimental_createHostEntryHarness((await import("./host.ts")).default, {
        experimental_paths: {
          dataDir: join(isolated, "data"),
          tempDir: join(isolated, "temp"),
        },
      });
  const fake = createFakePluginHost({
    pluginId: "pult--browser-tools",
    agentSkillIds: ["browser-tools"],
    experimental_callHostRpc: ({ method, input, signal }) =>
      worker.experimental_call(method, input, { signal }),
  });
  for (const [area, methods] of [
    ["threads", ["get"]],
    ["environments", ["get"]],
    [
      "experimental_desktopBrowsers",
      [
        "listInstances",
        "listTabs",
        "acquireControl",
        "openConnection",
        "releaseControl",
        "subscribe",
      ],
    ],
  ]) {
    for (const method of methods)
      fake.harness.sdk.stub(`${area}.${method}`, (...args) =>
        sdk[area][method](...args),
      );
  }
  await plugin(fake.pult);
  return {
    async cli(argv) {
      const result = await fake.harness.behavior.runCli(argv, { threadId });
      if (result.exitCode !== 0)
        throw new Error(result.stderr || "Plugin CLI failed");
      return JSON.parse(result.stdout);
    },
    async tool(name, input) {
      const result = await fake.harness.behavior.callAgentTool(name, input, {
        threadId,
      });
      if (typeof result === "string") return JSON.parse(result);
      throw new Error(`Agent tool ${name} failed`);
    },
    async close() {
      await fake.harness.lifecycle.dispose();
      await worker.experimental_dispose();
      await rm(isolated, { recursive: true, force: true });
    },
  };
}
