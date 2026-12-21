// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  defaultToolTimelineDetail,
  type ToolTimelineDetail,
} from "@pult/domain";
import type { TimelineRow } from "@pult/server-contract";
import {
  commandRow,
  conversationRow,
  fileReadRow,
} from "@/test/fixtures/thread-timeline-rows";
import { ThreadProviderContext } from "../thread-provider-context";
import { ThreadTimelineRows } from "./ThreadTimelineRows";

function renderTimeline(
  rows: TimelineRow[],
  toolTimelineDetail: Partial<ToolTimelineDetail>,
) {
  const queryClient = new QueryClient();
  const ui: ReactElement = (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ThreadProviderContext.Provider
          value={{ providerId: "echo-agent", pluginId: "echo-provider" }}
        >
          <ThreadTimelineRows
            threadId="thr_main"
            threadRuntimeDisplayStatus="idle"
            timelineRows={rows}
            toolTimelineDetail={{
              ...defaultToolTimelineDetail,
              ...toolTimelineDetail,
            }}
          />
        </ThreadProviderContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(ui);
}

const testCommand = () =>
  commandRow({
    id: "cmd_tests",
    seq: 2,
    command: "pnpm test",
    output: "running suites\n12 passed\n",
  });

const finalAnswer = () =>
  conversationRow({ id: "msg_done", seq: 9, role: "assistant", text: "Done" });

afterEach(() => {
  cleanup();
});

describe("уровни подробности инструментов в ленте", () => {
  it("на уровне Summary показывает последнюю строку вывода команды под заголовком", () => {
    renderTimeline([testCommand(), finalAnswer()], { shell: "summary" });
    expect(screen.getByText("12 passed")).toBeTruthy();
    expect(screen.queryByText("running suites")).toBeNull();
  });

  it.each(["summary", "title"] as const)(
    "сохраняет контраст заголовка завершённой команды на уровне %s",
    (shell) => {
      renderTimeline([testCommand(), finalAnswer()], { shell });
      const command = screen.getByText("pnpm test");
      expect(command.closest(".text-readback-foreground")).toBeTruthy();
      expect(command.closest('[class*="opacity-"]')).toBeNull();
    },
  );

  it("на уровне Full не показывает строку итога", () => {
    renderTimeline([testCommand(), finalAnswer()], { shell: "full" });
    expect(screen.queryByText("12 passed")).toBeNull();
    expect(screen.getByRole("button", { name: /pnpm test/ })).toBeTruthy();
  });

  it("показывает длинную команду при раскрытии строки без всплывающей подсказки заголовка", async () => {
    const command = `node scripts/check-records.mjs ${"--verbose ".repeat(24).trim()}`;
    renderTimeline(
      [
        commandRow({
          id: "cmd_check",
          seq: 2,
          command,
          output: "Checked 24 records",
        }),
        finalAnswer(),
      ],
      { shell: "full" },
    );
    const header = screen.getByRole("button", { name: /^Ran node scripts/ });
    expect(header.querySelector("[title]")).toBeNull();
    fireEvent.click(header);
    expect(await screen.findByText("Checked 24 records")).toBeTruthy();
  });

  it("на уровне Title оставляет заголовок без раскрытия и без итога", () => {
    renderTimeline([testCommand(), finalAnswer()], { shell: "title" });
    expect(screen.getByText(/pnpm test/)).toBeTruthy();
    expect(screen.queryByText("12 passed")).toBeNull();
    expect(screen.queryByRole("button", { name: /pnpm test/ })).toBeNull();
  });

  it("сворачивает скрытые чтения файлов в строку «N hidden» и раскрывает их по клику", () => {
    renderTimeline(
      [
        fileReadRow({ id: "read_a", seq: 1, path: "src/alpha.ts" }),
        fileReadRow({ id: "read_b", seq: 2, path: "src/beta.ts" }),
        finalAnswer(),
      ],
      { fileReads: "hidden" },
    );
    expect(screen.queryByText(/alpha\.ts/)).toBeNull();
    const hiddenRow = screen.getByRole("button", { name: /2 hidden/ });
    fireEvent.click(hiddenRow);
    expect(screen.getByText(/alpha\.ts/)).toBeTruthy();
    expect(screen.getByText(/beta\.ts/)).toBeTruthy();
  });
});
