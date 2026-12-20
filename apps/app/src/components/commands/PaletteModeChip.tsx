import { Icon } from "@pult/shared-ui/icon";
import { TabPill } from "@/components/ui/tab-pill";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";

export interface PaletteModeChipProps {
  clearLabel: string;
  icon: Parameters<typeof Icon>[0]["name"];
  label: string;
  onClear: () => void;
  hideShortcut?: boolean;
}

export function PaletteModeChip({
  clearLabel,
  icon,
  label,
  onClear,
  hideShortcut,
}: PaletteModeChipProps) {
  return (
    <span
      className="motion-safe:animate-in motion-safe:zoom-in-75 motion-safe:fade-in motion-safe:duration-200"
      data-palette-mode-chip
      onKeyDown={(event) => {
        if (!isNonImeKey(event, "Escape")) return;
        event.preventDefault();
        event.stopPropagation();
        onClear();
      }}
    >
      <TabPill
        ariaLabel={`${label} search`}
        label={label}
        title={label}
        isActive
        onSelect={() => undefined}
        leadingVisual={<Icon name={icon} aria-hidden />}
        closeAction={{
          onClose: onClear,
          closeLabel: clearLabel,
          tooltip: hideShortcut ? clearLabel : `${clearLabel} (Esc)`,
        }}
      />
    </span>
  );
}
