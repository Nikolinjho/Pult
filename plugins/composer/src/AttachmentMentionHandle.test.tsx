// @vitest-environment jsdom
import type {
  ComposerAttachment,
  ComposerMention,
  ExperimentalComposerRendererApi,
} from "@pult/plugin-sdk/app";
import { renderSlot } from "@pult/plugin-sdk/testing/app";
import type { TiptapEditorHTMLElement } from "@tiptap/core";
import { undoDepth } from "@tiptap/pm/history";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ComposerLanguage } from "./language";
import { PromptBoxInternal } from "./PromptBoxInternal";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const file: ComposerAttachment = {
  type: "localFile",
  path: "uploads/notes.csv",
  name: "notes.csv",
  sourceProjectId: "source",
};
const text = "Сравни с эталоном";
const mention = { kind: "attachment", label: file.name, path: file.path };
const pointer = { pointerId: 7, isPrimary: true, button: 0, clientY: 20 };

async function setup({
  language = "ru",
  value = text,
  items = [file],
  mentions = [],
  locked = false,
}: {
  language?: "en" | "ru";
  value?: string;
  items?: ComposerAttachment[];
  mentions?: ComposerMention[];
  locked?: boolean;
} = {}) {
  const open = vi.fn();
  const submit = vi.fn();
  const update = vi.fn();
  const renderer: ExperimentalComposerRendererApi = {
    input: {
      surface: "thread",
      autoFocus: false,
      mentionTriggers: ["@"],
      commandTriggers: [],
      mentionMenuPlacement: "top",
      resolveMentionLink: () => open,
      submission: {
        enter: {
          kind: "send",
          requiresInput: true,
          shortcut: { ariaKeyshortcuts: "Enter", label: "Enter" },
          run: submit,
        },
        modifier: null,
        showModifierInMenu: false,
      },
      attachments: {
        items,
        pendingUploads: [{ id: "pending", file: new File(["a"], "draft.txt") }],
        onUpdate: update,
      },
    },
    inputLocked: locked,
    focusComposerShortcut: null,
    decorationSources: [],
    threadLinks: { parse: () => null, cached: () => null, resolve: vi.fn() },
    clipboard: { readMessage: () => null, readMessageImage: vi.fn() },
    dispatchAppCommandKey: () => false,
    showError: vi.fn(),
    attachmentSrc: (path) => path,
  };
  const slot = renderSlot(
    {
      component: () => (
        <ComposerLanguage>
          <PromptBoxInternal {...renderer.input} />
        </ComposerLanguage>
      ),
    },
    {},
    {
      pluginId: "pult--composer",
      uiPreferences: { "appearance.language": language },
      composer: { text: value, attachments: items, mentions },
      composerRenderer: renderer,
    },
  );
  const box: TiptapEditorHTMLElement = await screen.findByRole("textbox");
  const editor = box.editor!;
  const preview = () => box.querySelector(".prompt-attachment-preview");
  return { slot, editor, box, preview, submit, update, open };
}

async function startDrag() {
  const result = await setup();
  const { editor, box } = result;
  const source = screen.getByRole("button", { name: file.name });
  source.setPointerCapture = vi.fn();
  const bounds = new DOMRect(0, 0, 200, 60);
  vi.spyOn(
    box.closest("[data-promptbox-editor-scroll]")!,
    "getBoundingClientRect",
  ).mockReturnValue(bounds);
  vi.spyOn(box, "getBoundingClientRect").mockReturnValue(bounds);
  const position = vi
    .spyOn(editor.view, "posAtCoords")
    .mockImplementation(({ left }) => ({
      pos: left < 80 ? 8 : 10,
      inside: 0,
    }));
  act(() => {
    editor.commands.setTextSelection({ from: 1, to: 7 });
  });
  const initialDepth = undoDepth(editor.state);
  fireEvent.pointerDown(source, { ...pointer, clientX: 10, clientY: 90 });
  const move = (clientX: number) =>
    fireEvent.pointerMove(source, { ...pointer, clientX });
  const release = (clientX: number) =>
    fireEvent.pointerUp(source, { ...pointer, clientX });
  return { ...result, source, move, release, position, initialDepth };
}

it("раздвигает текст в обе стороны и вставляет только при отпускании, сохраняя выделенные слова и вложение", async () => {
  const {
    slot,
    editor,
    box,
    preview,
    source,
    open,
    move,
    release,
    update,
    initialDepth,
  } = await startDrag();
  const original = slot.composer.draft;
  const line = () =>
    screen
      .getByRole("button", { name: "Упомянуть notes.csv" })
      .querySelector("path")
      ?.getAttribute("d");
  move(64);
  expect(preview()?.textContent).toBe("@notes.csv");
  expect(box.textContent).toBe("Сравни @notes.csvс эталоном");
  const before = line();
  expect(before).toBeTruthy();
  move(110);
  expect(box.textContent).toBe("Сравни с @notes.csvэталоном");
  expect(line()).not.toBe(before);
  move(64);
  expect(line()).toBe(before);
  expect(slot.composer.draft).toEqual(original);
  expect(undoDepth(editor.state)).toBe(initialDepth);
  release(64);
  fireEvent.click(source, { detail: 1 });
  expect(open).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
  expect(preview()).toBeNull();
  expect(line()).toBeUndefined();
  expect(slot.composer.draft).toEqual({
    text: "Сравни @notes.csv с эталоном",
    mentions: [{ ...mention, from: 7, to: 17 }],
    attachments: [file],
  });
  expect(undoDepth(editor.state)).toBe(initialDepth + 1);
  act(() => {
    editor.commands.undo();
  });
  expect(slot.composer.draft).toEqual(original);
  act(() => {
    editor.commands.redo();
  });
  expect(slot.composer.draft.mentions).toHaveLength(1);
  fireEvent.click(source);
  expect(open).toHaveBeenCalledOnce();
});

it.each([
  "вне поля",
  "Esc",
  "pointercancel",
  "lostpointercapture",
  "потеря фокуса",
  "нет позиции",
])(
  "отменяет перенос без изменения черновика и истории (%s)",
  async (reason) => {
    const {
      editor,
      source,
      move,
      release,
      preview,
      position,
      slot,
      initialDepth,
    } = await startDrag();
    move(64);
    expect(preview()).toBeTruthy();
    if (reason === "Esc")
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    if (reason === "pointercancel") fireEvent.pointerCancel(source, pointer);
    if (reason === "lostpointercapture")
      fireEvent.lostPointerCapture(source, pointer);
    if (reason === "потеря фокуса") fireEvent.blur(window);
    if (reason === "нет позиции") position.mockReturnValue(null);
    release(reason === "вне поля" ? 300 : 64);
    expect(preview()).toBeNull();
    expect(slot.composer.draft).toEqual({
      text,
      mentions: [],
      attachments: [file],
    });
    expect(undoDepth(editor.state)).toBe(initialDepth);
  },
);

it.each([
  ["ru", "Упомянуть notes.csv", "Позиция 3 из 4"],
  ["en", "Mention notes.csv", "Position 3 of 4"],
] as const)(
  "выбирает место стрелками, отменяет по Esc и подтверждает по Enter без отправки (%s)",
  async (language, name, status) => {
    const { slot, editor, preview, submit } = await setup({ language });
    act(() => {
      editor.commands.setTextSelection(1);
    });
    const handle = screen.getByRole("button", { name });
    handle.focus();
    const key = (key: string) => fireEvent.keyDown(handle, { key });
    key("ArrowRight");
    key("ArrowDown");
    expect(screen.getByText(status)).toBeTruthy();
    key("Escape");
    expect(preview()).toBeNull();
    expect(slot.composer.text).toBe(text);
    key(" ");
    key("ArrowRight");
    key("ArrowRight");
    key("ArrowLeft");
    key("Enter");
    expect(slot.composer.text).toBe("Сравни @notes.csv с эталоном");
    expect(submit).not.toHaveBeenCalled();
  },
);

it("не переносит старую позицию в изменённый черновик", async () => {
  const { preview, slot, move, release } = await startDrag();
  move(64);
  await slot.setComposerText("Другой текст");
  expect(preview()).toBeNull();
  release(64);
  expect(slot.composer.text).toBe("Другой текст");
  expect(slot.composer.draft.mentions).toEqual([]);
});

it("исключает изображения, незавершённые загрузки и файлы на машине", async () => {
  await setup({
    items: [
      file,
      { type: "localImage", path: "uploads/p", name: "p.png" },
      { type: "localFile", path: "uploads/r", name: "r.JPG" },
      {
        type: "localFile",
        path: "uploads/q",
        name: "q",
        mimeType: "IMAGE/JPEG",
      },
      { type: "localFile", path: "/docs/a.txt", name: "a.txt", hostId: "host" },
    ],
  });
  const buttons = screen.getAllByRole("button", { name: /^Упомянуть / });
  expect(buttons).toHaveLength(1);
  expect(buttons[0]?.getAttribute("aria-label")).toBe("Упомянуть notes.csv");
});

it("не предлагает вставку в заблокированный редактор", async () => {
  const { editor } = await setup({ locked: true });
  await waitFor(() => expect(editor.isEditable).toBe(false));
  expect(screen.queryByRole("button", { name: /^Упомянуть / })).toBeNull();
});

it.each([
  ["", "@notes.csv "],
  ["Итог", "Итог @notes.csv "],
  ["Итог ", "Итог @notes.csv "],
  ["Первая\nВторая", "Первая\nВторая @notes.csv "],
])(
  "отделяет упоминание пробелом в конце черновика «%s»",
  async (value, expected) => {
    const { slot, editor, preview } = await setup({ value });
    act(() => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });
    const button = screen.getByRole("button", { name: "Упомянуть notes.csv" });
    fireEvent.click(button);
    expect(preview()).toBeTruthy();
    expect(slot.composer.text).toBe(value);
    fireEvent.click(button);
    expect(slot.composer.text).toBe(expected);
    expect(slot.composer.draft.mentions).toHaveLength(1);
  },
);

it("сохраняет упоминание треда рядом с длинным именем файла и пересчитывает границы", async () => {
  const name = "План работ 📝 для первой и второй группы с итогами.csv";
  const thread: ComposerMention = {
    kind: "thread",
    threadId: "t1",
    label: "Задача",
    from: 0,
    to: 10,
  };
  const { editor, slot } = await setup({
    value: "@thread:t1 далее",
    mentions: [thread],
    items: [{ ...file, name }],
  });
  act(() => {
    editor.commands.setTextSelection(1);
  });
  const button = screen.getByRole("button", { name: `Упомянуть ${name}` });
  fireEvent.keyDown(button, { key: "ArrowLeft" });
  fireEvent.keyDown(button, { key: "Enter" });
  expect(slot.composer.text).toBe(`@${name} @thread:t1 далее`);
  expect(slot.composer.draft.mentions).toEqual([
    { ...mention, label: name, from: 0, to: name.length + 1 },
    { ...thread, from: name.length + 2, to: name.length + 12 },
  ]);
});

it("открывает файл по щелчку без перетаскивания и сохраняет фокус в редакторе", async () => {
  const { editor, box, open, slot, preview } = await setup();
  const source = screen.getByRole("button", { name: file.name });
  source.setPointerCapture = vi.fn();
  act(() => {
    editor.view.focus();
  });
  fireEvent.pointerDown(source, { ...pointer, clientX: 10 });
  fireEvent.pointerUp(source, { ...pointer, clientX: 12 });
  fireEvent.click(source, { detail: 1 });
  expect(open).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(box);
  expect(preview()).toBeNull();
  expect(slot.composer.text).toBe(text);
});

it("при прокрутке перемещает конец линии вслед за упоминанием", async () => {
  const { box, preview, move } = await startDrag();
  const handle = screen.getByRole("button", { name: "Упомянуть notes.csv" });
  vi.spyOn(handle, "getBoundingClientRect").mockReturnValue(
    new DOMRect(10, 90, 16, 16),
  );
  move(64);
  vi.spyOn(preview()!, "getBoundingClientRect").mockReturnValue(
    new DOMRect(50, 20, 80, 20),
  );
  fireEvent.scroll(box);
  expect(handle.querySelector("path")?.getAttribute("d")).toMatch(
    /^M8 0 C.+ 80 -50$/,
  );
});

it("возвращает предпросмотр после выхода за край и игнорирует второй указатель", async () => {
  const { source, move, release, preview, slot } = await startDrag();
  move(64);
  move(300);
  expect(preview()).toBeNull();
  move(110);
  fireEvent.pointerUp(source, { ...pointer, pointerId: 8, clientX: 64 });
  expect(preview()).toBeTruthy();
  expect(slot.composer.text).toBe(text);
  release(110);
  expect(slot.composer.text).toBe("Сравни с @notes.csv эталоном");
});

it("отменяет перенос при смене треда", async () => {
  const { slot, move, preview, release } = await startDrag();
  move(64);
  expect(preview()).toBeTruthy();
  await slot.setComposerScope({ kind: "thread", threadId: "second" });
  release(64);
  expect(preview()).toBeNull();
  expect(slot.composer.text).toBe(text);
});

it("оставляет доступной вставку того же документа через @", async () => {
  const { slot, editor, box } = await setup({ value: "Проверь @" });
  act(() => {
    editor.view.focus();
    editor.commands.setTextSelection("Проверь @".length + 1);
  });
  await screen.findByTitle("Вложение: notes.csv");
  fireEvent.keyDown(box, { key: "Enter" });
  expect(slot.composer.draft).toEqual({
    text: "Проверь @notes.csv ",
    mentions: [{ ...mention, from: 8, to: 18 }],
    attachments: [file],
  });
});
