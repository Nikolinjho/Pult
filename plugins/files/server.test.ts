import { createFakePluginHost } from "@pult/plugin-sdk/testing";
import { expect, it, vi } from "vitest";
import files from "./server.js";

it("вкладка и CLI читают файлы с машины рабочего окружения", async () => {
  const listPaths = vi.fn(() => ({
    paths: [{ path: "src/item.ts", kind: "file" }],
    truncated: false,
  }));
  const { pult, harness } = createFakePluginHost({
    pluginId: "pult--files",
    sdk: {
      environments: { get: () => ({ hostId: "remote", path: "/work/demo" }) },
      files: { listPaths },
    },
  });
  files(pult);
  const tree = await harness.callRpc("tree", { environmentId: "env-a" });
  expect(listPaths).toHaveBeenCalledWith(
    expect.objectContaining({
      hostId: "remote",
      path: "/work/demo",
      includeFiles: true,
      includeDirectories: true,
      excludeNames: [".git"],
    }),
  );
  const result = await harness.runCli(["list", "env-a", "--json"]);
  expect(JSON.parse(result.stdout ?? "")).toEqual(tree);
});

it("не пытается читать файлы вне рабочей папки при отсутствии пути", async () => {
  const listPaths = vi.fn();
  const { pult, harness } = createFakePluginHost({
    pluginId: "pult--files",
    sdk: {
      environments: { get: () => ({ hostId: "remote", path: null }) },
      files: { listPaths },
    },
  });
  files(pult);
  expect(await harness.callRpc("tree", { environmentId: "env-b" })).toEqual({
    root: null,
    entries: [],
    truncated: false,
  });
  expect(listPaths).not.toHaveBeenCalled();
});
