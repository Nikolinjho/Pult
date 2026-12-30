import { ResourceOverflowMenu } from "@/components/ui/resource-list";

export function AutomationActionsMenu({
  name,
  pending,
  runLabel = "Run now",
  runDisabledReason,
  onRunNow,
  onDelete,
}: {
  name: string;
  pending: boolean;
  runLabel?: string;
  runDisabledReason?: string;
  onRunNow: () => void;
  onDelete: () => void;
}) {
  return (
    <ResourceOverflowMenu
      label={`${name} actions`}
      disabled={pending}
      items={[
        {
          label: runLabel,
          icon: "Play",
          disabled: runDisabledReason !== undefined,
          disabledReason: runDisabledReason,
          onSelect: onRunNow,
        },
        { kind: "separator" },
        {
          label: "Delete",
          icon: "Trash2",
          tone: "destructive",
          onSelect: onDelete,
        },
      ]}
    />
  );
}
