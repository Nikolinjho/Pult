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
  expect(
    screen
      .getByRole("button", { name: "Обновить дерево файлов" })
      .querySelector("[data-icon]")
      ?.getAttribute("data-icon"),
  ).toBe("RotateCcw");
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

it("отключает жест на время поиска и не сохраняет его глубину после очистки", async () => {
  const view = renderSlot(
    { component: FilesTab },
    { threadId: "thr-c", environment: { id: "env-c" } },
    {
      pluginId: "pult--files",
      experimental_rpcContract: filesContract,
      uiPreferences: { "appearance.language": "ru" },
      rpc: {
        tree: () => ({
          root: "/work/sample",
          truncated: false,
          entries: [{ path: "ink/pad/leaf.txt", kind: "file" as const }],
        }),
      },
    },
  );
  const root = await screen.findByRole("treeitem", { name: "ink" });
  const search = screen.getByLabelText("Поиск файлов");
  fireEvent.click(screen.getByText("ink"));
  fireEvent.keyDown(root, { key: "ArrowRight", shiftKey: true });
  expect(screen.getByRole("status").textContent).toBe("Глубина · 2");
  fireEvent.change(search, { target: { value: "leaf" } });
  expect(root.querySelector("[data-depth-handle]")).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.getByText("leaf.txt")).toBeTruthy();
  fireEvent.keyDown(root, { key: "ArrowLeft", shiftKey: true });
  expect(screen.queryByRole("status")).toBeNull();
  expect(root.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText("leaf.txt")).toBeNull();
  fireEvent.change(search, { target: { value: "leaf.txt" } });
  expect(screen.getByText("leaf.txt")).toBeTruthy();
  fireEvent.change(search, { target: { value: "" } });
  expect(root.getAttribute("aria-expanded")).toBe("true");
  expect(screen.queryByText("leaf.txt")).toBeNull();
  expect(root.querySelector("[data-depth-handle]")).toBeTruthy();
  expect(view.navigateCalls).toHaveLength(0);
});

it("не оставляет пустое дерево в порядке Tab и сохраняет раскрытые папки после поиска", async () => {
  const view = renderSlot(
    { component: FilesTab },
    { threadId: "thr-d", environment: { id: "env-d" } },
    {
      pluginId: "pult--files",
      experimental_rpcContract: filesContract,
      uiPreferences: { "appearance.language": "en" },
      rpc: {
        tree: () => ({
          root: "/work/sample",
          truncated: false,
          entries: [{ path: "ink/leaf.txt", kind: "file" as const }],
        }),
      },
    },
  );
  expect(view.queryByRole("tree")).toBeNull();
  fireEvent.click(await view.findByText("ink"));
  const search = view.getByRole("searchbox", { name: "Search files" });
  fireEvent.change(search, { target: { value: "absent" } });
  expect(view.getByRole("status").textContent).toContain("clear the search");
  expect(view.queryByRole("tree")).toBeNull();
  fireEvent.change(search, { target: { value: "" } });
  expect(view.getByText("leaf.txt")).toBeTruthy();
});
