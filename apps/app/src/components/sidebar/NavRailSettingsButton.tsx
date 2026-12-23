import { useTranslate } from "@/lib/i18n";
import { useNavigate } from "react-router-dom";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@pult/shared-ui/tooltip";
import { SIDEBAR_RAIL_BUTTON_CLASS } from "@pult/shared-ui/sidebar-row-classes";
import { useAppCommandShortcut } from "@/components/commands/AppCommandProvider";

export function NavRailSettingsButton({
  isSettingsActive,
  settingsRoutePath,
}: {
  isSettingsActive: boolean;
  settingsRoutePath: string;
}) {
  const navigate = useNavigate();
  const t = useTranslate();
  const settingsShortcut = useAppCommandShortcut("settings.open");
  const label = settingsShortcut
    ? `${t("Settings")} (${settingsShortcut.label})`
    : t("Settings");
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-nav-rail-control=""
          data-nav-rail-settings=""
          aria-label={label}
          aria-current={isSettingsActive ? "page" : undefined}
          aria-keyshortcuts={settingsShortcut?.ariaKeyshortcuts}
          className={cn(
            SIDEBAR_RAIL_BUTTON_CLASS,
            "my-1 max-md:pointer-coarse:my-0",
          )}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey) {
              window.open(settingsRoutePath, "_blank", "noopener,noreferrer");
              return;
            }
            if (!isSettingsActive) void navigate(settingsRoutePath);
          }}
        >
          <Icon name="Settings" aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}
