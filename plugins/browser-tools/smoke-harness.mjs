import { createFakePluginHost } from "@pult/plugin-sdk/testing";
import { experimental_createHostEntryHarness } from "@pult/plugin-sdk/testing/host";
import { createNodeBbSdk } from "../../packages/sdk/src/node.ts";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export async function createSmokeHarness(threadId, built) {
  const isolated = built
    ? await mkdtemp(join(tmpdir(), "pult-browser-tools-host-"))
    : null;
  if (isolated)
    await cp(new URL("./dist/", import.meta.url), isolated, {
      recursive: true,
    });
  const { default: plugin } = await import(
    built ? "./dist/server.js" : "./server.ts"
  );
  const { default: entry } = await import(
    isolated ? pathToFileURL(join(isolated, "host.js")).href : "./host.ts"
  );
  const sdk = createNodeBbSdk();
  const worker = experimental_createHostEntryHarness(entry);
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
  await plugin(fake.bb);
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
      if (isolated) await rm(isolated, { recursive: true, force: true });
    },
  };
}
