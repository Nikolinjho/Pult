// @vitest-environment jsdom
import { Editor, EditorContent } from "@tiptap/react";
import { renderSlot } from "@pult/plugin-sdk/testing/app";
import { cleanup, fireEvent, screen, act } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { promptEditorExtensions } from "./prompt-editor-extensions";
import {
  promptEditorContentFromValue,
  promptEditorValueFromDoc,
} from "./prompt-editor-serialization";

afterEach(cleanup);

it.each([
  ["ru", "Удалить цитату"],
  ["en", "Remove quote"],
] as const)(
  "удаляет только выбранную цитату и поддерживает отмену (%s)",
  async (language, label) => {
    const text = "> One\n\nAnswer\n> Two\n\nMore";
    const editor = new Editor({
      extensions: promptEditorExtensions({ getPlaceholder: () => "" }),
      content: promptEditorContentFromValue({ text, mentions: [] }),
    });
    try {
      renderSlot(
        { component: () => <EditorContent editor={editor} /> },
        {},
        {
          pluginId: "pult--composer",
          uiPreferences: { "appearance.language": language },
        },
      );
      const buttons = await screen.findAllByRole("button", { name: label });
      const before = promptEditorValueFromDoc(editor.state.doc);
      fireEvent.click(buttons[1]!);
      expect(promptEditorValueFromDoc(editor.state.doc).text).toBe(
        "> One\n\nAnswer\nMore",
      );
      act(() => {
        editor.commands.undo();
      });
      expect(promptEditorValueFromDoc(editor.state.doc)).toEqual(before);
    } finally {
      editor.destroy();
    }
  },
);
