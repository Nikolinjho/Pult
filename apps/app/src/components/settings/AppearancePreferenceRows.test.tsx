// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LanguageContext } from "@/lib/i18n";
import { FontFamilyInput } from "./AppearancePreferenceRows";

vi.mock("@/lib/appearance/appearance-fonts", async (original) => ({
  ...(await original<typeof import("@/lib/appearance/appearance-fonts")>()),
  queryInstalledFontFamilies: async () => ({
    families: ["Example Mono", "Example Sans"],
    status: "granted",
  }),
  isFontFamilyAvailable: () => true,
}));

afterEach(cleanup);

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
  const trigger = screen.getByRole("button", { name: "Шрифт интерфейса" });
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
    screen.getByRole("button", { name: "Monospace font family" }),
  );
  const search = await screen.findByLabelText("Search fonts");
  fireEvent.change(search, { target: { value: "  Custom Mono  " } });
  fireEvent.click(screen.getByText("Custom Mono"));
  expect(commit).toHaveBeenCalledExactlyOnceWith("Custom Mono");
});
