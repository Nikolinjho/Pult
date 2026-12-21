// @vitest-environment jsdom

import { createRef } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ComposerEditorSlot } from "./ComposerEditorSlot";

afterEach(cleanup);

it("сохраняет цвет подсказки пустого редактора без дополнительной прозрачности", () => {
  const { container } = render(
    <ComposerEditorSlot
      editor={null}
      scrollContainerRef={createRef<HTMLDivElement>()}
      inputLocked={false}
      isCompactLayout={false}
      minHeight={48}
      layout="thread"
      resolveMentionLink={undefined}
    />,
  );
  const content = container.querySelector("[data-promptbox-editor-content]");
  const placeholder = "[&_.ProseMirror_p.is-editor-empty:first-child::before]";
  expect(
    content?.classList.contains(`${placeholder}:text-subtle-foreground`),
  ).toBe(true);
  expect(content?.className).not.toContain(`${placeholder}:opacity-`);
});
