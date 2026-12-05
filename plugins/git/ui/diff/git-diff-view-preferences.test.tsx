// @vitest-environment jsdom

import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { renderSlot } from "@pult/plugin-sdk/testing/app";
import {
  GIT_DIFF_LINE_OVERFLOW_MODE_STORAGE_KEY,
  useGitDiffLineOverflowModePreference,
} from "./git-diff-view-preferences.js";

function OverflowProbe() {
  const [mode] = useGitDiffLineOverflowModePreference();
  return <output>{mode}</output>;
}

function renderProbe(wrapCode: boolean) {
  return renderSlot(
    { component: OverflowProbe },
    {},
    {
      pluginId: "pult--git",
      sdk: {
        system: {
          uiPreferences: {
            list: async () => ({
              preferences: {
                "appearance.wrapCode": { revision: 1, value: wrapCode },
              },
            }),
          },
        },
      } as never,
    },
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("useGitDiffLineOverflowModePreference", () => {
  it("переносит строки, если в настройках внешнего вида включён перенос", async () => {
    renderProbe(true);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("wrap"),
    );
  });

  it("оставляет прокрутку, если перенос по умолчанию выключен", async () => {
    renderProbe(false);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("scroll"),
    );
  });

  it("предпочитает выбор, сохранённый на вкладке диффа", async () => {
    window.localStorage.setItem(
      GIT_DIFF_LINE_OVERFLOW_MODE_STORAGE_KEY,
      "scroll",
    );
    renderProbe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByRole("status").textContent).toBe("scroll");
  });
});
