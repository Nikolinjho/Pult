// @vitest-environment jsdom
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";

const app = await loadPluginApp(() => import("./app"));

const memory = {
  id: "mem_1",
  scope: "project",
  projectId: "proj_1",
  name: "validation",
  summary: "Run focused tests.",
  details: "Use the repository test command.",
  kind: "procedure",
  tags: ["testing"],
  importance: 60,
  pinned: false,
  version: 1,
  updatedAt: 1_700_000_000_000,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("memory settings", () => {
  it.each(["en", "ru"] as const)(
    "отличает ошибку загрузки от пустого списка и повторяет запрос (%s)",
    async (language) => {
      const ru = language === "ru";
      const listMemories = vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce({ memories: [] });
      const slot = renderSlot(
        app.settingsSections[0]!,
        {},
        {
          uiPreferences: { "appearance.language": language },
          rpc: { listMemories },
        },
      );
      expect(slot.getByRole("status").textContent).toContain(
        ru ? "Загрузка" : "Loading",
      );
      expect((await slot.findByRole("alert")).textContent).toContain("offline");
      const empty = ru ? "Записей пока нет." : "No memories stored yet.";
      expect(slot.queryByText(empty)).toBeNull();
      fireEvent.click(
        slot.getByRole("button", { name: ru ? "Повторить" : "Retry" }),
      );
      expect(await slot.findByText(empty)).toBeTruthy();
      expect(slot.queryByRole("alert")).toBeNull();
      expect(listMemories).toHaveBeenCalledTimes(2);
    },
  );

  it("проверяет обязательные поля и важность до сохранения, допускает ноль", async () => {
    const updateMemory = vi.fn(() => ({
      memory: { ...memory, importance: 0, version: 2 },
    }));
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        uiPreferences: { "appearance.language": "ru" },
        rpc: { listMemories: () => ({ memories: [memory] }), updateMemory },
      },
    );
    const edit = await slot.findByRole("button", { name: "Изменить" });
    fireEvent.click(edit);
    expect(edit.getAttribute("aria-expanded")).toBe("true");
    const save = slot.getByRole("button", { name: "Сохранить" });
    for (const [label, invalid, valid] of [
      ["Краткое описание", "  ", memory.summary],
      ["Подробности", "", memory.details],
      ["Важность", "101", "60"],
      ["Важность", "1.5", "60"],
      ["Важность", "", "0"],
    ]) {
      const input = slot.getByLabelText(label);
      fireEvent.change(input, { target: { value: invalid } });
      fireEvent.click(save);
      expect(updateMemory).not.toHaveBeenCalled();
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(input.getAttribute("aria-describedby")).toBe(
        slot.getByRole("alert").id,
      );
      expect(document.activeElement).toBe(input);
      fireEvent.change(input, { target: { value: valid } });
      expect(slot.queryByRole("alert")).toBeNull();
    }
    fireEvent.click(save);
    await slot.findByText("Важность 0");
    expect(slot.rpcCalls).toContainEqual({
      method: "updateMemory",
      input: expect.objectContaining({ importance: 0, kind: "procedure" }),
    });
    expect(document.activeElement).toBe(edit);
    expect(edit.getAttribute("aria-expanded")).toBe("false");
  });

  it("сохраняет правки после сбоя и блокирует переключение записи до ответа", async () => {
    const updated = { ...memory, summary: "Updated", version: 2 };
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const updateMemory = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementationOnce(async () => {
        await pending;
        return { memory: updated };
      });
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        rpc: {
          listMemories: () => ({
            memories: [memory, { ...memory, id: "mem_2", name: "release" }],
          }),
          updateMemory,
        },
      },
    );
    const [edit, other] = await slot.findAllByRole("button", { name: "Edit" });
    fireEvent.click(edit);
    const input = slot.getByLabelText("Memory summary");
    fireEvent.change(input, { target: { value: "Updated" } });
    fireEvent.click(slot.getByRole("button", { name: "Save" }));
    expect((await slot.findByRole("alert")).textContent).toContain("offline");
    expect(input).toHaveProperty("value", "Updated");
    fireEvent.click(slot.getByRole("button", { name: "Save" }));
    expect(other).toHaveProperty("disabled", true);
    expect(input.matches(":disabled")).toBe(true);
    finish();
    await slot.findByText("Updated");
    expect(other).toHaveProperty("disabled", false);
    expect(slot.queryByRole("alert")).toBeNull();
  });

  it("после ошибки удаления оставляет запись и позволяет повторить удаление", async () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal("confirm", confirm);
    const deleteMemory = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ deleted: { id: memory.id, version: 2 } });
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        uiPreferences: { "appearance.language": "ru" },
        rpc: { listMemories: () => ({ memories: [memory] }), deleteMemory },
      },
    );
    const remove = await slot.findByRole("button", { name: "Удалить" });
    fireEvent.click(remove);
    expect(confirm).toHaveBeenCalledWith("Удалить запись «validation»?");
    expect((await slot.findByRole("alert")).textContent).toContain(
      "Не удалось удалить запись",
    );
    expect(slot.getByText("validation")).toBeTruthy();
    fireEvent.click(remove);
    await slot.findByText("Записей пока нет.");
    expect(slot.queryByRole("alert")).toBeNull();
  });

  it("lists all memories and saves an inline edit", async () => {
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        rpc: {
          listMemories: () => ({ memories: [memory] }),
          updateMemory: () => ({
            memory: {
              ...memory,
              summary: "Run all focused tests.",
              version: 2,
            },
          }),
        },
      },
    );

    expect(await slot.findByText("validation")).toBeTruthy();
    expect(slot.getByText("project")).toBeTruthy();
    fireEvent.click(slot.getByRole("button", { name: "Edit" }));
    fireEvent.change(slot.getByLabelText("Memory summary"), {
      target: { value: "Run all focused tests." },
    });
    fireEvent.click(slot.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(slot.rpcCalls).toContainEqual({
        method: "updateMemory",
        input: expect.objectContaining({
          id: memory.id,
          expectedVersion: 1,
          summary: "Run all focused tests.",
        }),
      }),
    );
    await slot.findByText("Run all focused tests.");
  });

  it("confirms and deletes a memory", async () => {
    const confirm = vi
      .fn<(message: string) => boolean>()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    vi.stubGlobal("confirm", confirm);
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        rpc: {
          listMemories: () => ({ memories: [memory] }),
          deleteMemory: () => ({ deleted: { id: memory.id, version: 2 } }),
        },
      },
    );

    expect(await slot.findByText("validation")).toBeTruthy();
    fireEvent.click(slot.getByRole("button", { name: "Delete" }));
    expect(confirm).toHaveBeenCalledWith("Delete memory “validation”?");
    expect(
      slot.rpcCalls.filter((call) => call.method === "deleteMemory"),
    ).toEqual([]);
    expect(slot.getByText("validation")).toBeTruthy();

    fireEvent.click(slot.getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(slot.rpcCalls).toContainEqual({
        method: "deleteMemory",
        input: { id: memory.id, expectedVersion: 1 },
      }),
    );
    await waitFor(() => expect(slot.queryByText("validation")).toBeNull());
  });
});
