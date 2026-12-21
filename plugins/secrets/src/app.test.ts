// @vitest-environment jsdom
import { act } from "react";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const app = await loadPluginApp(() => import("../app.js"));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function mount(language: "ru" | "en", names: string[]) {
  const submit = vi.fn(async () => {});
  const cancel = vi.fn(async () => {});
  const view = renderSlot(
    app.pendingInteractions[0]!,
    {
      interaction: {
        id: "request",
        threadId: "thread",
        title: "Test",
        createdAt: 0,
        expiresAt: null,
        payload: {
          purpose: null,
          destination: { kind: "dotenv", path: "sample.env" },
          fields: names.map((name) => ({ name, description: "Example" })),
        },
      },
      submit,
      cancel,
    },
    { uiPreferences: { "appearance.language": language } },
  );
  return { view, submit, cancel };
}

function fill(input: HTMLElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it.each([
  ["ru", "Добавить секреты", "Показать SAMPLE", "нельзя записать"],
  ["en", "Add secrets", "Show SAMPLE", "cannot be saved"],
] as const)(
  "связывает ошибку с полем, скрывает значение и разрешает повторную отправку (%s)",
  (language, add, show, error) => {
    const { view, submit } = mount(language, ["FIRST", "SAMPLE"]);
    try {
      const field = view.getByLabelText("SAMPLE");
      const save = view.getByRole("button", { name: add });
      expect(field.getAttribute("type")).toBe("password");
      const first = view.getByLabelText("FIRST");
      act(() => save.click());
      expect(document.activeElement).toBe(first);
      expect(first.getAttribute("aria-invalid")).toBe("true");
      expect(submit).not.toHaveBeenCalled();
      fill(first, "example");
      const sample = "mock'\"#value";
      fill(field, sample);
      act(() => save.click());
      const alert = view.getByRole("alert");
      expect(alert.textContent).toContain(error);
      expect(alert.textContent).not.toContain(sample);
      expect(document.activeElement).toBe(field);
      expect(field.getAttribute("aria-invalid")).toBe("true");
      expect(field.getAttribute("aria-describedby")).toBe(alert.id);
      expect(submit).not.toHaveBeenCalled();
      act(() => view.getByRole("button", { name: show }).click());
      expect(field.getAttribute("type")).toBe("text");
      fill(field, "new-example");
      expect(view.queryByRole("alert")).toBeNull();
      act(() => save.click());
      expect(submit).toHaveBeenCalledWith({
        values: { FIRST: "example", SAMPLE: "new-example" },
      });
    } finally {
      view.unmount();
    }
  },
);

it("позволяет отменить запрос без полей", () => {
  const { view, cancel, submit } = mount("ru", []);
  try {
    expect(view.getByRole("alert").textContent).toContain(
      "Некорректный запрос",
    );
    act(() => view.getByRole("button", { name: "Отмена" }).click());
    expect(cancel).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
  } finally {
    view.unmount();
  }
});
