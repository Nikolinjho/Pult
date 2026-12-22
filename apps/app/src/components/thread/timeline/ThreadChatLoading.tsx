import { CHAT_COLUMN_MAX_WIDTH_CLASS } from "@/components/ui/chat-column";
import type { ReactNode } from "react";
import { Skeleton } from "@pult/shared-ui/skeleton";
import { cn } from "@pult/shared-ui/lib/utils";
import { ConversationTimeline } from "@/components/ui/conversation.js";
import { useTranslate } from "@/lib/i18n";

export function ThreadTimelinePanelLoadingSkeleton() {
  return (
    <div className="space-y-2 px-2 pt-2">
      <Skeleton className="h-4 w-3/4 rounded-sm" />
      <Skeleton className="h-4 w-2/3 rounded-sm" />
      <Skeleton className="h-4 w-1/2 rounded-sm" />
    </div>
  );
}

export function ThreadChatLoadingBody({
  leadingContent,
  variant,
}: {
  leadingContent: ReactNode;
  variant: "full" | "compact" | "timeline";
}) {
  const t = useTranslate();
  return (
    <div
      role="status"
      aria-label={t("Loading conversation")}
      className={cn(
        variant === "timeline"
          ? "px-2 pb-3 pt-3"
          : variant === "full"
            ? `mx-auto w-full ${CHAT_COLUMN_MAX_WIDTH_CLASS} px-4 pb-3 pt-4`
            : "px-2 pb-3 pt-4",
      )}
    >
      <ConversationTimeline>
        {leadingContent}
        <ThreadTimelinePanelLoadingSkeleton />
      </ConversationTimeline>
    </div>
  );
}
