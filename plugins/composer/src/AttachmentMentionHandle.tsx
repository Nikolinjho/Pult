import type { Editor } from "@tiptap/core";
import { experimental_describePromptMention as describePromptMention } from "@pult/plugin-sdk/app";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { isImeComposing } from "@/lib/ime-keyboard";
import { observeSharedResize } from "@/lib/shared-resize-observer";
import { CONTROL_HOVER_TRANSITION } from "@/components/ui/motion";
import { cn } from "@/lib/utils";
import {
  attachmentMentionPositions,
  attachmentPositionAtPoint,
  nearestPositionIndex,
  showAttachmentPreview,
} from "./editor/attachment-mention";
import type { AttachmentMentionSuggestion } from "./mentions/typeahead-suggestions";
import { useTranslate } from "./language";

type FileMention = AttachmentMentionSuggestion["mention"];

export interface AttachmentMentionAction {
  editor: Editor;
  insert: (mention: FileMention, position: number) => void;
}

interface Preview {
  positions: number[];
  index: number;
  element: HTMLElement;
}

function wirePath(source: DOMRect, target: DOMRect, pointerX?: number) {
  const x = source.width / 2;
  const end = target.left + target.width / 2 - source.left;
  const y = target.bottom - source.top;
  const bend = pointerX === undefined ? 0 : (pointerX - source.left - end) / 2;
  return `M${x} 0 C${x} ${y * 0.75} ${end + bend} ${y * 0.25} ${end} ${y}`;
}

export function AttachmentMentionHandle({
  editor,
  insert,
  mention,
  children,
}: AttachmentMentionAction & { mention: FileMention; children: ReactNode }) {
  const t = useTranslate();
  const button = useRef<HTMLButtonElement>(null);
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const preview = useRef<Preview | null>(null);
  const [marker, setMarker] = useState<Preview | null>(null);
  const line = useRef<SVGPathElement>(null);
  const pointerX = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    const source = button.current;
    const path = line.current;
    if (!source || !path || !marker || editor.isDestroyed) return;
    const read = () =>
      wirePath(
        source.getBoundingClientRect(),
        marker.element.getBoundingClientRect(),
        pointerX.current,
      );
    const write = (d: string) => path.setAttribute("d", d);
    const sync = () => write(read());
    sync();
    const stop = observeSharedResize([editor.view.dom, marker.element], {
      read,
      write,
    });
    window.addEventListener("scroll", sync, true);
    return () => {
      window.removeEventListener("scroll", sync, true);
      stop();
    };
  }, [editor, marker]);

  const clearPreview = useCallback(() => {
    if (!preview.current) return;
    preview.current = null;
    if (!editor.isDestroyed) showAttachmentPreview(editor.view, null);
    setMarker(null);
  }, [editor]);

  const cancel = useCallback(() => {
    if (pointer.current) dragged.current = true;
    pointer.current = null;
    clearPreview();
  }, [clearPreview]);

  useLayoutEffect(() => {
    editor.on("update", cancel);
    window.addEventListener("blur", cancel);
    return () => {
      editor.off("update", cancel);
      window.removeEventListener("blur", cancel);
      cancel();
    };
  }, [editor, cancel]);

  function draw(position: number, direction = 0, x?: number) {
    if (editor.isDestroyed || !editor.isEditable || editor.view.composing) {
      cancel();
      return;
    }
    const current = preview.current;
    const positions =
      current?.positions ?? attachmentMentionPositions(editor.state.doc);
    const nearest = nearestPositionIndex(positions, position);
    const index = Math.max(
      0,
      Math.min(positions.length - 1, nearest + direction),
    );
    const at = positions[index];
    if (at === undefined || !button.current) return;
    pointerX.current = x;
    if (!current || current.index !== index) {
      const element = document.createElement("span");
      element.className = cn(
        describePromptMention(mention).className,
        "prompt-attachment-preview pointer-events-none mx-0.5 select-none ring-1 ring-file-accent",
      );
      element.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.className = "truncate";
      label.textContent = `@${mention.label}`;
      element.append(label);
      preview.current = { positions, index, element };
      showAttachmentPreview(editor.view, { at, element });
      if (x === undefined)
        element.scrollIntoView({ block: "nearest", inline: "nearest" });
      setMarker(preview.current);
    } else {
      line.current?.setAttribute(
        "d",
        wirePath(
          button.current.getBoundingClientRect(),
          current.element.getBoundingClientRect(),
          x,
        ),
      );
    }
  }

  function finish() {
    const current = preview.current;
    cancel();
    if (
      !current ||
      editor.isDestroyed ||
      !editor.isEditable ||
      editor.view.composing
    )
      return;
    insert(mention, current.positions[current.index]!);
  }

  function move(event: PointerEvent<HTMLSpanElement>) {
    const start = pointer.current;
    if (!start || start.id !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    if (!dragged.current) {
      if (Math.hypot(x - start.x, y - start.y) < 4) return;
      dragged.current = true;
      button.current?.focus({ preventScroll: true });
    }
    if (editor.isDestroyed || !editor.isEditable) return cancel();
    const pos = attachmentPositionAtPoint(
      editor.view,
      preview.current?.element ?? null,
      x,
      y,
    );
    if (pos === null) clearPreview();
    else draw(pos, 0, x);
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (isImeComposing(event)) return;
    const key = event.key;
    const direction =
      key === "ArrowLeft" || key === "ArrowUp"
        ? -1
        : key === "ArrowRight" || key === "ArrowDown"
          ? 1
          : 0;
    if (key === "Escape" && (pointer.current || preview.current)) {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    } else if (direction || key === "Enter" || key === " ") {
      event.preventDefault();
      event.stopPropagation();
      if (pointer.current || editor.isDestroyed) return;
      const current = preview.current;
      if (current && !direction) {
        if (!event.repeat) finish();
      } else {
        draw(
          current?.positions[current.index] ?? editor.state.selection.head,
          direction,
        );
      }
    }
  }

  const hint = t(
    "Drag into the text or use the arrow keys. Enter inserts the mention. Esc cancels.",
  );
  return (
    <span
      className="inline-flex min-w-0 cursor-grab touch-none select-none items-center gap-1 active:cursor-grabbing"
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0 || pointer.current) return;
        event.preventDefault();
        if (event.target === button.current)
          button.current?.focus({ preventScroll: true });
        else clearPreview();
        dragged.current = false;
        pointer.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
        };
        if (event.target instanceof Element)
          event.target.setPointerCapture(event.pointerId);
      }}
      onPointerMove={move}
      onPointerUp={(event) => {
        if (event.pointerId !== pointer.current?.id) return;
        move(event);
        if (dragged.current) finish();
        else pointer.current = null;
      }}
      onLostPointerCapture={(event) => {
        if (event.pointerId === pointer.current?.id) cancel();
      }}
      onPointerCancel={(event) => {
        if (event.pointerId === pointer.current?.id) cancel();
      }}
      onClickCapture={(event) => {
        if (dragged.current && event.detail !== 0) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        aria-label={t("Mention {file}").replace("{file}", () => mention.label)}
        aria-description={hint}
        title={hint}
        className={cn(
          "relative inline-flex size-4 shrink-0 cursor-grab items-center justify-center rounded-full font-medium hover:bg-state-hover hover:text-file-accent focus-visible:ring-1 focus-visible:ring-ring active:cursor-grabbing max-md:pointer-coarse:size-7",
          CONTROL_HOVER_TRANSITION,
          marker && "text-file-accent",
        )}
        onKeyDown={handleKey}
        onBlur={cancel}
        onClick={() => {
          if (preview.current) finish();
          else if (!editor.isDestroyed) draw(editor.state.selection.head);
        }}
      >
        @
        {marker ? (
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 size-full overflow-visible text-file-accent"
          >
            <path
              ref={line}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              className="motion-safe:transition-[d] motion-safe:duration-150 motion-safe:ease-out"
            />
          </svg>
        ) : null}
      </button>
      {children}
      <span className="sr-only" aria-live="polite">
        {marker &&
          t("Position {n} of {total}")
            .replace("{n}", String(marker.index + 1))
            .replace("{total}", String(marker.positions.length))}
      </span>
    </span>
  );
}
