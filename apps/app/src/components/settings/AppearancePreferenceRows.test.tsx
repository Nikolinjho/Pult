// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LanguageContext } from "@/lib/i18n";
import { Provider } from "jotai";
import {
  ContrastSetting,
  FontFamilyInput,
  PanelAnimationSetting,
} from "./AppearancePreferenceRows";

vi.mock("@/lib/appearance/appearance-fonts", async (original) => ({
  ...(await original<typeof import("@/lib/appearance/appearance-fonts")>()),
  queryInstalledFontFamilies: async () => ({
    families: ["Example Mono", "Example Sans"],
    status: "granted",
  }),
  isFontFamilyAvailable: () => true,
}));

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

it.each([
  ["en", "Contrast", "Panel animations", "200 ms", "Off"],
  ["ru", "Контрастность", "Анимация панелей", "200 мс", "Выкл."],
] as const)(
  "даёт ползункам имена и обновляет озвучиваемое значение с клавиатуры (%s)",
  (language, contrast, animation, duration, off) => {
    render(
      <Provider>
        <LanguageContext.Provider value={language}>
          <ContrastSetting />
          <PanelAnimationSetting />
        </LanguageContext.Provider>
      </Provider>,
    );
    const percent = screen.getByRole("slider", { name: contrast });
    expect(percent.tabIndex).toBe(0);
    expect(percent.getAttribute("aria-valuetext")).toBe("100%");
    percent.focus();
    fireEvent.keyDown(percent, { key: "ArrowRight" });
    expect(percent.getAttribute("aria-valuetext")).toBe("105%");

    const panel = screen.getByRole("slider", { name: animation });
    expect(panel.getAttribute("aria-valuetext")).toBe(duration);
    panel.focus();
    fireEvent.keyDown(panel, { key: "Home" });
    expect(panel.getAttribute("aria-valuenow")).toBe("0");
    expect(panel.getAttribute("aria-valuetext")).toBe(off);
  },
);

it("выбирает системный шрифт с клавиатуры и не применяет незаконченный поиск после Escape", async () => {
  const commit = vi.fn();
  render(
    <LanguageContext.Provider value="ru">
      <FontFamilyInput
        label="Interface font family"
        placeholder="Default"
        value={null}
        onCommit={commit}
      />
    </LanguageContext.Provider>,
  );
  const trigger = screen.getByRole("button", {
    name: "Шрифт интерфейса: Default",
  });
  fireEvent.click(trigger);
  await screen.findByText("Example Mono");
  const search = screen.getByLabelText("Поиск шрифтов");
  fireEvent.change(search, { target: { value: "Other font" } });
  fireEvent.keyDown(search, { key: "Escape" });
  expect(commit).not.toHaveBeenCalled();
  fireEvent.click(trigger);
  const input = await screen.findByLabelText("Поиск шрифтов");
  fireEvent.change(input, { target: { value: "Sans" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(commit).toHaveBeenCalledExactlyOnceWith("Example Sans");
});

it("принимает имя вручную, если шрифт не найден в списке", async () => {
  const commit = vi.fn();
  render(
    <FontFamilyInput
      label="Monospace font family"
      placeholder="Default"
      value="Example Mono"
      onCommit={commit}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Monospace font family: Example Mono" }),
  );
  const search = await screen.findByLabelText("Search fonts");
  fireEvent.change(search, { target: { value: "  Custom Mono  " } });
  fireEvent.click(screen.getByText("Custom Mono"));
  expect(commit).toHaveBeenCalledExactlyOnceWith("Custom Mono");
});
