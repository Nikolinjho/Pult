// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { LanguageContext } from "@/lib/i18n";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import {
  ThreadPromptContextBanner,
  type CoreThreadContext,
} from "./ThreadPromptContextBanner";

afterEach(() => {
  cleanup();
});

function renderBanner(core: CoreThreadContext) {
  return render(
    <MemoryRouter>
      <ThreadPromptContextBanner
        input={{ threadId: "thr_1", projectId: "proj_1", environment: null }}
        core={core}
        archivedSection={null}
        environmentGoneSection={null}
        expandedSegment={null}
        onToggleSegment={() => {}}
      />
    </MemoryRouter>,
  );
}

describe("связь передачи в другой агент над полем ввода", () => {
  it("показывает в исходном потоке, где продолжилась работа", () => {
    renderBanner({
      parentThread: null,
      continuation: {
        threadTitle: "Parser follow-up",
        providerName: "Claude Code",
        href: "/projects/proj_1/threads/thr_next",
        count: 1,
      },
    });

    expect(screen.getByText(/Continued in Claude Code/)).toBeTruthy();
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("/projects/proj_1/threads/thr_next");
    expect(link.textContent).toContain("Parser follow-up");
  });

  it("переводит сведения о продолжении, сохраняя заголовок треда", () => {
    render(
      <LanguageContext.Provider value="ru">
        <MemoryRouter>
          <ThreadPromptContextBanner
            input={{ threadId: "thr_1", projectId: "proj_1", environment: null }}
            core={{
              parentThread: null,
              continuation: {
                threadTitle: "Разбор формы",
                providerName: "Агент",
                href: "/projects/proj_1/threads/thr_next",
                count: 1,
              },
            }}
            archivedSection={null}
            environmentGoneSection={null}
            expandedSegment={null}
            onToggleSegment={() => {}}
          />
        </MemoryRouter>
      </LanguageContext.Provider>,
    );

    expect(screen.getByTitle("Продолжение в Агент: Разбор формы")).toBeTruthy();
    expect(screen.getByRole("link").textContent).toContain("Разбор формы");
  });

  it("показывает в новом потоке ссылку на исходный", () => {
    renderBanner({
      parentThread: {
        parentThreadTitle: "Parser cleanup",
        href: "/projects/proj_1/threads/thr_source",
        relationship: "handoff",
      },
      continuation: null,
    });

    expect(screen.getByText(/Continued from/)).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe(
      "/projects/proj_1/threads/thr_source",
    );
  });
});
