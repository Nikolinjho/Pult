import { useRef, useState } from "react";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@pult/shared-ui/popover";
import { SIDEBAR_FOOTER_ACTION_CLASS } from "@pult/shared-ui/sidebar-row-classes";
import { CopyButton } from "@/components/ui/copy-button";
import { EventCodeBlock } from "@/components/ui/event-code-block";
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar.js";
import { openUrlInExternalBrowser } from "@/lib/url-open-routing";
import type { AppUpdateNotice } from "./app-update-notice-model";
import { useAppUpdateNotice } from "./useAppUpdateNotice";

const UPDATE_BADGE_CLASS = cn(
  SIDEBAR_FOOTER_ACTION_CLASS,
  "w-auto! max-w-full gap-1.5 rounded-full bg-sidebar-accent px-2 text-xs text-sidebar-foreground [&>[data-icon-root]]:opacity-100",
  "hover:bg-sidebar-border hover:text-sidebar-foreground active:bg-sidebar-border",
);

const UPDATE_CARD_CLASS =
  "w-76 p-3 text-xs max-md:pointer-coarse:px-4 max-md:pointer-coarse:pb-4";

const UPDATE_CARD_LINK_CLASS = cn(
  "shrink-0 cursor-pointer text-foreground underline decoration-muted-foreground/60 underline-offset-3 hover:decoration-current",
  "max-md:pointer-coarse:-my-3 max-md:pointer-coarse:py-3",
);

export function appUpdateBadgeLabel(notice: AppUpdateNotice): string {
  return `Обновление ${notice.version}`;
}

export function SidebarUpdateNotice() {
  const { notice, skip } = useAppUpdateNotice();
  if (notice === null) return null;
  return <SidebarUpdateBadge notice={notice} onSkip={skip} />;
}

interface SidebarUpdateBadgeProps {
  notice: AppUpdateNotice;
  onSkip: () => void;
}

export function SidebarUpdateBadge({
  notice,
  onSkip,
}: SidebarUpdateBadgeProps) {
  const [open, setOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const label = appUpdateBadgeLabel(notice);
  const { releaseUrl } = notice;
  return (
    <SidebarMenuItem className="ml-auto min-w-0 shrink">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <SidebarMenuButton
            aria-label={label}
            data-testid="sidebar-update-badge"
            className={UPDATE_BADGE_CLASS}
          >
            <Icon name="Download" />
            <span className="min-w-0 truncate">{label}</span>
          </SidebarMenuButton>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          sideOffset={8}
          mobileTitle="Обновление"
          autoFocusRef={cardRef}
          data-testid="sidebar-update-card"
          className={UPDATE_CARD_CLASS}
        >
          <div ref={cardRef} tabIndex={-1} className="outline-none">
            <div className="flex items-center gap-3">
              <span className="min-w-0 flex-1 truncate text-sm font-medium">
                {`Pult ${notice.version}`}
                <span className="font-normal text-muted-foreground">
                  {` · у тебя ${notice.currentVersion}`}
                </span>
              </span>
              {releaseUrl === null ? null : (
                <button
                  type="button"
                  className={UPDATE_CARD_LINK_CLASS}
                  onClick={() => openUrlInExternalBrowser(releaseUrl)}
                >
                  Что нового
                </button>
              )}
            </div>
            {notice.upgradeCommand === "" ? null : (
              <div className="relative mt-3">
                <EventCodeBlock className="pr-9">
                  {notice.upgradeCommand}
                </EventCodeBlock>
                <CopyButton
                  text={notice.upgradeCommand}
                  successMessage="Команда скопирована"
                  label="Скопировать команду"
                  className="absolute top-1 right-1"
                />
              </div>
            )}
            <Button
              variant="outline"
              size="sm"
              className="mt-3 h-7 w-full max-md:pointer-coarse:mt-4 max-md:pointer-coarse:h-9"
              onClick={() => {
                setOpen(false);
                onSkip();
              }}
            >
              Пропустить версию
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </SidebarMenuItem>
  );
}
