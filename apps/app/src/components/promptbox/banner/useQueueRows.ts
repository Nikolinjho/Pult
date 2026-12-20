import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "@pult/shared-ui/hooks/use-media-query";
import type { ThreadQueuedMessage } from "@pult/domain";
import type { QueuedMessagesListProps } from "./LazyQueuedMessagesList";

export const QUEUE_EXIT_MS = 170;

export type QueueExit = "send" | "delete";

interface QueueRow {
  message: ThreadQueuedMessage;
  exit: QueueExit | null;
  isProcessing: boolean;
}

function liveRows(
  messages: readonly ThreadQueuedMessage[],
  processingMessageId: string | null,
): QueueRow[] {
  return messages.map((message) => ({
    message,
    exit: null,
    isProcessing: message.id === processingMessageId,
  }));
}

export function useQueueRows({
  queuedMessages,
  expanded,
  inlineEditor,
  processingAction,
  processingMessageId,
  onDelete,
}: QueuedMessagesListProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [dragging, setDragging] = useState(false);
  const [sendTimeId, setSendTimeId] = useState<string | null>(null);
  if (dragging && queuedMessages.length === 0) setDragging(false);
  const sendTimeQueuedMessage =
    sendTimeId === null
      ? null
      : (queuedMessages.find(
          (message) =>
            message.id === sendTimeId && message.state === "scheduled",
        ) ?? null);
  if (sendTimeId !== null && !sendTimeQueuedMessage) setSendTimeId(null);
  const enabled =
    !reducedMotion &&
    !dragging &&
    !inlineEditor &&
    processingAction !== "edit" &&
    sendTimeId === null &&
    (expanded || queuedMessages.length === 0);
  const deletingId = processingAction === "delete" ? processingMessageId : null;
  const [previous, setPrevious] = useState(() => ({
    queuedMessages,
    rows: liveRows(queuedMessages, processingMessageId),
    processingMessageId,
    enabled,
    deletingId,
  }));

  if (
    previous.queuedMessages !== queuedMessages ||
    previous.processingMessageId !== processingMessageId ||
    previous.enabled !== enabled ||
    previous.deletingId !== deletingId
  ) {
    const rows = liveRows(queuedMessages, processingMessageId);
    const threadId = queuedMessages[0]?.threadId;
    if (enabled && previous.enabled) {
      const liveIds = new Set(queuedMessages.map((message) => message.id));
      for (const [index, row] of previous.rows.entries()) {
        const { message } = row;
        if (threadId !== undefined && message.threadId !== threadId) continue;
        if (liveIds.has(message.id)) continue;
        const deleted = message.id === (deletingId ?? previous.deletingId);
        rows.splice(index, 0, {
          ...row,
          exit: row.exit ?? (deleted ? "delete" : "send"),
        });
      }
    }
    setPrevious({
      queuedMessages,
      rows,
      enabled,
      deletingId,
      processingMessageId,
    });
  }

  const handleDelete = useCallback(
    (id: string) => {
      setPrevious((current) => ({ ...current, deletingId: id }));
      onDelete(id);
    },
    [onDelete],
  );
  const finishExit = useCallback((id: string) => {
    setPrevious((current) => ({
      ...current,
      rows: current.rows.filter((row) => row.message.id !== id || !row.exit),
    }));
  }, []);

  return {
    rows: previous.rows,
    finishExit,
    onDelete: handleDelete,
    setDragging,
    sendTimeQueuedMessage,
    setSendTimeQueuedMessageId: setSendTimeId,
  };
}

export function useQueueRowExit(
  id: string,
  exit: QueueExit | null,
  finishExit: (id: string) => void,
) {
  const ref = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    const row = ref.current;
    if (!exit || !row) return;
    const animation = row.animate?.(
      [
        { height: `${row.getBoundingClientRect().height}px`, opacity: 1 },
        {
          height: "0px",
          paddingBlock: "0px",
          borderBottomWidth: "0px",
          opacity: 0,
          transform: `translateX(${exit === "delete" ? -15 : 15}px)`,
        },
      ],
      { duration: QUEUE_EXIT_MS, easing: "ease-out", fill: "forwards" },
    );
    const timer = window.setTimeout(() => finishExit(id), QUEUE_EXIT_MS);
    return () => {
      window.clearTimeout(timer);
      animation?.cancel();
    };
  }, [exit, finishExit, id]);
  return ref;
}
