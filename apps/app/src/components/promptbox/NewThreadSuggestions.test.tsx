// @vitest-environment jsdom
import type { ComponentProps } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeEnvironment } from "@pult/test-helpers/domain-fixtures";
import { getPromptDraftAccessor } from "@/hooks/usePromptDraftStorage";
import { LanguageContext } from "@/lib/i18n";
import { composerDraft } from "@/test/fixtures/composer-draft";
import { makeProjectWithThreadsResponse } from "@/test/fixtures/projects";
import { NewThreadSuggestions } from "./NewThreadSuggestions";

vi.mock("@/hooks/queries/project-queries", () => ({
  useProjectSourceBranches: () => ({
    data: { checkout: { kind: "unknown", reason: "no repository" } },
  }),
}));

type Props = ComponentProps<typeof NewThreadSuggestions>;

const draft = getPromptDraftAccessor({ kind: "new-thread" });
const project = makeProjectWithThreadsResponse({
  gitRemoteUrl: "https://example.test/forest.git",
});

function suggestions(
  composer: Partial<Props["composer"]> = {},
  environment?: Props["environment"],
) {
  return (
    <LanguageContext.Provider value="ru">
      <NewThreadSuggestions
        composer={{
          promptDraft: draft,
          focusPromptBox: vi.fn(),
          currentProject: undefined,
          parsedEnvironment: null,
          projectHostId: null,
          hasAttachmentUploads: false,
          isSubmitting: false,
          ...composer,
        }}
        environment={environment}
      />
    </LanguageContext.Provider>
  );
}

afterEach(() => {
  cleanup();
  draft.clear();
});

describe("Подсказки для нового треда", () => {
  it("при смене проекта сохраняет текст и предлагает структуру только для репозитория", () => {
    const focusPromptBox = vi.fn();
    const { rerender } = render(suggestions({ focusPromptBox }));
    screen.getByRole("heading", { name: "С чего начнём?" });
    const plan = "Помоги составить план";
    const review = "Проверь формулировку задачи";
    const structure = "Объясни структуру проекта";
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      plan,
      review,
    ]);
    fireEvent.click(screen.getByRole("button", { name: plan }));
    expect(draft.getCurrent()).toEqual(composerDraft(plan));
    expect(focusPromptBox).toHaveBeenCalledOnce();
    rerender(suggestions({ currentProject: project }));
    const button = screen.getByRole("button", { name: structure });
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.click(button);
    expect(draft.getCurrent()).toEqual(composerDraft(plan));
    act(() => draft.clear());
    fireEvent.click(button);
    expect(draft.getCurrent()).toEqual(composerDraft(structure));
    rerender(suggestions({ currentProject: { ...project, kind: "personal" } }));
    expect(screen.queryByText(structure)).toBeNull();
    expect(draft.getCurrent()).toEqual(composerDraft(structure));
  });

  it("не считает обычный каталог репозиторием и проверяет выбранное окружение", () => {
    const { rerender } = render(
      suggestions({
        currentProject: makeProjectWithThreadsResponse({
          sources: [
            {
              id: "src_local",
              projectId: project.id,
              hostId: "host_local",
              path: "/forest",
              type: "local_path",
              isDefault: true,
              createdAt: 0,
              updatedAt: 0,
            },
          ],
        }),
        projectHostId: "host_local",
      }),
    );
    const name = "Объясни структуру проекта";
    expect(screen.queryByText(name)).toBeNull();
    const environment = makeEnvironment({ projectId: project.id });
    const composer: Partial<Props["composer"]> = {
      currentProject: project,
      parsedEnvironment: { type: "reuse", environmentId: environment.id },
    };
    rerender(suggestions(composer));
    expect(screen.queryByText(name)).toBeNull();
    rerender(suggestions(composer, { ...environment, isGitRepo: false }));
    expect(screen.queryByText(name)).toBeNull();
    rerender(suggestions(composer, environment));
    expect(screen.getByRole("button", { name })).toBeTruthy();
    rerender(suggestions(composer, { ...environment, status: "destroyed" }));
    expect(screen.queryByText(name)).toBeNull();
  });

  it("блокирует примеры для текста, пробелов, упоминаний, вложений, загрузки и отправки", () => {
    const { rerender } = render(suggestions());
    const button = screen.getByRole("button", {
      name: "Помоги составить план",
    });
    for (const value of [
      composerDraft("Мой текст"),
      composerDraft("  "),
      composerDraft("", [
        {
          start: 0,
          end: 1,
          resource: { kind: "project", projectId: project.id, label: "Лес" },
        },
      ]),
      composerDraft(
        "",
        [],
        [{ type: "localFile", name: "note.txt", path: "uploads/note.txt" }],
      ),
    ]) {
      act(() => draft.setDraft(value));
      expect(button.hasAttribute("disabled")).toBe(true);
      fireEvent.click(button);
      expect(draft.getCurrent()).toEqual(value);
      act(() => draft.clear());
      expect(button.hasAttribute("disabled")).toBe(false);
    }
    rerender(suggestions({ hasAttachmentUploads: true }));
    expect(button.hasAttribute("disabled")).toBe(true);
    rerender(suggestions({ isSubmitting: true }));
    expect(button.hasAttribute("disabled")).toBe(true);
  });

  it("перед вставкой проверяет черновик, изменённый в другой вкладке", () => {
    render(suggestions());
    const button = screen.getByRole("button", {
      name: "Помоги составить план",
    });
    const changed = composerDraft("Сохранённый текст");
    window.localStorage.setItem(draft.storageKey, JSON.stringify(changed));
    fireEvent.click(button);
    expect(draft.getCurrent()).toEqual(changed);
  });
});
