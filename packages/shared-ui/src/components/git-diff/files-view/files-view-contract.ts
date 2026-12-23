import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  getUiPreferenceDefault,
  UI_PREFERENCE_KEYS,
  type UiPreferenceEntries,
} from "@pult/domain";
import type { PluginSdkTestFakes } from "@pult/plugin-sdk/testing/app";
import { COMPACT_VIEWPORT_QUERY } from "../../ui/hooks/use-compact-viewport";
import {
  DIFF_NAVIGATOR_SIZE_KEY,
  type StoredDiffNavigatorSize,
} from "./diff-navigator-size";

export interface DiffFilesContractFile {
  path: string;
  viewed: boolean;
}

export interface DiffFilesContractRenderOptions {
  navigatorSize?: StoredDiffNavigatorSize;
}

export interface DiffFilesContractSurface {
  render(
    files: readonly DiffFilesContractFile[],
    options?: DiffFilesContractRenderOptions,
  ): void;
  viewedChanges(): readonly { path: string; viewed: boolean }[];
  navigatorSizeWrites(): readonly StoredDiffNavigatorSize[];
}

const DEFAULT_NAVIGATOR_SIZE: StoredDiffNavigatorSize = {
  stackedHeight: null,
  sideWidth: null,
};

export function createDiffFilesContractPreferences(
  options: DiffFilesContractRenderOptions = {},
) {
  const writes: StoredDiffNavigatorSize[] = [];
  const value = options.navigatorSize ?? DEFAULT_NAVIGATOR_SIZE;
  const preferences = Object.fromEntries(
    UI_PREFERENCE_KEYS.map((key) => [
      key,
      {
        revision: 1,
        value:
          key === DIFF_NAVIGATOR_SIZE_KEY ? value : getUiPreferenceDefault(key),
      },
    ]),
  ) as UiPreferenceEntries;
  const sdk: PluginSdkTestFakes = {
    system: {
      uiPreferences: {
        list: async () => ({ preferences }),
        set: async (args) => {
          if (args.key === DIFF_NAVIGATOR_SIZE_KEY) {
            writes.push(args.value as StoredDiffNavigatorSize);
          }
          return { key: args.key, revision: 2, value: args.value };
        },
      },
    },
  };
  return {
    writes,
    slotOptions: {
      uiPreferences: { [DIFF_NAVIGATOR_SIZE_KEY]: value },
      sdk,
    },
  };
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

const NARROW_VIEW = { width: 400, height: 800 };
const WIDE_VIEW = { width: 1000, height: 800 };

async function withViewSize(
  size: { width: number; height: number },
  run: () => Promise<void>,
): Promise<void> {
  const prototype = HTMLElement.prototype;
  const width = Object.getOwnPropertyDescriptor(prototype, "clientWidth");
  const height = Object.getOwnPropertyDescriptor(prototype, "clientHeight");
  const measured = (element: HTMLElement, value: number) =>
    element.hasAttribute("data-navigator-layout") ? value : 0;
  Object.defineProperty(prototype, "clientWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return measured(this, size.width);
    },
  });
  Object.defineProperty(prototype, "clientHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return measured(this, size.height);
    },
  });
  try {
    await run();
  } finally {
    if (width) Object.defineProperty(prototype, "clientWidth", width);
    if (height) Object.defineProperty(prototype, "clientHeight", height);
  }
}

async function withCompactViewport(run: () => Promise<void>): Promise<void> {
  const original = Object.getOwnPropertyDescriptor(window, "matchMedia");
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query === COMPACT_VIEWPORT_QUERY,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
  try {
    await withViewSize(NARROW_VIEW, run);
  } finally {
    if (original) Object.defineProperty(window, "matchMedia", original);
    else Reflect.deleteProperty(window, "matchMedia");
  }
}

function navigatorToggle(): HTMLElement {
  return within(navigator()).getByRole("button", { name: /^Files: / });
}

function navigatorFile(path: string): HTMLElement | null {
  return within(navigator()).queryByRole("button", {
    name: `Show changes in ${path}`,
  });
}

function resizeHandle(): HTMLElement {
  return screen.getByRole("separator", { name: "Resize changed files" });
}

async function expectNavigatorSize(
  dimension: "height" | "maxHeight" | "width",
  pixels: number,
) {
  await waitFor(() => {
    const actual = navigator().style[dimension];
    assert(
      actual === `${pixels}px`,
      `${dimension} навигатора ${actual}, ожидалось ${pixels}px`,
    );
    assert(
      resizeHandle().getAttribute("aria-valuenow") === String(pixels),
      "aria-valuenow ручки не совпадает с размером навигатора",
    );
  });
}

async function expectLastWrite(
  surface: DiffFilesContractSurface,
  expected: StoredDiffNavigatorSize,
) {
  await waitFor(() => {
    const last = surface.navigatorSizeWrites().at(-1);
    assert(
      last?.stackedHeight === expected.stackedHeight &&
        last.sideWidth === expected.sideWidth,
      `сохранён размер ${JSON.stringify(last)}, ожидался ${JSON.stringify(expected)}`,
    );
  });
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
      const checkbox = within(card("src/alpha/first.ts")).getByRole(
        "checkbox",
        {
          name: "Viewed src/alpha/first.ts",
        },
      );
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
    name: "на телефоне список файлов свёрнут в строку и не занимает место кода",
    run: (surface) =>
      withCompactViewport(async () => {
        surface.render(FILES);
        await waitFor(() =>
          assert(
            navigatorToggle().getAttribute("aria-expanded") === "false",
            "список файлов на телефоне должен быть свёрнут",
          ),
        );
        await waitFor(() =>
          within(navigator()).getByText(/Viewed\s+1\s+of\s+3/),
        );
        assert(
          navigatorFile("docs/notes.md") === null,
          "свёрнутый список показывает файлы",
        );
        assert(
          navigator().style.height === "",
          "у строки задана высота списка",
        );
        assert(
          screen.queryByRole("separator", { name: "Resize changed files" }) ===
            null,
          "у свёрнутого списка осталась ручка размера",
        );
        card("docs/notes.md");
      }),
  },
  {
    name: "на телефоне выбор файла раскрывает карточку и сворачивает список",
    run: (surface) =>
      withCompactViewport(async () => {
        surface.render(FILES);
        await waitFor(() => navigatorToggle());
        fireEvent.click(navigatorToggle());
        await expectNavigatorSize("maxHeight", 560);
        assert(
          navigator().style.height === "",
          "высота списка на телефоне должна следовать за файлами",
        );
        const file = navigatorFile("src/alpha/first.ts");
        if (file === null) throw new Error("файл не появился в списке");
        fireEvent.click(file);
        await expectCollapsed("src/alpha/first.ts", false);
        assert(
          navigatorToggle().getAttribute("aria-expanded") === "false",
          "список не свернулся после выбора файла",
        );
        assert(
          document.activeElement === navigatorToggle(),
          "фокус потерян после выбора файла",
        );
      }),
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
  {
    name: "навигатор над диффом по умолчанию высотой 18rem, ручка горизонтальная",
    run: (surface) =>
      withViewSize(NARROW_VIEW, async () => {
        surface.render(FILES);
        await expectNavigatorSize("height", 288);
        const handle = resizeHandle();
        assert(
          handle.getAttribute("aria-orientation") === "horizontal",
          "ручка над диффом должна быть горизонтальной",
        );
        assert(
          handle.getAttribute("aria-valuemin") === "96" &&
            handle.getAttribute("aria-valuemax") === "560",
          "пределы высоты не 6rem и 70% вида",
        );
      }),
  },
  {
    name: "навигатор сбоку по умолчанию шириной 45% вида, но не шире 27rem",
    run: (surface) =>
      withViewSize(WIDE_VIEW, async () => {
        surface.render(FILES);
        await expectNavigatorSize("width", 432);
        const handle = resizeHandle();
        assert(
          handle.getAttribute("aria-orientation") === "vertical",
          "ручка сбоку должна быть вертикальной",
        );
        assert(
          handle.getAttribute("aria-valuemin") === "160" &&
            handle.getAttribute("aria-valuemax") === "600",
          "пределы ширины не 10rem и 60% вида",
        );
      }),
  },
  {
    name: "перетаскивание ручки меняет высоту и сохраняет её в настройку",
    run: (surface) =>
      withViewSize(NARROW_VIEW, async () => {
        surface.render(FILES, {
          navigatorSize: { stackedHeight: null, sideWidth: 500 },
        });
        await expectNavigatorSize("height", 288);
        const handle = resizeHandle();
        await act(async () => {
          fireEvent.pointerDown(handle, { button: 0, clientY: 300 });
          fireEvent.pointerMove(handle, { clientY: 360 });
        });
        await expectNavigatorSize("height", 348);
        await act(async () => {
          fireEvent.pointerUp(handle, { clientY: 360 });
        });
        await expectLastWrite(surface, { stackedHeight: 348, sideWidth: 500 });
        await expectNavigatorSize("height", 348);
      }),
  },
  {
    name: "перетаскивание не выходит за пределы вида",
    run: (surface) =>
      withViewSize(NARROW_VIEW, async () => {
        surface.render(FILES);
        const handle = resizeHandle();
        await act(async () => {
          fireEvent.pointerDown(handle, { button: 0, clientY: 300 });
          fireEvent.pointerMove(handle, { clientY: 2_000 });
          fireEvent.pointerUp(handle, { clientY: 2_000 });
        });
        await expectLastWrite(surface, { stackedHeight: 560, sideWidth: null });
        await act(async () => {
          fireEvent.pointerDown(handle, { button: 0, clientY: 560 });
          fireEvent.pointerMove(handle, { clientY: -2_000 });
          fireEvent.pointerUp(handle, { clientY: -2_000 });
        });
        await expectLastWrite(surface, { stackedHeight: 96, sideWidth: null });
      }),
  },
  {
    name: "сохранённая ширина применяется сбоку, стрелки клавиатуры её меняют",
    run: (surface) =>
      withViewSize(WIDE_VIEW, async () => {
        surface.render(FILES, {
          navigatorSize: { stackedHeight: 200, sideWidth: 500 },
        });
        await expectNavigatorSize("width", 500);
        await act(async () => {
          fireEvent.keyDown(resizeHandle(), { key: "ArrowRight" });
        });
        await expectLastWrite(surface, { stackedHeight: 200, sideWidth: 516 });
        await expectNavigatorSize("width", 516);
        await act(async () => {
          fireEvent.keyDown(resizeHandle(), { key: "ArrowLeft" });
        });
        await expectLastWrite(surface, { stackedHeight: 200, sideWidth: 500 });
      }),
  },
  {
    name: "сохранённый размер больше вида ужимается до предела",
    run: (surface) =>
      withViewSize(NARROW_VIEW, async () => {
        surface.render(FILES, {
          navigatorSize: { stackedHeight: 3_000, sideWidth: null },
        });
        await expectNavigatorSize("height", 560);
      }),
  },
  {
    name: "двойной клик по ручке сбрасывает размер к умолчанию",
    run: (surface) =>
      withViewSize(NARROW_VIEW, async () => {
        surface.render(FILES, {
          navigatorSize: { stackedHeight: 200, sideWidth: 500 },
        });
        await expectNavigatorSize("height", 200);
        await act(async () => {
          fireEvent.doubleClick(resizeHandle());
        });
        await expectLastWrite(surface, { stackedHeight: null, sideWidth: 500 });
        await expectNavigatorSize("height", 288);
      }),
  },
];
