// @vitest-environment jsdom

import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  loadPluginApp,
  renderSlot,
  type RenderSlotOptions,
} from "@pult/plugin-sdk/testing/app";
import {
  resetPreferencesSyncForTest,
  setPreferencesMirrorStorageForTest,
} from "../preferences/preferences-sync.js";
import {
  defaultPreferences,
  type PreferenceValues,
} from "../../shared/preferences.js";

const app = await loadPluginApp(() => import("../../app.js"));
const section = app.settingsSections.find((entry) => entry.id === "thread-rows");
if (!section) throw new Error("thread-rows settings section not registered");

afterEach(() => {
  cleanup();
  resetPreferencesSyncForTest();
  setPreferencesMirrorStorageForTest(undefined);
});

function renderSettings(preferences: Partial<PreferenceValues> = {}) {
  setPreferencesMirrorStorageForTest(null);
  const options: RenderSlotOptions = {
    rpc: {
      listPreferences: () => ({
        preferences: { ...defaultPreferences(), ...preferences },
      }),
      setPreference: (input: unknown) => input,
    },
  };
  return renderSlot({ component: section!.component }, {}, options);
}

function previewRow(title: string): HTMLElement {
  return screen.getByRole("listitem", { name: title });
}

describe("настройки строки треда", () => {
  it("регистрируется на странице Appearance под выбором списка тредов", () => {
    expect(section).toMatchObject({
      id: "thread-rows",
      experimental_page: "appearance",
      title: "Thread rows",
    });
  });

  it("по умолчанию превью показывает строки без деталей, как сейчас в сайдбаре", async () => {
    renderSettings();
    const row = await waitFor(() => previewRow("Fix flaky login test"));
    expect(row.querySelector("[data-thread-row-details]")).toBeNull();
    for (const label of ["Branch", "Updated time", "Diff size", "Pull request"]) {
      expect(screen.getByRole("switch", { name: label }).getAttribute("aria-checked")).toBe("false");
    }
    expect(
      (screen.getByRole("radio", { name: "Below the title" }) as HTMLButtonElement)
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("позволяет превью сжиматься в узкой колонке без вложенной рамки", async () => {
    renderSettings();
    const preview = await screen.findByRole("list", { name: "Thread row preview" });
    expect(preview.classList.contains("min-w-0")).toBe(true);
    expect(preview.classList.contains("border")).toBe(false);
    expect(preview.parentElement?.classList.contains("grid-cols-1")).toBe(true);
    expect(preview.classList.contains("self-start")).toBe(true);
  });

  it("переключатели сразу меняют превью и сохраняют настройку через RPC", async () => {
    const view = renderSettings();
    await waitFor(() => previewRow("Fix flaky login test"));
    fireEvent.click(screen.getByRole("switch", { name: "Branch" }));
    fireEvent.click(screen.getByRole("switch", { name: "Diff size" }));
    fireEvent.click(screen.getByRole("switch", { name: "Pull request" }));
    fireEvent.click(screen.getByRole("switch", { name: "Updated time" }));

    const row = previewRow("Fix flaky login test");
    const details = row.querySelector("[data-thread-row-details]");
    expect(details?.getAttribute("data-thread-row-details")).toBe("below");
    expect(within(row).getByText("fix/login-timeout")).toBeTruthy();
    expect(within(row).getByText("#128")).toBeTruthy();
    expect(row.textContent).toContain("+42 -7");
    expect(row.textContent).toContain("4m");
    expect(
      previewRow("Explain the billing service").textContent,
    ).not.toContain("#");

    await waitFor(() =>
      expect(
        view.inspection.rpcCalls
          .filter((call) => call.method === "setPreference")
          .map((call) => call.input),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: "showRowBranch", value: true }),
          expect.objectContaining({ key: "showRowDiffStats", value: true }),
          expect.objectContaining({ key: "showRowMetadata", value: true }),
          expect.objectContaining({ key: "showRowUpdatedAt", value: true }),
        ]),
      ),
    );
  });

  it("переносит детали в строку заголовка при выборе Inline", async () => {
    const view = renderSettings({ showRowBranch: true });
    await waitFor(() =>
      expect(
        previewRow("Add dark mode toggle")
          .querySelector("[data-thread-row-details]")
          ?.getAttribute("data-thread-row-details"),
      ).toBe("below"),
    );
    fireEvent.click(screen.getByRole("radio", { name: "Inline, at the right" }));
    expect(
      previewRow("Add dark mode toggle")
        .querySelector("[data-thread-row-details]")
        ?.getAttribute("data-thread-row-details"),
    ).toBe("inline");
    await waitFor(() =>
      expect(
        view.inspection.rpcCalls.some(
          (call) =>
            call.method === "setPreference" &&
            JSON.stringify(call.input).includes('"rowMetadataPlacement"'),
        ),
      ).toBe(true),
    );
  });
});
