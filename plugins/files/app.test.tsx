// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderSlot } from "@pult/plugin-sdk/testing/app";
import { afterEach, expect, it } from "vitest";
import { FilesTab } from "./app.js";
import { filesContract } from "./contract.js";

afterEach(cleanup);

it("открывает файл из вложенной папки в окружении треда и фильтрует дерево", async () => {
  const view = renderSlot(
    { component: FilesTab },
    { threadId: "thr-a", environment: { id: "env-a" } },
    {
      pluginId: "pult--files",
      experimental_rpcContract: filesContract,
      uiPreferences: { "appearance.language": "ru" },
      rpc: {
        tree: () => ({
          root: "/work/demo",
          truncated: false,
          entries: [
            { path: "src/total.ts", kind: "file" as const },
            { path: "notes.md", kind: "file" as const },
          ],
        }),
      },
    },
  );
  fireEvent.click(await screen.findByText("src"));
  fireEvent.click(screen.getByText("total.ts"));
  expect(view.navigateCalls).toContainEqual({
    method: "experimental_openFilePreview",
    options: {
      target: {
        kind: "workspace",
        environmentId: "env-a",
        path: "src/total.ts",
      },
      location: null,
    },
  });
  fireEvent.change(screen.getByLabelText("Поиск файлов"), {
    target: { value: "total" },
  });
  expect(screen.queryByText("notes.md")).toBeNull();
  expect(screen.getByText("total.ts")).toBeTruthy();
});

it("показывает подсказку и не читает диск, если у треда ещё нет рабочего окружения", () => {
  const view = renderSlot(
    { component: FilesTab },
    { threadId: "thr-b", environment: null },
    { pluginId: "pult--files" },
  );
  expect(screen.getByRole("status").textContent).toContain(
    "no workspace folder",
  );
  expect(view.rpcCalls).toHaveLength(0);
});
