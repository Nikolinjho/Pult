// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useRef } from "react";
import type { SelectedLineRange } from "@pierre/diffs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  usePierreLineSelectionActions,
  type PierreLineSelectionActions,
} from "./PierreLineSelectionActions";

afterEach(cleanup);

const RANGE: SelectedLineRange = { start: 4, end: 4, side: "additions" };

function Harness({
  onCommentRequest,
  onSelectionAddToChat,
  expose,
}: {
  onCommentRequest?: (range: SelectedLineRange) => void;
  onSelectionAddToChat?: (text: string) => void;
  expose: (actions: PierreLineSelectionActions) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const actions = usePierreLineSelectionActions({
    buildSelectionText: () => "+const sample = 1;",
    containerRef,
    enabled: true,
    onCommentRequest,
    onSelectionAddToChat,
  });
  expose(actions);
  return <div ref={containerRef}>{actions.menu}</div>;
}

function renderHarness(props: {
  onCommentRequest?: (range: SelectedLineRange) => void;
  onSelectionAddToChat?: (text: string) => void;
}) {
  let current: PierreLineSelectionActions | null = null;
  render(
    <Harness
      {...props}
      expose={(actions) => {
        current = actions;
      }}
    />,
  );
  return () => {
    if (current === null) throw new Error("harness did not render");
    return current;
  };
}

describe("usePierreLineSelectionActions с комментариями", () => {
  it("кнопка + сразу запрашивает комментарий и не открывает меню", () => {
    const onCommentRequest = vi.fn();
    const actions = renderHarness({
      onCommentRequest,
      onSelectionAddToChat: vi.fn(),
    });
    act(() => {
      actions().onGutterUtilityClick(RANGE);
      actions().onLineSelectionEnd(RANGE);
    });
    expect(onCommentRequest).toHaveBeenCalledWith(RANGE);
    expect(screen.queryByRole("button", { name: "Comment" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add to chat" })).toBeNull();
  });

  it("выбор строк по номерам открывает меню с Comment и Add to chat", () => {
    const onCommentRequest = vi.fn();
    const actions = renderHarness({
      onCommentRequest,
      onSelectionAddToChat: vi.fn(),
    });
    act(() => {
      actions().onLineSelectionStart(RANGE);
      actions().onLineSelectionEnd(RANGE);
    });
    expect(screen.getByRole("button", { name: "Add to chat" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    expect(onCommentRequest).toHaveBeenCalledWith(RANGE);
    expect(screen.queryByRole("button", { name: "Comment" })).toBeNull();
  });

  it("без комментариев кнопка + по-прежнему открывает Add to chat", () => {
    const actions = renderHarness({ onSelectionAddToChat: vi.fn() });
    act(() => {
      actions().onGutterUtilityClick(RANGE);
    });
    expect(screen.getByRole("button", { name: "Add to chat" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Comment" })).toBeNull();
  });

  it("без комментариев выбор по номерам строк не открывает меню", () => {
    const actions = renderHarness({ onSelectionAddToChat: vi.fn() });
    act(() => {
      actions().onLineSelectionStart(RANGE);
      actions().onLineSelectionEnd(RANGE);
    });
    expect(screen.queryByRole("button", { name: "Add to chat" })).toBeNull();
  });
});
