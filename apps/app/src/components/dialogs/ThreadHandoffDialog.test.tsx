// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExperimentalProviderModelPickerProps } from "@pult/plugin-sdk";
import type { ThreadHandoffPreview } from "@pult/server-contract";
import { CompactViewportOverrideProvider } from "@pult/shared-ui/hooks/use-compact-viewport";
import { createDeferredPromise } from "@pult/test-helpers";
import { makeThread } from "@pult/test-helpers/domain-fixtures";
import { LanguageContext } from "@/lib/i18n";
import { PultHttpError, sdk } from "@/lib/sdk";
import { wsManager } from "@/lib/ws";
import { makeThreadResponse } from "@/test/fixtures/thread-responses";
import { ThreadHandoffDialog } from "./ThreadHandoffDialog";

vi.mock("@/hooks/queries/system-queries", () => ({
  useSystemProviders: () => ({ data: [{ id: "agent-a" }, { id: "agent-b" }] }),
}));
vi.mock("@/hooks/queries/thread-default-execution-options-query", () => ({
  useThreadDefaultExecutionOptions: () => ({ data: null }),
}));
vi.mock("@/components/plugin/PluginProviderModelPicker", () => ({
  PluginProviderModelPicker: ({
    value,
    onChange,
  }: ExperimentalProviderModelPickerProps) => (
    <button
      type="button"
      onClick={() => onChange({ ...value, model: "model-b" })}
    >
      {value.providerId}
    </button>
  ),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const brief: ThreadHandoffPreview = {
  text: "## Conversation\n\n> First task\n\n> Latest reply",
  includedMessages: 9,
  omittedMessages: 12,
  hasSeparateFirstRequest: true,
  revision: "source-1",
};

function showDialog(language: "en" | "ru" = "en") {
  const thread = makeThread({ id: "thr_source", providerId: "agent-a" });
  const onCreated = vi.fn();
  const client = new QueryClient();
  render(
    <LanguageContext.Provider value={language}>
      <QueryClientProvider client={client}>
        <CompactViewportOverrideProvider isCompactViewport={false}>
          <ThreadHandoffDialog
            target={{ thread }}
            onCreated={onCreated}
            onOpenChange={vi.fn()}
          />
        </CompactViewportOverrideProvider>
      </QueryClientProvider>
    </LanguageContext.Provider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "agent-b" }));
  return onCreated;
}

function notifyNewMessage(id: string) {
  act(() =>
    wsManager.handleIncomingMessage(
      JSON.stringify({
        type: "changed",
        entity: "thread",
        id,
        changes: ["events-appended"],
        metadata: { eventTypes: ["client/turn/requested"] },
      }),
    ),
  );
}

describe("предпросмотр передачи треда", () => {
  it("показывает фактический текст и пропуски, сохраняет дополнение при обновлении", async () => {
    const read = vi
      .spyOn(sdk.threads, "experimental_previewHandoff")
      .mockResolvedValueOnce(brief)
      .mockResolvedValue({
        ...brief,
        revision: "source-2",
        text: "Updated brief",
      });
    const create = vi
      .spyOn(sdk.threads, "experimental_handoff")
      .mockResolvedValue(makeThreadResponse({ id: "thr_next" }));
    const onCreated = showDialog("ru");
    expect(
      (await screen.findByRole("region", { name: "В сводке" })).textContent,
    ).toBe(brief.text);
    expect(screen.getByText("Первый запрос")).toBeTruthy();
    expect(screen.getByText("8 последних сообщений")).toBeTruthy();
    expect(screen.getByText("Пропущено 12")).toBeTruthy();
    const toggle = screen.getByRole("button", { name: /В сводке.*9 из 21/ });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "  Keep margins  " },
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();

    const send = screen.getByRole("button", { name: "Продолжить" });
    notifyNewMessage("another-thread");
    expect(send.hasAttribute("disabled")).toBe(false);
    notifyNewMessage("thr_source");
    expect(send.hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("Обнови");
    fireEvent.click(screen.getByRole("button", { name: "Обновить сводку" }));
    await screen.findByText("Updated brief");
    fireEvent.click(send);
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceThreadId: "thr_source",
        providerId: "agent-b",
        expectedPreviewRevision: "source-2",
        input: [{ type: "text", mentions: [], text: "Keep margins" }],
      }),
    );
  });

  it("не отправляет старую сводку при смене рабочей папки и повторяет запрос после ошибки", async () => {
    const read = vi
      .spyOn(sdk.threads, "experimental_previewHandoff")
      .mockResolvedValueOnce(brief)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({
        ...brief,
        revision: "new",
        text: "New workspace",
        includedMessages: 0,
        omittedMessages: 0,
        hasSeparateFirstRequest: false,
      });
    const create = vi
      .spyOn(sdk.threads, "experimental_handoff")
      .mockResolvedValue(makeThreadResponse({ id: "thr_next" }));
    showDialog();
    await screen.findByText("12 omitted");
    fireEvent.click(screen.getByRole("radio", { name: /New worktree/ }));
    const send = screen.getByRole("button", { name: "Continue" });
    expect(send.hasAttribute("disabled")).toBe(true);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Could not load the brief.",
    );
    expect(screen.queryByText("12 omitted")).toBeNull();
    expect(create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("New workspace");
    expect(screen.getByText("No messages to include")).toBeTruthy();
    expect(read).toHaveBeenLastCalledWith(
      expect.objectContaining({
        environment: { type: "new-worktree" },
      }),
    );
    fireEvent.click(send);
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          expectedPreviewRevision: "new",
          environment: { type: "new-worktree" },
          input: [],
        }),
      ),
    );
  });

  it("игнорирует запоздалый ответ для прежнего окружения", async () => {
    const pending = createDeferredPromise<ThreadHandoffPreview>();
    const read = vi
      .spyOn(sdk.threads, "experimental_previewHandoff")
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue({
        ...brief,
        revision: "new",
        text: "Fresh worktree",
        includedMessages: 2,
        omittedMessages: 0,
        hasSeparateFirstRequest: false,
      });
    showDialog();
    expect(screen.getByRole("status").textContent).toBe("Preparing the brief…");
    expect(
      screen.getByRole("button", { name: "Continue" }).hasAttribute("disabled"),
    ).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /New worktree/ }));
    await screen.findByText("Fresh worktree");
    expect(read.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    await act(async () => pending.resolve(brief));
    expect(screen.getByText("All messages included")).toBeTruthy();
    expect(screen.getByRole("region").textContent).toBe("Fresh worktree");
    expect(screen.queryByText("12 omitted")).toBeNull();
  });

  it("при конфликте версии сохраняет заметку и ждёт повторного подтверждения", async () => {
    vi.spyOn(sdk.threads, "experimental_previewHandoff")
      .mockResolvedValueOnce(brief)
      .mockResolvedValue({ ...brief, revision: "source-2", text: "New reply" });
    const create = vi
      .spyOn(sdk.threads, "experimental_handoff")
      .mockRejectedValueOnce(
        new PultHttpError({
          body: null,
          status: 409,
          code: "handoff_preview_stale",
          message: "Stale",
        }),
      );
    const onCreated = showDialog();
    await screen.findByText("12 omitted");
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Keep margins" },
    });
    const send = screen.getByRole("button", { name: "Continue" });
    fireEvent.click(send);
    expect((await screen.findByRole("alert")).textContent).toContain("Refresh");
    expect(send.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Refresh brief" }));
    await screen.findByText("New reply");
    expect(screen.getByDisplayValue("Keep margins")).toBeTruthy();
    expect(send.hasAttribute("disabled")).toBe(false);
    expect(create).toHaveBeenCalledTimes(1);
    expect(onCreated).not.toHaveBeenCalled();
  });
});
