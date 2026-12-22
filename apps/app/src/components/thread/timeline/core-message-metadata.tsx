import { useState } from "react";
import type { ExperimentalMessageMetadataProps } from "@pult/plugin-sdk";
import { usePointerCoarse } from "@pult/shared-ui/hooks/use-pointer-coarse";
import { definePluginApp } from "@/lib/plugin-app-definition";
import { collectCoreContributionSlots } from "@/lib/core-contributions";
import { formatShortMessageTime, MessageTime } from "./message-time.js";
import { useLanguage } from "@/lib/i18n";

function InlineMessageTime({ message }: ExperimentalMessageMetadataProps) {
  const isPointerCoarse = usePointerCoarse();
  const language = useLanguage();
  const [now] = useState(() => new Date());
  if (isPointerCoarse) return null;
  return (
    <MessageTime
      timestamp={message.createdAt}
      label={formatShortMessageTime(message.createdAt, now, language)}
    />
  );
}

export const coreMessageMetadata = collectCoreContributionSlots(
  definePluginApp((app) => {
    app.slots.experimental_messageMetadata({
      id: "time",
      placement: "actionRow",
      component: InlineMessageTime,
    });
  }),
  "messageMetadata",
);
