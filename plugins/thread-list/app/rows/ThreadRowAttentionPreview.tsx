import {
  createContext,
  useContext,
  useState,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { toast } from "sonner";
import { useSdk } from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type {
  AttentionPreview,
  AttentionQuickAction,
} from "../model/attention-preview.js";
import type { SidebarThread } from "../model/sidebar-thread.js";
import { getMutationErrorMessage } from "../ui/mutation-errors.js";

export const AttentionPreviewContext = createContext<ReadonlyMap<
  string,
  AttentionPreview
> | null>(null);

export function useThreadAttentionPreview(
  thread: SidebarThread,
  hiddenThreads: readonly SidebarThread[],
): AttentionPreview | null {
  const previews = useContext(AttentionPreviewContext);
  if (previews === null) return null;
  const own = previews.get(thread.id);
  if (own !== undefined) return own;
  for (const hidden of hiddenThreads) {
    const preview = previews.get(hidden.id);
    if (preview !== undefined) return preview;
  }
  return null;
}

function stopRowNavigation(event: MouseEvent | PointerEvent) {
  event.preventDefault();
  event.stopPropagation();
}

export function ThreadRowAttentionPreview({
  preview,
  indent,
}: {
  preview: AttentionPreview;
  indent: boolean;
}) {
  const sdk = useSdk();
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const run = (action: AttentionQuickAction) => {
    setPendingKey(action.key);
    void sdk.threads.interactions
      .resolve({
        threadId: preview.threadId,
        interactionId: preview.interactionId,
        resolution: action.resolution,
      })
      .catch((error: unknown) => {
        toast.error(
          getMutationErrorMessage({
            error,
            fallbackMessage: "Failed to answer the request.",
          }),
        );
      })
      .finally(() => setPendingKey(null));
  };
  return (
    <span
      data-sidebar-attention-preview=""
      className={cn(
        "flex min-w-0 basis-full items-center gap-1",
        indent && "pl-6",
      )}
    >
      <span
        className="pointer-events-none min-w-0 flex-1 truncate text-xs leading-4 text-muted-foreground"
        title={preview.text}
      >
        {preview.text}
      </span>
      {preview.quickActions.map((action) => (
        <Button
          key={action.key}
          type="button"
          size="sm"
          variant={action.tone === "primary" ? "secondary" : "ghost"}
          disabled={pendingKey !== null}
          aria-label={`${action.label}: ${preview.text}`}
          className="pointer-events-auto relative z-[31] h-5 max-w-24 shrink-0 truncate rounded-sm px-1.5 text-2xs"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            stopRowNavigation(event);
            run(action);
          }}
        >
          {action.label}
        </Button>
      ))}
    </span>
  );
}
