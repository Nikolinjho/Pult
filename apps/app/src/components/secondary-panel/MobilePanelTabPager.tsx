import { useRef, useState, type ReactNode } from "react";
import { Button } from "@pult/shared-ui/button";
import { COARSE_POINTER_TEXT_SM_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import { CONTEXT_SELECTION_SURFACE_CLASS } from "@pult/shared-ui/context-selection";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@pult/shared-ui/popover";
import { TabPill } from "@/components/ui/tab-pill";
import { fillTemplate, useTranslate } from "@/lib/i18n";
import { MACOS_APP_REGION_NO_DRAG_CLASS } from "@/lib/pult-desktop";

const SWIPE_DISTANCE_PX = 30;
const SWIPE_CLICK_SUPPRESSION_MS = 500;

interface MobilePanelTab {
  id: string;
  label: string;
  ariaLabel: string;
  leadingVisual: ReactNode;
  onSelect: () => void;
  onClose: (() => void) | null;
}

interface MobilePanelTabPagerProps {
  activeTabId: string | null;
  fixedTabs: readonly (Omit<MobilePanelTab, "onClose"> & {
    listLabel: string;
  })[];
  tabs: readonly MobilePanelTab[];
  newTabControl: ReactNode;
}

export function MobilePanelTabPager({
  activeTabId,
  fixedTabs,
  tabs,
  newTabControl,
}: MobilePanelTabPagerProps) {
  const t = useTranslate();
  const [isListOpen, setIsListOpen] = useState(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClickUntil = useRef(0);
  const allTabs = [
    ...fixedTabs.map((tab) => ({ ...tab, onClose: null })),
    ...tabs.map((tab) => ({ ...tab, listLabel: tab.label })),
  ];
  const activeIndex = allTabs.findIndex((tab) => tab.id === activeTabId);
  const activeLabel = allTabs[activeIndex]?.label ?? t("Tabs");

  return (
    <div
      className={`@container/panel-tabs flex min-w-0 flex-1 ${MACOS_APP_REGION_NO_DRAG_CLASS}`}
      data-testid="mobile-panel-tab-pager"
    >
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <div className="hidden shrink-0 items-center gap-1 @min-[19rem]/panel-tabs:flex [&_button]:size-8 max-md:pointer-coarse:[&_button]:size-9">
          {fixedTabs.map((tab) => (
            <TabPill
              compact
              key={tab.id}
              label={tab.label}
              ariaLabel={tab.ariaLabel}
              iconOnly
              leadingVisual={tab.leadingVisual}
              title={tab.label}
              isActive={tab.id === activeTabId}
              onSelect={tab.onSelect}
              closeAction={null}
            />
          ))}
        </div>
        <Popover open={isListOpen} onOpenChange={setIsListOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              data-testid="mobile-panel-tab-trigger"
              data-no-secondary-panel-swipe
              aria-label={fillTemplate(t("{tab}, all tabs"), {
                tab: activeLabel,
              })}
              className={cn(
                "h-8 min-w-0 flex-1 touch-pan-y justify-between gap-1 px-2 font-medium text-foreground max-md:pointer-coarse:h-9",
                COARSE_POINTER_TEXT_SM_CLASS,
              )}
              onTouchStart={(event) => {
                suppressClickUntil.current = 0;
                const touch = event.touches[0];
                touchStart.current =
                  event.touches.length === 1 && touch
                    ? { x: touch.clientX, y: touch.clientY }
                    : null;
              }}
              onTouchCancel={() => {
                touchStart.current = null;
              }}
              onTouchEnd={(event) => {
                const start = touchStart.current;
                touchStart.current = null;
                const touch = event.changedTouches[0];
                if (!start || !touch || activeIndex === -1) return;
                const dx = touch.clientX - start.x;
                const dy = touch.clientY - start.y;
                if (
                  Math.abs(dx) < SWIPE_DISTANCE_PX ||
                  Math.abs(dx) <= Math.abs(dy)
                )
                  return;
                suppressClickUntil.current =
                  Date.now() + SWIPE_CLICK_SUPPRESSION_MS;
                allTabs[activeIndex + (dx < 0 ? 1 : -1)]?.onSelect();
              }}
              onClick={(event) => {
                if (Date.now() >= suppressClickUntil.current) return;
                suppressClickUntil.current = 0;
                event.preventDefault();
              }}
            >
              <span className="min-w-0 truncate">{activeLabel}</span>
              <Icon
                name="ChevronDown"
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            mobileTitle={t("All tabs")}
            className="w-72 p-1 max-md:px-2"
          >
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
              {allTabs.map((tab, index) => (
                <li
                  key={tab.id}
                  className={cn(
                    "flex min-w-0 items-center rounded-md text-foreground",
                    index === activeIndex
                      ? CONTEXT_SELECTION_SURFACE_CLASS
                      : "hover:bg-state-hover",
                    index === fixedTabs.length && index > 0 && "mt-3",
                  )}
                >
                  <button
                    type="button"
                    aria-current={index === activeIndex ? "true" : undefined}
                    className={cn(
                      "flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                      COARSE_POINTER_TEXT_SM_CLASS,
                    )}
                    onClick={() => {
                      setIsListOpen(false);
                      tab.onSelect();
                    }}
                  >
                    <span className="inline-flex size-5 shrink-0 items-center justify-center [&_[data-icon-root]]:size-5">
                      {tab.leadingVisual}
                    </span>
                    <span className="min-w-0 break-words">{tab.listLabel}</span>
                  </button>
                  {tab.onClose === null ? null : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-11 shrink-0 text-muted-foreground"
                      aria-label={fillTemplate(t("Close {tab}"), {
                        tab: tab.label,
                      })}
                      onClick={tab.onClose}
                    >
                      <Icon name="X" aria-hidden />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
        {newTabControl}
      </div>
    </div>
  );
}
