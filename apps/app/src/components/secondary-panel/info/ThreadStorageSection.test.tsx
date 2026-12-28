// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@pult/shared-ui/tooltip";
import { afterEach, expect, it, vi } from "vitest";
import { useThreadStorageBrowser } from "../useThreadStorageBrowser";
import { ThreadStorageSection } from "./ThreadStorageSection";
import type { ThreadStorageFile } from "./thread-storage-tree";

afterEach(cleanup);

const FILES: ThreadStorageFile[] = [
  { path: "Attachments/photo.png", name: "photo.png", source: "storage" },
  { path: "report.html", name: "report.html", source: "workspace" },
];

function Section({
  files,
  filesError = null,
  onSelectFile = () => {},
}: {
  files: readonly ThreadStorageFile[];
  filesError?: Error | null;
  onSelectFile?: Parameters<typeof useThreadStorageBrowser>[0]["onSelectFile"];
}) {
  const controller = useThreadStorageBrowser({
    files,
    onSelectFile,
    selectedFile: null,
    threadId: "thr_a",
  });
  return (
    <TooltipProvider>
      <ThreadStorageSection controller={controller} filesError={filesError} />
    </TooltipProvider>
  );
}

it("показывает вложения и файлы агента сразу и открывает каждый из своего места", () => {
  const onSelectFile = vi.fn();
  render(<Section files={FILES} onSelectFile={onSelectFile} />);

  fireEvent.click(screen.getByRole("button", { name: "photo.png" }));
  fireEvent.click(screen.getByRole("button", { name: "report.html" }));

  expect(onSelectFile.mock.calls).toEqual([
    [{ path: "Attachments/photo.png", source: "storage" }],
    [{ path: "report.html", source: "workspace" }],
  ]);
});

it("оставляет загруженные файлы на экране, когда второй список не загрузился", () => {
  render(<Section files={FILES} filesError={new Error("Listing failed")} />);

  expect(screen.getByRole("button", { name: "photo.png" })).toBeTruthy();
  expect(screen.getByText("Listing failed")).toBeTruthy();
});
