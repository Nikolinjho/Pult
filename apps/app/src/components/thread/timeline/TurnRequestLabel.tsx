import type { TimelineConversationTurnRequest } from "@pult/server-contract";
import { Icon, type IconName } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import { turnRequestLabel } from "@pult/client-core";
import { useLanguage } from "@/lib/i18n";

const RUSSIAN_LABELS: Readonly<Record<string, string>> = {
  Steer: "Уточнение",
  "Steer pending": "Уточнение отправляется",
  "Steer failed": "Уточнение не отправлено",
};

export function useTurnRequestLabel(
  turnRequest: TimelineConversationTurnRequest,
): string | null {
  const language = useLanguage();
  const label = turnRequestLabel(turnRequest);
  return label !== null && language === "ru"
    ? (RUSSIAN_LABELS[label] ?? label)
    : label;
}

interface TurnRequestLabelProps {
  turnRequest: TimelineConversationTurnRequest;
  icon?: IconName;
}

export function TurnRequestLabel({
  turnRequest,
  icon = "CornerDownRight",
}: TurnRequestLabelProps) {
  const label = useTurnRequestLabel(turnRequest);
  if (label === null) {
    return null;
  }
  const isPendingSteer =
    turnRequest.kind === "steer" && turnRequest.status === "pending";
  return (
    <span
      className={cn(
        "shrink-0 whitespace-nowrap text-xs leading-none text-muted-foreground",
        isPendingSteer && "animate-shine",
      )}
    >
      <Icon name={icon} className="mr-1 inline-block size-3 align-middle" />
      {label}
    </span>
  );
}
