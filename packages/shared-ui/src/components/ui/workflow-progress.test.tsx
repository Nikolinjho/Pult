// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LanguageContext } from "../../lib/language";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./dialog";
import { WorkflowProgress, WorkflowStatusPill } from "./workflow-progress";

afterEach(cleanup);

it.each([
  ["ru", "Ошибка", "Закрыть", "попытка 2", "1 мин 02 с", "1,5 тыс. ток."],
  ["en", "Failed", "Close", "attempt 2", "1m02s", "1.5k tok"],
] as const)(
  "использует язык приложения в диалоге и строках процесса (%s)",
  (language, status, close, attempt, duration, tokens) => {
    render(
      <LanguageContext.Provider value={language}>
        <Dialog open>
          <DialogContent>
            <DialogTitle>Ирис</DialogTitle>
            <DialogDescription>Проверка</DialogDescription>
            <WorkflowStatusPill state="failed" />
            <WorkflowProgress
              settled
              progress={{
                phases: [],
                agents: [
                  {
                    index: 0,
                    label: "Сборка",
                    state: "failed",
                    error: "Нет файла",
                    model: "iris",
                    attempt: 2,
                    cached: false,
                    lastProgressAt: 0,
                    durationMs: 62000,
                    tokens: 1500,
                  },
                ],
              }}
            />
          </DialogContent>
        </Dialog>
      </LanguageContext.Provider>,
    );
    expect(screen.getByRole("button", { name: close })).toBeTruthy();
    expect(screen.getByText(status)).toBeTruthy();
    expect(screen.getByText(duration)).toBeTruthy();
    expect(screen.getByText(attempt, { exact: false }).textContent).toContain(
      tokens,
    );
    expect(screen.getByText(/Нет файла/u)).toBeTruthy();
  },
);
