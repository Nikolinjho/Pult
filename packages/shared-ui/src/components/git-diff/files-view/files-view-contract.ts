import { fireEvent, screen, waitFor, within } from "@testing-library/react";

export interface DiffFilesContractFile {
  path: string;
  viewed: boolean;
}

export interface DiffFilesContractSurface {
  render(files: readonly DiffFilesContractFile[]): void;
  viewedChanges(): readonly { path: string; viewed: boolean }[];
}

export interface DiffFilesContractCase {
  name: string;
  run(surface: DiffFilesContractSurface): Promise<void>;
}

const FILES: readonly DiffFilesContractFile[] = [
  { path: "src/alpha/first.ts", viewed: true },
  { path: "src/alpha/second.ts", viewed: false },
  { path: "docs/notes.md", viewed: false },
];

function card(path: string): HTMLElement {
  return screen.getByRole("region", { name: path });
}

function navigator(): HTMLElement {
  return screen.getByRole("navigation", { name: "Changed files" });
}

async function expectCollapsed(path: string, collapsed: boolean) {
  const label = `${collapsed ? "Expand" : "Collapse"} ${path}`;
  await waitFor(() => within(card(path)).getByRole("button", { name: label }));
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

export const diffFilesContractCases: readonly DiffFilesContractCase[] = [
  {
    name: "навигатор перечисляет файлы и считает просмотренные",
    run: async (surface) => {
      surface.render(FILES);
      for (const file of FILES) {
        within(navigator()).getByRole("button", {
          name: `Show changes in ${file.path}`,
        });
      }
      await waitFor(() => within(navigator()).getByText(/Viewed\s+1\s+of\s+3/));
    },
  },
  {
    name: "просмотренный файл свёрнут, непросмотренный раскрыт",
    run: async (surface) => {
      surface.render(FILES);
      await expectCollapsed("src/alpha/first.ts", true);
      await expectCollapsed("src/alpha/second.ts", false);
      const checkbox = within(card("src/alpha/first.ts")).getByRole("checkbox", {
        name: "Viewed src/alpha/first.ts",
      });
      assert(
        checkbox.getAttribute("aria-checked") === "true" ||
          checkbox.getAttribute("data-state") === "checked",
        "отметка Viewed просмотренного файла не стоит",
      );
    },
  },
  {
    name: "отметка Viewed уходит в источник данных и сворачивает карточку",
    run: async (surface) => {
      surface.render(FILES);
      const checkbox = within(card("docs/notes.md")).getByRole("checkbox", {
        name: "Viewed docs/notes.md",
      });
      await waitFor(() =>
        assert(!checkbox.hasAttribute("disabled"), "отметка ещё недоступна"),
      );
      fireEvent.click(checkbox);
      await waitFor(() =>
        assert(
          surface
            .viewedChanges()
            .some((change) => change.path === "docs/notes.md" && change.viewed),
          "отметка docs/notes.md не дошла до источника данных",
        ),
      );
      await expectCollapsed("docs/notes.md", true);
    },
  },
  {
    name: "клик по свёрнутому файлу в навигаторе раскрывает карточку",
    run: async (surface) => {
      surface.render(FILES);
      await expectCollapsed("src/alpha/first.ts", true);
      fireEvent.click(
        within(navigator()).getByRole("button", {
          name: "Show changes in src/alpha/first.ts",
        }),
      );
      await expectCollapsed("src/alpha/first.ts", false);
    },
  },
  {
    name: "фильтр по пути оставляет только подходящие файлы",
    run: async (surface) => {
      surface.render(FILES);
      fireEvent.change(
        within(navigator()).getByRole("searchbox", {
          name: "Filter changed files by path",
        }),
        { target: { value: "*.md" } },
      );
      await waitFor(() =>
        assert(
          screen.queryByRole("region", { name: "src/alpha/second.ts" }) ===
            null,
          "отфильтрованный файл остался в списке",
        ),
      );
      card("docs/notes.md");
    },
  },
];
