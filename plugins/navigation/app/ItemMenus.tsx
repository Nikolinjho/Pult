import { useState, type ReactNode } from "react";
import {
  experimental_SidebarNavigationIcon as SidebarNavigationIcon,
  experimental_useSidebarNavigation,
  experimental_useUiPreference,
  type ExperimentalSidebarNavigationItem,
} from "@pult/plugin-sdk/app";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import { NavigationBadgeMark } from "./badges.js";

export type SidebarNavigationSurface = "rail" | "sidebar";

type MenuSurface = "context" | "dropdown";

function useDisablePlugin(itemId: string) {
  const { actions } = experimental_useSidebarNavigation();
  const [disablePending, setDisablePending] = useState(false);
  return {
    disablePending,
    disable: () => {
      setDisablePending(true);
      actions
        .disablePlugin(itemId)
        .catch(() => {})
        .finally(() => setDisablePending(false));
    },
  };
}

function SidebarNavigationItemMenuItems({
  item,
  surface,
  menu,
  canOpenInSplit,
}: {
  item: ExperimentalSidebarNavigationItem;
  surface: SidebarNavigationSurface;
  menu: MenuSurface;
  canOpenInSplit: boolean;
}) {
  const ru = experimental_useUiPreference("appearance.language") === "ru";
  const { actions } = experimental_useSidebarNavigation();
  const { disablePending, disable } = useDisablePlugin(item.id);
  const Item = menu === "context" ? ContextMenuItem : DropdownMenuItem;
  const Separator =
    menu === "context" ? ContextMenuSeparator : DropdownMenuSeparator;
  const isPluginItem = item.pluginId !== null;
  return (
    <>
      {isPluginItem ? (
        <>
          {canOpenInSplit ? (
            <Item
              onSelect={() => actions.activate(item.id, { target: "split" })}
            >
              <Icon name="Columns2" aria-hidden="true" />
              {ru ? "Открыть в соседней панели" : "Open in split"}
            </Item>
          ) : null}
          <Item onSelect={() => actions.openDetails(item.id)}>
            <Icon name="Info" aria-hidden="true" />
            {ru ? "Подробнее" : "View details"}
          </Item>
          <Separator />
        </>
      ) : null}
      <Item onSelect={() => actions.setVisible(item.id, false)}>
        <Icon name="EyeOff" aria-hidden="true" />
        {ru
          ? surface === "rail"
            ? "Скрыть с панели значков"
            : "Скрыть из боковой панели"
          : `Hide from ${surface}`}
      </Item>
      <Item onSelect={() => actions.openCustomize()}>
        <Icon name="SlidersHorizontal" aria-hidden="true" />
        {ru ? "Настроить навигацию" : "Customize navigation"}
      </Item>
      {isPluginItem ? (
        <>
          <Separator />
          <Item disabled={disablePending} onSelect={disable}>
            <Icon name="Unavailable" aria-hidden="true" />
            {ru ? "Отключить" : "Disable"}
          </Item>
        </>
      ) : null}
    </>
  );
}

export function useSidebarNavigationItemMenuLabel(
  item: ExperimentalSidebarNavigationItem,
): string {
  const ru = experimental_useUiPreference("appearance.language") === "ru";
  if (ru)
    return item.pluginId === null
      ? `Параметры «${item.label}»`
      : `Параметры панели «${item.label}»`;
  return item.pluginId === null
    ? `${item.label} options`
    : `${item.label} panel options`;
}

export function SidebarNavigationItemContextMenu({
  item,
  surface,
  canOpenInSplit,
  onOpenChange,
  children,
}: {
  item: ExperimentalSidebarNavigationItem;
  surface: SidebarNavigationSurface;
  canOpenInSplit: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  children: ReactNode;
}) {
  const label = useSidebarNavigationItemMenuLabel(item);
  return (
    <ContextMenu {...(onOpenChange ? { onOpenChange } : {})}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent aria-label={label}>
        <SidebarNavigationItemMenuItems
          item={item}
          surface={surface}
          menu="context"
          canOpenInSplit={canOpenInSplit}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function SidebarNavigationItemDropdownMenu({
  item,
  surface,
  canOpenInSplit,
  onOpenChange,
  trigger,
}: {
  item: ExperimentalSidebarNavigationItem;
  surface: SidebarNavigationSurface;
  canOpenInSplit: boolean;
  onOpenChange: (isOpen: boolean) => void;
  trigger: ReactNode;
}) {
  const label = useSidebarNavigationItemMenuLabel(item);
  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent
        side="right"
        align="start"
        sideOffset={4}
        aria-label={label}
      >
        <SidebarNavigationItemMenuItems
          item={item}
          surface={surface}
          menu="dropdown"
          canOpenInSplit={canOpenInSplit}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SidebarNavigationMoreMenu({
  trigger,
  hidden,
  surface,
  side,
  sideOffset,
  testId,
}: {
  trigger: ReactNode;
  hidden: readonly ExperimentalSidebarNavigationItem[];
  surface: SidebarNavigationSurface;
  side: "right" | "bottom";
  sideOffset: number;
  testId: string;
}) {
  const ru = experimental_useUiPreference("appearance.language") === "ru";
  const { actions } = experimental_useSidebarNavigation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent
        side={side}
        align="start"
        sideOffset={sideOffset}
        data-testid={testId}
      >
        {hidden.map((item) => (
          <DropdownMenuItem
            key={item.id}
            disabled={item.isDisabled}
            onSelect={() => actions.activate(item.id, { target: "current" })}
          >
            <SidebarNavigationIcon icon={item.icon} />
            {item.label}
            {item.badge ? (
              <>
                <span className="sr-only">, {item.badge.label}</span>
                <NavigationBadgeMark
                  badge={item.badge}
                  size="list"
                  className="ml-auto"
                />
              </>
            ) : null}
          </DropdownMenuItem>
        ))}
        {hidden.length > 0 ? <DropdownMenuSeparator /> : null}
        <DropdownMenuItem onSelect={() => actions.openCustomize()}>
          <Icon name="SlidersHorizontal" aria-hidden="true" />
          {ru ? "Настроить навигацию" : "Customize navigation"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
