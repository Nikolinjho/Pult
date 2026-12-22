import { formatPendingInteractionSummary } from "@pult/core-ui";
import {
  isApprovalPendingInteractionPayload,
  isUserQuestionPendingInteractionPayload,
  type InterfaceLanguage,
  type PendingInteraction,
} from "@pult/domain";
import { localizeTitleLabel } from "@/components/thread/timeline/timeline-title-language";
import { translateRussian } from "@/lib/i18n";

export function pendingInteractionSummary(
  interaction: PendingInteraction,
  language: InterfaceLanguage,
): string {
  const summary = formatPendingInteractionSummary({ interaction });
  if (language !== "ru") return summary;
  const { payload } = interaction;
  if (isUserQuestionPendingInteractionPayload(payload)) {
    return payload.questions.length === 0 ? translateRussian(summary) : summary;
  }
  if (!isApprovalPendingInteractionPayload(payload) || payload.reason) {
    return summary;
  }
  switch (payload.subject.kind) {
    case "command":
      return summary;
    case "tool_use":
      return localizeTitleLabel(summary, "presentation", language, {
        kind: "tool",
        name: payload.subject.tool,
      });
    case "permission_grant":
      return payload.subject.toolName ?? translateRussian(summary);
    case "file_change":
    case "plan":
      return translateRussian(summary);
  }
}
