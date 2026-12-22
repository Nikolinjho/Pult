import type { ThreadTimelineActivePromptMode } from "@pult/domain";
import { CollapsibleStackCard } from "@/components/promptbox/banner/CollapsibleStackCard";
import { useTranslate } from "@/lib/i18n";

interface ThreadPromptModeCardProps {
  activePromptMode: ThreadTimelineActivePromptMode | null;
  onExitPlanMode?: () => Promise<void>;
}

export function ThreadPromptModeCard({
  activePromptMode,
  onExitPlanMode,
}: ThreadPromptModeCardProps) {
  const t = useTranslate();
  if (activePromptMode?.mode !== "plan") {
    return null;
  }
  const promptText = activePromptMode.prompt.trim();
  const hasPrompt = promptText.length > 0;

  return (
    <CollapsibleStackCard
      label={t("Plan")}
      title={t("Plan")}
      icon="ListTodo"
      isActive
      {...(onExitPlanMode
        ? {
            dismiss: {
              label: t("Exit plan mode"),
              failureMessage: t("Failed to exit Plan mode."),
              onDismiss: onExitPlanMode,
            },
          }
        : {})}
    >
      <div className="px-3 pb-2.5 pt-2">
        <p
          className="whitespace-pre-wrap text-xs leading-relaxed text-foreground/90"
          title={promptText}
        >
          {hasPrompt ? promptText : t("No prompt text.")}
        </p>
      </div>
    </CollapsibleStackCard>
  );
}
