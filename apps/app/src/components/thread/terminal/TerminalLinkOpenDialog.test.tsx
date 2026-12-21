// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LanguageContext } from "@/lib/i18n";
import { TerminalLinkOpenDialog } from "./TerminalLinkOpenDialog";

afterEach(cleanup);

it.each([
  ["ru", "Адрес ссылки", "Отмена", "Открыть"],
  ["en", "Link target", "Cancel", "Open"],
] as const)(
  "даёт проверить длинный адрес с клавиатуры до перехода (%s)",
  (language, label, cancel, open) => {
    const target = {
      source: "osc8",
      uri: "https://example.test/" + "section/".repeat(90),
    } as const;
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <LanguageContext.Provider value={language}>
        <TerminalLinkOpenDialog
          target={target}
          onConfirm={onConfirm}
          onOpenChange={onOpenChange}
        />
      </LanguageContext.Provider>,
    );
    const region = screen.getByRole("region", { name: label });
    expect(region.tabIndex).toBe(0);
    expect(region.textContent).toBe(target.uri);
    fireEvent.click(screen.getByRole("button", { name: cancel }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: open }));
    expect(onConfirm).toHaveBeenCalledWith(target);
  },
);
