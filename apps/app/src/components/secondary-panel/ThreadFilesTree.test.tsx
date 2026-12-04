// @vitest-environment jsdom

import { useContext, useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { sdk } from "@/lib/sdk";
import { ThreadFilesTreeProvider } from "./ThreadFilesTree";
import { ThreadFilesContentContext } from "./thread-info-registration";
import {
  FilePreviewBackProvider,
  FilePreviewTreeBackButton,
} from "./FilePreviewBackProvider";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Files({
  path,
  showTree,
}: {
  path: string | null;
  showTree: () => void;
}) {
  const tree = useContext(ThreadFilesContentContext);
  return path ? (
    <FilePreviewBackProvider
      activeTabId={path}
      tabs={[]}
      onShowFiles={showTree}
    >
      <FilePreviewTreeBackButton />
      <p>{path}</p>
    </FilePreviewBackProvider>
  ) : (
    tree
  );
}

it("загружает раскрытую папку по запросу и сохраняет её при возврате из файла", async () => {
  const directory = vi
    .spyOn(sdk.hosts, "directory")
    .mockImplementation(async ({ path }) => {
      const folder = path ?? "";
      return {
        directory: folder,
        parent: null,
        roots: [],
        entries:
          folder === "/box"
            ? [{ name: "notes", path: "/box/notes", kind: "directory" }]
            : [{ name: "draft.md", path: "/box/notes/draft.md", kind: "file" }],
      };
    });
  const client = new QueryClient();
  function Panel() {
    const [path, setPath] = useState<string | null>(null);
    return (
      <ThreadFilesTreeProvider hostId="machine" root="/box" openFile={setPath}>
        <Files path={path} showTree={() => setPath(null)} />
      </ThreadFilesTreeProvider>
    );
  }
  render(
    <QueryClientProvider client={client}>
      <Panel />
    </QueryClientProvider>,
  );
  const folder = await screen.findByRole("button", { name: "notes" });
  expect(directory).toHaveBeenCalledTimes(1);
  fireEvent.click(folder);
  fireEvent.click(await screen.findByRole("button", { name: "draft.md" }));
  expect(screen.getByText("notes/draft.md")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Back to files" }));
  expect(
    screen.getByRole("button", { name: "notes" }).getAttribute("aria-expanded"),
  ).toBe("true");
  expect(screen.getByRole("button", { name: "draft.md" })).toBeTruthy();
  expect(directory).toHaveBeenCalledTimes(2);
});

it("показывает dot-файлы подключённого проекта и открывает выбранный по абсолютному пути", async () => {
  vi.spyOn(sdk.threads, "workspaceFolders").mockResolvedValue([
    {
      id: "shelf",
      projectId: "shelf",
      name: "Shelf",
      kind: "checkout",
      hostId: "machine",
      path: "/shelf",
      branchName: null,
    },
  ]);
  const directory = vi
    .spyOn(sdk.hosts, "directory")
    .mockImplementation(async ({ path, includeHidden }) => ({
      directory: path ?? "",
      parent: null,
      roots: [],
      entries:
        path === "/shelf" && includeHidden
          ? [{ kind: "file", name: ".rules", path: "/shelf/.rules" }]
          : [],
    }));
  const openFile = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ThreadFilesTreeProvider
        hostId="machine"
        root="/box"
        openFile={vi.fn()}
        attached={{ threadId: "room", environmentId: "desk", openFile }}
      >
        <Files path={null} showTree={vi.fn()} />
      </ThreadFilesTreeProvider>
    </QueryClientProvider>,
  );
  const folder = await screen.findByRole("button", { name: "Shelf" });
  expect(directory.mock.calls.map(([input]) => input.path)).toEqual(["/box"]);
  fireEvent.click(folder);
  fireEvent.click(await screen.findByRole("button", { name: ".rules" }));
  expect(openFile).toHaveBeenCalledWith("/shelf/.rules", "machine");
});

it("показывает большую папку частями и открывает файл на следующей странице", async () => {
  const names = Array.from({ length: 101 }, (_, i) => `note-${i}.txt`);
  vi.spyOn(sdk.hosts, "directory").mockResolvedValue({
    directory: "/box",
    parent: null,
    roots: [],
    entries: names.map((name) => ({
      name,
      kind: "file",
      path: "/box/" + name,
    })),
  });
  const openFile = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ThreadFilesTreeProvider hostId="machine" root="/box" openFile={openFile}>
        <Files path={null} showTree={vi.fn()} />
      </ThreadFilesTreeProvider>
    </QueryClientProvider>,
  );
  const more = await screen.findByRole("button", { name: "Show 1 more" });
  expect(screen.queryByRole("button", { name: "note-100.txt" })).toBeNull();
  fireEvent.click(more);
  fireEvent.click(screen.getByRole("button", { name: "note-100.txt" }));
  expect(openFile).toHaveBeenCalledWith("note-100.txt");
});
