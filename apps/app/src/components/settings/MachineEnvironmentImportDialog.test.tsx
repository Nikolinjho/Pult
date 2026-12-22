// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguageContext } from "@/lib/i18n";
import { MachineEnvironmentImportDialog } from "./MachineEnvironmentImportDialog";

afterEach(cleanup);

describe("импорт из .env", () => {
  it.each([
    [
      "ru",
      "Строка 2: нужен вид ИМЯ=значение.",
      'Строка 3: не закрыта кавычка ".',
    ],
    ["en", "Line 2: expected NAME=value.", 'Line 3: unterminated " quote.'],
  ] as const)(
    "показывает ошибки разбора на языке %s",
    (language, first, second) => {
      render(
        <LanguageContext.Provider value={language}>
          <MachineEnvironmentImportDialog
            open
            onOpenChange={vi.fn()}
            onImport={vi.fn()}
          />
        </LanguageContext.Provider>,
      );
      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: 'GOOD=1\nbroken line\nOPEN="value' },
      });
      expect(
        screen.getAllByRole("listitem").map((item) => item.textContent),
      ).toEqual([first, second]);
    },
  );
});
