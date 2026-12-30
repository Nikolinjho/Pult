// @vitest-environment jsdom
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";

const app = await loadPluginApp(() => import("./app"));
afterEach(cleanup);

const garden = {
  projectId: "project-garden",
  name: "Garden",
  enabled: false,
  url: null as string | null,
};

function open(
  projects: (typeof garden)[],
  save: (input: unknown) => unknown = (input) => ({
    projectId: "project-garden",
    enabled: true,
    url: null,
    ...(input as object),
  }),
) {
  return renderSlot(
    app.settingsSections[0]!,
    {},
    { rpc: { autoCheckList: () => ({ projects }), autoCheckSet: save } },
  );
}
const toggle = { name: "Check the interface in Garden" };
const address = { name: "Page address for Garden" };

describe("настройка проверки интерфейса", () => {
  it("включает проверку и сохраняет адрес по Enter один раз", async () => {
    const slot = open([garden]);
    const control = await slot.findByRole("switch", toggle);
    expect(slot.queryByRole("textbox", address)).toBeNull();
    fireEvent.click(control);
    const field = await slot.findByRole("textbox", address);
    fireEvent.change(field, { target: { value: " http://localhost:3000 " } });
    fireEvent.keyDown(field, { key: "Enter" });
    await slot.findByText("Saved");
    fireEvent.blur(field);
    expect(
      slot.rpcCalls.filter(({ method }) => method === "autoCheckSet"),
    ).toEqual([
      {
        method: "autoCheckSet",
        input: { projectId: "project-garden", enabled: true },
      },
      {
        method: "autoCheckSet",
        input: { projectId: "project-garden", url: "http://localhost:3000" },
      },
    ]);
  });

  it("не отправляет неверный адрес и сохраняет введённый текст", async () => {
    const slot = open([{ ...garden, enabled: true }]);
    const field = await slot.findByRole("textbox", address);
    fireEvent.change(field, { target: { value: "localhost:3000" } });
    fireEvent.blur(field);
    expect((await slot.findByRole("alert")).textContent).toContain("http://");
    expect(field).toHaveProperty("value", "localhost:3000");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(slot.rpcCalls).toHaveLength(1);
  });

  it("при сбое возвращает переключатель и оставляет адрес для повтора", async () => {
    const save = vi.fn((_input: unknown): unknown => {
      throw new Error("Server is busy");
    });
    const slot = open([{ ...garden, enabled: true }], save);
    const field = await slot.findByRole("textbox", address);
    fireEvent.change(field, { target: { value: "http://localhost:3000" } });
    fireEvent.blur(field);
    await slot.findByText(/Couldn't save/);
    expect(field).toHaveProperty("value", "http://localhost:3000");
    fireEvent.blur(field);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    fireEvent.click(slot.getByRole("switch", toggle));
    await waitFor(() =>
      expect(
        slot.getByRole("switch", toggle).getAttribute("aria-checked"),
      ).toBe("true"),
    );
  });

  it("показывает пустой список и сбой загрузки с повтором", async () => {
    expect(await open([]).findByText("No projects yet.")).toBeTruthy();
    cleanup();
    let broken = true;
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        rpc: {
          autoCheckList: () => {
            if (broken) throw new Error("Server is busy");
            return { projects: [garden] };
          },
          autoCheckSet: () => garden,
        },
      },
    );
    const retry = await slot.findByRole("button", { name: "Retry" });
    broken = false;
    fireEvent.click(retry);
    expect(await slot.findByRole("switch", toggle)).toBeTruthy();
  });
});
