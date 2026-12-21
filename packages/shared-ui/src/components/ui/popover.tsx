import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Slot } from "@radix-ui/react-slot";

import { cn } from "../../lib/utils";
import { usePortalScopeProps } from "../../lib/portal-scope";
import {
  type ResponsiveOverlayContextValue,
  COMPACT_SHEET_CONTENT_STYLE,
  useResponsiveRoot,
  MobileTrigger,
  ResponsiveDrawerShell,
  stripRadixContentProps,
} from "./responsive-overlay.js";
import {
  blurActiveKeyboardInputBeforeOverlayOpen,
  getOverlayTriggerClassName,
  isLastInputKeyboard,
  preventOverlayTriggerSelection,
} from "./overlay-trigger.js";
import { useCloseWhenAnchorDetaches } from "./overlay-anchor.js";
import { usePointerCoarse } from "./hooks/use-pointer-coarse.js";

const ResponsivePopoverContext =
  React.createContext<ResponsiveOverlayContextValue>({
    isCompactViewport: false,
    open: false,
    onOpenChange: () => {},
  });

function useResponsivePopover() {
  return React.useContext(ResponsivePopoverContext);
}

function Popover({
  children,
  open: controlledOpen,
  onOpenChange: controlledOnChange,
  defaultOpen,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  const ctx = useResponsiveRoot(
    controlledOpen,
    controlledOnChange,
    defaultOpen,
  );

  if (ctx.isCompactViewport) {
    return (
      <ResponsivePopoverContext.Provider value={ctx}>
        {children}
      </ResponsivePopoverContext.Provider>
    );
  }

  return (
    <PopoverPrimitive.Root
      open={ctx.open}
      onOpenChange={ctx.onOpenChange}
      {...props}
    >
      <ResponsivePopoverContext.Provider value={ctx}>
        {children}
      </ResponsivePopoverContext.Provider>
    </PopoverPrimitive.Root>
  );
}

const PopoverTrigger = React.forwardRef<
  HTMLButtonElement,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Trigger>
>(({ asChild, children, className, ...props }, ref) => {
  const { isCompactViewport, open, onOpenChange } = useResponsivePopover();
  const anchorRef = useCloseWhenAnchorDetaches(
    ref,
    open && !isCompactViewport,
    onOpenChange,
  );

  if (isCompactViewport) {
    return (
      <MobileTrigger
        ref={ref}
        asChild={asChild}
        open={open}
        onOpenChange={onOpenChange}
        haspopup="dialog"
        className={className}
        {...props}
      >
        {children}
      </MobileTrigger>
    );
  }

  return (
    <PopoverPrimitive.Trigger
      ref={anchorRef}
      asChild={asChild}
      className={getOverlayTriggerClassName(className)}
      onMouseDown={(event) => {
        if (!open) {
          blurActiveKeyboardInputBeforeOverlayOpen();
        }
        preventOverlayTriggerSelection(event);
      }}
      {...props}
    >
      {children}
    </PopoverPrimitive.Trigger>
  );
});
PopoverTrigger.displayName = "PopoverTrigger";

const PopoverContent = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content> & {
    dismissOnOutsideInteraction?: boolean;
    mobileTitle?: string;
    mobileClassName?: string;
    onMobileContentAnimationEnd?: (open: boolean) => void;
    autoFocusRef?: React.RefObject<HTMLElement | null>;
  }
>(
  (
    {
      className,
      align = "center",
      sideOffset = 4,
      children,
      dismissOnOutsideInteraction = true,
      onInteractOutside,
      mobileTitle,
      mobileClassName,
      onMobileContentAnimationEnd,
      onOpenAutoFocus,
      autoFocusRef,
      ...props
    },
    ref,
  ) => {
    const { isCompactViewport, open, onOpenChange } = useResponsivePopover();
    const isPointerCoarse = usePointerCoarse();
    const scopeProps = usePortalScopeProps();
    const [retained, setRetained] = React.useState(false);
    const panelRef = React.useRef<HTMLElement | null>(null);
    const trackPanel = React.useCallback((panel: HTMLElement | null) => {
      panelRef.current = panel;
      setRetained(panel !== null);
    }, []);

    React.useLayoutEffect(() => {
      if (open || !panelRef.current) return;
      const transition = panelRef.current
        .getAnimations?.()
        .find(
          (animation) =>
            "transitionProperty" in animation &&
            animation.transitionProperty === "opacity",
        );
      setRetained(transition !== undefined);
      if (!transition) return;
      const controller = new AbortController();
      const finish = () => {
        if (!controller.signal.aborted) setRetained(false);
      };
      void transition.finished.then(finish, finish);
      return () => controller.abort();
    }, [open]);

    const keyboardOpen = React.useMemo(
      () => open && isLastInputKeyboard(),
      [open],
    );

    React.useEffect(() => {
      if (!open || isCompactViewport || isPointerCoarse || !autoFocusRef)
        return;
      const frame = window.requestAnimationFrame(() => {
        const target = autoFocusRef.current;
        target?.focus();
        if (target instanceof HTMLInputElement) target.select();
      });
      return () => window.cancelAnimationFrame(frame);
    }, [autoFocusRef, isCompactViewport, isPointerCoarse, open]);

    if (isCompactViewport) {
      const { style, ...domProps } = stripRadixContentProps(props);

      return (
        <ResponsiveDrawerShell
          open={open}
          onOpenChange={onOpenChange}
          srLabel={mobileTitle ?? "Options"}
          closeOnBackdropClick={dismissOnOutsideInteraction}
          contentClassName={mobileClassName}
          onContentAnimationEnd={onMobileContentAnimationEnd}
          onEscapeKeyDown={props.onEscapeKeyDown}
          onPointerDownOutside={props.onPointerDownOutside}
          onInteractOutside={onInteractOutside}
        >
          <div
            ref={ref}
            className={cn("overflow-y-auto px-4 pt-2 pb-4", className)}
            {...domProps}
            style={{ ...style, ...COMPACT_SHEET_CONTENT_STYLE }}
          >
            {children}
          </div>
        </ResponsiveDrawerShell>
      );
    }

    return (
      <PopoverPrimitive.Portal forceMount={retained || undefined}>
        <Slot ref={trackPanel}>
          <PopoverPrimitive.Content
            ref={ref}
            {...scopeProps}
            align={align}
            sideOffset={sideOffset}
            onOpenAutoFocus={(event) => {
              if (isPointerCoarse || autoFocusRef) event.preventDefault();
              if (!isPointerCoarse) onOpenAutoFocus?.(event);
            }}
            className={cn(
              "z-50 w-96 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none",
              !keyboardOpen &&
                "motion-safe:transition-[opacity,scale] motion-safe:duration-150 motion-safe:starting:opacity-0 motion-safe:starting:scale-95 motion-safe:data-[state=closed]:opacity-0 motion-safe:data-[state=closed]:scale-95",
              "data-[state=closed]:pointer-events-none",
              className,
            )}
            {...props}
            aria-label={
              props["aria-label"] ??
              (props["aria-labelledby"] ? undefined : mobileTitle)
            }
            onInteractOutside={(event) => {
              if (!dismissOnOutsideInteraction) event.preventDefault();
              onInteractOutside?.(event);
            }}
          >
            {children}
          </PopoverPrimitive.Content>
        </Slot>
      </PopoverPrimitive.Portal>
    );
  },
);
PopoverContent.displayName = "PopoverContent";

const PopoverAnchor = React.forwardRef<
  React.ComponentRef<typeof PopoverPrimitive.Anchor>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Anchor>
>(({ children, ...props }, ref) => {
  const { isCompactViewport, open, onOpenChange } = useResponsivePopover();
  const anchorRef = useCloseWhenAnchorDetaches(
    ref,
    open && !isCompactViewport,
    onOpenChange,
  );

  if (isCompactViewport) {
    return <>{children}</>;
  }

  return (
    <PopoverPrimitive.Anchor ref={anchorRef} {...props}>
      {children}
    </PopoverPrimitive.Anchor>
  );
});
PopoverAnchor.displayName = "PopoverAnchor";

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor };
