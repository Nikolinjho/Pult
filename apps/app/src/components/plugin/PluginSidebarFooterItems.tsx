import { useTranslate } from "@/lib/i18n";
import { pluginPanelTitle } from "@/lib/plugin-nav-panel-chrome";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import type { ExperimentalSidebarFooterCommandKind } from "@pult/plugin-sdk/internal/plugin-app-collector";
import { cn } from "@pult/shared-ui/lib/utils";
import { useIsCompactViewport } from "@pult/shared-ui/hooks/use-compact-viewport";
import { Icon } from "@pult/shared-ui/icon";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar.js";
import { PluginItemIcon, pluginIconName } from "@/components/plugin/PluginIcon";
import { PluginSlotMount } from "@/components/plugin/PluginSlotMount";
import {
  usePluginSlotKind,
  type PluginSidebarFooterItemSlot,
} from "@/lib/plugin-slots";
import { getPluginConfigurationRoutePath } from "@/lib/route-paths";
import { useAppNavigationHost } from "@/lib/app-navigation-host";
import {
  bindFocusedSurfaceActionContext,
  useBindPluginActionContext,
} from "@/lib/plugin-action-context-provider";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@pult/shared-ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@pult/shared-ui/dropdown-menu";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@pult/shared-ui/popover";
import {
  useSidebarFooterPreferences,
  useMeasureSidebarFooterCapacity,
  SIDEBAR_FOOTER_MORE_ID,
  type FooterItem,
  type BuiltinFooterId,
} from "@/components/sidebar/sidebarFooterPreferences";
import { SIDEBAR_FOOTER_ACTION_CLASS } from "@pult/shared-ui/sidebar-row-classes";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";

function footerItemKey(item: PluginSidebarFooterItemSlot): string {
  return `${item.pluginId}/${item.id}/${item.generation}`;
}

function footerDisclosureId(item: PluginSidebarFooterItemSlot): string {
  return `plugin-sidebar-footer-disclosure-${item.pluginId}-${item.id}-${item.generation}`;
}

function footerTriggerId(item: PluginSidebarFooterItemSlot): string {
  return `plugin-sidebar-footer-trigger-${item.pluginId}-${item.id}-${item.generation}`;
}

export function usePluginSidebarFooterDisclosure() {
  const { isCompactViewport, open, openMobile, setOpen, openMobileSidebar } =
    useSidebar();
  const sidebarFooterItems = usePluginSlotKind("sidebarFooterItems");
  const disclosures = useMemo(
    () => sidebarFooterItems.filter((item) => item.kind === "disclosure"),
    [sidebarFooterItems],
  );
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [restoreFocusKey, setRestoreFocusKey] = useState<string | null>(null);
  const lastProgrammaticCommand = useRef(0);
  const activeItem = useMemo(
    () => disclosures.find((item) => footerItemKey(item) === activeKey) ?? null,
    [activeKey, disclosures],
  );
  const restoreFocusItem = useMemo(
    () =>
      disclosures.find((item) => footerItemKey(item) === restoreFocusKey) ??
      null,
    [disclosures, restoreFocusKey],
  );

  const handleCommand = useCallback(
    (
      itemKey: string,
      command: ExperimentalSidebarFooterCommandKind,
      sequence?: number,
    ) => {
      if (sequence !== undefined) {
        if (sequence <= lastProgrammaticCommand.current) return;
        lastProgrammaticCommand.current = sequence;
      }
      const isClosing =
        (command === "close" && activeKey === itemKey) ||
        (command === "toggle" && activeKey === itemKey);
      setRestoreFocusKey(isClosing ? itemKey : null);
      setActiveKey((current) => {
        if (command === "open") return itemKey;
        if (command === "close") return current === itemKey ? null : current;
        return current === itemKey ? null : itemKey;
      });
    },
    [activeKey],
  );

  useEffect(() => {
    const subscriptions = disclosures.map((item) => {
      const consume = () => {
        const command = item.runtime.getSnapshot().command;
        if (command === null) return;
        item.runtime.acknowledgeCommand(command.sequence);
        if (
          command.kind === "open" ||
          (command.kind === "toggle" && activeKey !== footerItemKey(item))
        ) {
          if (isCompactViewport) {
            if (!openMobile) openMobileSidebar();
          } else if (!open) {
            setOpen(true);
          }
        }
        handleCommand(footerItemKey(item), command.kind, command.sequence);
      };
      const unsubscribe = item.runtime.subscribe(consume);
      consume();
      return unsubscribe;
    });
    return () => subscriptions.forEach((unsubscribe) => unsubscribe());
  }, [
    activeKey,
    disclosures,
    handleCommand,
    isCompactViewport,
    open,
    openMobile,
    openMobileSidebar,
    setOpen,
  ]);

  const dismiss = useCallback(() => {
    if (activeItem !== null) {
      setRestoreFocusKey(footerItemKey(activeItem));
    }
    setActiveKey(null);
  }, [activeItem]);

  useLayoutEffect(() => {
    if (restoreFocusItem === null || activeItem !== null) return;
    (
      document.getElementById(footerTriggerId(restoreFocusItem)) ??
      document.getElementById(SIDEBAR_FOOTER_MORE_ID)
    )?.focus({ preventScroll: true });
  }, [activeItem, restoreFocusItem]);

  useEffect(() => {
    if (activeItem === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isNonImeKey(event, "Escape")) return;
      event.preventDefault();
      dismiss();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeItem, dismiss]);

  return {
    activeItem,
    activeKey: activeItem === null ? null : activeKey,
    dismiss,
    handleCommand,
  };
}

export function PluginSidebarFooterDisclosure({
  item,
  visible,
  onDismiss,
}: {
  item: PluginSidebarFooterItemSlot | null;
  visible: boolean;
  onDismiss: () => void;
}) {
  const t = useTranslate();
  const isCompactViewport = useIsCompactViewport();
  const [isAnchorSettled, setAnchorSettled] = useState(false);
  const trackAnchor = useCallback((anchor: HTMLDivElement) => {
    const detachment = new AbortController();
    const slides =
      anchor.closest('[data-sidebar="panel"]')?.getAnimations?.() ?? [];
    if (slides.length === 0) {
      setAnchorSettled(true);
    } else {
      void Promise.allSettled(slides.map((slide) => slide.finished)).then(
        () => {
          if (!detachment.signal.aborted) setAnchorSettled(true);
        },
      );
    }
    return () => {
      detachment.abort();
      setAnchorSettled(false);
    };
  }, []);

  if (item === null || item.kind !== "disclosure" || !visible) return null;
  const Component = item.component;
  const label = pluginPanelTitle(item.pluginId, item.label, t);
  return (
    <Popover
      open={isAnchorSettled}
      onOpenChange={(open) => {
        if (!open) onDismiss();
      }}
    >
      <div
        ref={trackAnchor}
        aria-hidden="true"
        className="absolute inset-x-2 bottom-0"
      >
        <PopoverAnchor className="h-px" />
      </div>
      <PopoverContent
        id={footerDisclosureId(item)}
        role="region"
        aria-label={label}
        mobileTitle={label}
        data-testid={`plugin-sidebar-footer-disclosure-${item.pluginId}-${item.id}`}
        side="top"
        align="start"
        dismissOnOutsideInteraction={isCompactViewport}
        onOpenAutoFocus={(event) => {
          if (document.activeElement?.id !== footerTriggerId(item)) {
            event.preventDefault();
          }
        }}
        onEscapeKeyDown={(event) => event.preventDefault()}
        className="flex max-h-[50svh] w-(--radix-popover-trigger-width) flex-col overflow-auto rounded-lg p-0"
      >
        <PluginSlotMount
          pluginId={item.pluginId}
          slotKind="experimental_sidebarFooter"
          slotId={item.id}
        >
          <Component dismiss={onDismiss} />
        </PluginSlotMount>
      </PopoverContent>
    </Popover>
  );
}

export interface BuiltinFooterAction {
  id: BuiltinFooterId;
  onActivate(): void;
  href?: string;
  ariaLabel?: string;
  ariaKeyShortcuts?: string;
}

export function PluginSidebarFooterItems({
  beforeMore,
  activeDisclosureKey,
  onDisclosureCommand,
  onNavigate,
  onCustomize,
  builtInActions = [],
}: {
  beforeMore?: ReactNode;
  activeDisclosureKey: string | null;
  onDisclosureCommand: (
    itemKey: string,
    command: ExperimentalSidebarFooterCommandKind,
    sequence?: number,
  ) => void;
  onNavigate?: () => void;
  onCustomize: () => void;
  builtInActions?: readonly BuiltinFooterAction[];
}) {
  const navigate = useNavigate();
  const actionContext = bindFocusedSurfaceActionContext(
    useBindPluginActionContext(),
    useAppNavigationHost(),
  );
  const t = useTranslate();
  const preferences = useSidebarFooterPreferences();
  const isCompactViewport = useIsCompactViewport();
  const previousHidden = useRef(preferences.hidden);
  const customizeAfterClose = useRef(false);
  const footerShownAfterClose = useRef<boolean | null>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const beforeMoreRef = useRef<HTMLLIElement>(null);
  useMeasureSidebarFooterCapacity(
    menuRef,
    moreRef,
    beforeMore ? 2 : 1,
    beforeMoreRef,
  );
  const isAvailable = (item: FooterItem) =>
    item.kind === "plugin" ||
    builtInActions.some((action) => action.id === item.id);
  const items = preferences.items.filter(isAvailable);
  const visible = preferences.footer.filter(isAvailable);
  const hidden = items.filter((item) => !visible.includes(item));
  const footerHidden = preferences.items.every((item) =>
    preferences.hidden.includes(item.key),
  );
  useEffect(() => {
    for (const item of items) {
      if (
        item.kind === "plugin" &&
        item.slot.kind === "disclosure" &&
        preferences.hidden.includes(item.key) &&
        !previousHidden.current.includes(item.key)
      ) {
        onDisclosureCommand(footerItemKey(item.slot), "close");
      }
    }
    previousHidden.current = preferences.hidden;
  }, [items, preferences.hidden, onDisclosureCommand]);

  function customize() {
    customizeAfterClose.current = true;
  }
  function setFooterShown(shown: boolean) {
    if (isCompactViewport) preferences.setFooterShown(shown);
    else footerShownAfterClose.current = shown;
  }
  function handleCloseAutoFocus(event: Event) {
    const footerShown = footerShownAfterClose.current;
    footerShownAfterClose.current = null;
    if (footerShown !== null) preferences.setFooterShown(footerShown);
    if (!customizeAfterClose.current) return;
    event.preventDefault();
    customizeAfterClose.current = false;
    onCustomize();
  }

  function activate(item: FooterItem) {
    if (item.kind === "builtin") {
      builtInActions.find((action) => action.id === item.id)?.onActivate();
      return;
    }
    const slot = item.slot;
    if (slot.kind === "disclosure") {
      onDisclosureCommand(footerItemKey(slot), "toggle");
      return;
    }
    onNavigate?.();
    runContainedFooterCallback(
      slot.pluginId,
      slot.source === "sidebarFooterAction"
        ? `sidebarFooterAction "${slot.id}"`
        : `experimental_sidebarFooter item "${slot.id}"`,
      () =>
        slot.onActivate({
          ...actionContext(slot.pluginId),
          openPluginDetails: () => {
            void navigate(
              getPluginConfigurationRoutePath({ pluginId: slot.pluginId }),
            );
          },
        }),
    );
  }
  return (
    <>
      <SidebarMenuItem className="min-w-8 flex-1 max-md:pointer-coarse:min-w-9">
        <SidebarMenu ref={menuRef} className="flex-row items-center gap-1">
          {visible.map((item) => {
            const builtin =
              item.kind === "builtin"
                ? builtInActions.find((action) => action.id === item.id)
                : undefined;
            const active =
              item.kind === "plugin" &&
              footerItemKey(item.slot) === activeDisclosureKey;
            const label = builtin?.ariaLabel ?? item.label;
            return (
              <ContextMenu key={item.key}>
                <ContextMenuTrigger asChild>
                  <SidebarMenuItem
                    className="min-w-0 shrink-0"
                    data-footer-item={item.key}
                  >
                    <SidebarMenuButton
                      asChild={builtin?.href !== undefined}
                      id={
                        item.kind === "plugin"
                          ? footerTriggerId(item.slot)
                          : `sidebar-footer-${item.id}`
                      }
                      aria-label={label}
                      aria-keyshortcuts={builtin?.ariaKeyShortcuts}
                      tooltip={{ children: label, hidden: false, side: "top" }}
                      className={cn(
                        SIDEBAR_FOOTER_ACTION_CLASS,
                        active &&
                          "bg-sidebar-accent text-sidebar-accent-foreground [&>[data-icon-root]]:opacity-100",
                      )}
                      data-testid={
                        item.kind === "plugin"
                          ? item.slot.source === "sidebarFooterAction"
                            ? `plugin-sidebar-footer-action-${item.slot.pluginId}-${item.slot.id}`
                            : `plugin-sidebar-footer-item-${item.slot.pluginId}-${item.slot.id}`
                          : undefined
                      }
                      {...(item.kind === "plugin" &&
                      item.slot.kind === "disclosure"
                        ? {
                            "aria-expanded": active,
                            "aria-controls": footerDisclosureId(item.slot),
                          }
                        : {})}
                      onClick={
                        builtin?.href === undefined
                          ? () => activate(item)
                          : undefined
                      }
                    >
                      {builtin?.href !== undefined ? (
                        <Link to={builtin.href} onClick={onNavigate}>
                          <FooterItemIcon item={item} />
                          <span className="sr-only">{item.label}</span>
                        </Link>
                      ) : (
                        <>
                          <FooterItemIcon item={item} />
                          <span className="sr-only">{item.label}</span>
                        </>
                      )}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </ContextMenuTrigger>
                <ContextMenuContent onCloseAutoFocus={handleCloseAutoFocus}>
                  <ContextMenuItem
                    onSelect={() => preferences.hideFromFooter(item.key)}
                  >
                    <Icon name="EyeOff" />
                    {t("Hide from footer")}
                  </ContextMenuItem>
                  <ContextMenuItem onSelect={customize}>
                    <Icon name="SlidersHorizontal" />
                    {t("Customize footer")}
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            );
          })}
          {beforeMore && (
            <SidebarMenuItem ref={beforeMoreRef} className="min-w-0 shrink-0">
              {beforeMore}
            </SidebarMenuItem>
          )}
          <SidebarMenuItem className="min-w-0 shrink-0">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  ref={moreRef}
                  id={SIDEBAR_FOOTER_MORE_ID}
                  aria-label={t("More footer actions")}
                  tooltip={{ children: t("More"), hidden: false, side: "top" }}
                  className={SIDEBAR_FOOTER_ACTION_CLASS}
                >
                  <Icon name="MoreHorizontal" />
                  <span className="sr-only">{t("More")}</span>
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top"
                align="start"
                mobileTitle={t("More footer actions")}
                onCloseAutoFocus={handleCloseAutoFocus}
              >
                {hidden.map((item) => (
                  <DropdownMenuItem
                    key={item.key}
                    onSelect={() => activate(item)}
                  >
                    <FooterItemIcon item={item} />
                    {item.label}
                  </DropdownMenuItem>
                ))}
                {hidden.length > 0 && <DropdownMenuSeparator />}
                <DropdownMenuItem
                  onSelect={isCompactViewport ? onCustomize : customize}
                >
                  <Icon name="SlidersHorizontal" />
                  {t("Customize footer")}
                </DropdownMenuItem>
                {items.length > 0 && (
                  <DropdownMenuItem
                    onSelect={() => setFooterShown(footerHidden)}
                  >
                    <Icon name={footerHidden ? "Eye" : "EyeOff"} />
                    {t(footerHidden ? "Show footer" : "Hide footer")}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarMenuItem>
    </>
  );
}

export function FooterItemIcon({ item }: { item: FooterItem }) {
  return item.kind === "plugin" &&
    item.slot.source === "sidebarFooterAction" ? (
    <PluginItemIcon pluginId={item.slot.pluginId} icon={item.icon} />
  ) : (
    <Icon
      name={pluginIconName(item.icon)}
      className="size-4 shrink-0"
      aria-hidden="true"
    />
  );
}

function runContainedFooterCallback(
  pluginId: string,
  label: string,
  callback: () => void | Promise<void>,
): void {
  const warn = (error: unknown) => {
    console.warn(
      `[plugin:${pluginId}] ${label} failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  };
  try {
    const result = callback();
    if (result instanceof Promise) result.catch(warn);
  } catch (error) {
    warn(error);
  }
}
