import { useTranslate } from "@/lib/i18n";
import { useIsCompactViewport } from "@pult/shared-ui/hooks/use-compact-viewport";
import { isImeComposing, isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { defineSplit } from "@/lib/define-split";
import { useCallback, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { pluginCommandId, type KeyboardCommandId } from "@pult/domain";
import { Dialog, DialogContent, DialogTitle } from "@pult/shared-ui/dialog";
import {
  useAppCommandHandler,
  useIndexedAppCommandHandlers,
  useAppCommandRunner,
} from "./AppCommandProvider";
import type { PaletteAction } from "@/lib/command-palette/palette-action";
import {
  PALETTE_COMMAND_IDS,
  paletteActionIdForCommand,
} from "@/lib/command-palette/palette-app-commands";
import {
  readPaletteRecents,
  recordPaletteRecent,
} from "@/lib/command-palette/palette-recents";
import { buildFocusedSurfacePaletteActions } from "@/lib/command-palette/palette-plugin-actions";
import { usePaletteCommandActions } from "@/lib/command-palette/use-palette-actions";
import { useAppNavigationHost } from "@/lib/app-navigation-host";
import { useBindPluginActionContext } from "@/lib/plugin-action-context-provider";
import { pluginListQueryOptions } from "@/hooks/queries/plugin-settings-queries";
import type { PluginSettingsCandidate } from "@/components/settings/plugin-settings-entries";
import { appQueryClient } from "@/lib/app-query-client";
import { LazyCommandPaletteBody } from "./LazyCommandPaletteBody";
import { ThreadSearchPalettePlaceholder } from "./ThreadSearchPalettePlaceholder";

const ThreadSearchPaletteMode = defineSplit({
  id: "thread-search-palette-mode",
  load: () =>
    import("./ThreadSearchPaletteMode").then(
      (module) => module.ThreadSearchPaletteMode,
    ),
  loading: (props) => <ThreadSearchPalettePlaceholder {...props} />,
  tier: "preload",
});

const HistorySearchPaletteMode = defineSplit({
  id: "history-search-palette-mode",
  load: () =>
    import("./HistorySearchPaletteMode").then(
      (module) => module.HistorySearchPaletteMode,
    ),
  loading: (props) => <ThreadSearchPalettePlaceholder {...props} />,
  tier: "preload",
});

const THREAD_SEARCH_ACTION_ID = paletteActionIdForCommand("thread.search");
const HISTORY_SEARCH_ACTION_ID = paletteActionIdForCommand(
  "thread.searchHistory",
);

type PaletteMode = "commands" | "threads" | "history";

function invocationTarget(invocation: {
  target: EventTarget | null;
}): EventTarget | null {
  return (
    invocation.target ??
    (typeof document === "undefined" ? null : document.activeElement)
  );
}

export interface CommandPaletteProps {
  threadId: string | null;
  projectId: string | null;
}

export function CommandPalette({ threadId, projectId }: CommandPaletteProps) {
  const t = useTranslate();
  const isCompact = useIsCompactViewport();
  const runner = useAppCommandRunner();
  const bindPluginActionContext = useBindPluginActionContext();
  const navigationHost = useAppNavigationHost();

  const [open, setOpen] = useState(false);
  const [openCount, setOpenCount] = useState(0);
  const [query, setQuery] = useState("");
  const [actions, setActions] = useState<readonly PaletteAction[]>([]);
  const [mode, setMode] = useState<PaletteMode>("commands");
  const [installedPlugins, setInstalledPlugins] = useState<
    readonly PluginSettingsCandidate[]
  >([]);
  const [recents, setRecents] = useState<readonly string[]>(() =>
    readPaletteRecents(),
  );
  const { appPluginCommands, buildActions, pluginCommandIds } =
    usePaletteCommandActions({ projectId, threadId });
  const appPluginCommandIds = useMemo(
    () =>
      appPluginCommands.map((command) =>
        pluginCommandId(command.pluginId, command.id),
      ),
    [appPluginCommands],
  );
  useIndexedAppCommandHandlers(appPluginCommandIds, (index) => {
    const slot = appPluginCommands[index];
    if (!slot) return false;
    const action = buildFocusedSurfacePaletteActions({
      slots: [slot],
      threadId,
      projectId,
      bind: bindPluginActionContext,
      host: navigationHost,
    })[0];
    if (!action) return false;
    action.run();
    return true;
  });
  const openTargetRef = useRef<EventTarget | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const prepareOpen = useCallback(
    (target: EventTarget | null) => {
      const insidePalette =
        target instanceof Node && contentRef.current?.contains(target);
      if (!open && !insidePalette) {
        openTargetRef.current = target;
      }
      setActions(buildActions(openTargetRef.current));
      setQuery("");
      setOpenCount((count) => count + 1);
      void appQueryClient
        .fetchQuery(pluginListQueryOptions({ enabled: true }))
        .then(setInstalledPlugins, () => {});
    },
    [buildActions, open],
  );

  useAppCommandHandler("palette.open", (invocation) => {
    const target = invocationTarget(invocation);
    prepareOpen(target);
    setMode("commands");
    setOpen(true);
    return true;
  });

  useAppCommandHandler(
    "thread.search",
    (invocation) => {
      const target = invocationTarget(invocation);
      prepareOpen(target);
      setMode("threads");
      setOpen(true);
      return true;
    },
    100,
  );

  useAppCommandHandler(
    "thread.searchHistory",
    (invocation) => {
      const target = invocationTarget(invocation);
      prepareOpen(target);
      setMode("history");
      setOpen(true);
      return true;
    },
    100,
  );

  const shortcutActions = useMemo(() => {
    const byId = new Map(actions.map((action) => [action.id, action]));
    const byCommand = new Map<KeyboardCommandId, PaletteAction>();
    for (const command of PALETTE_COMMAND_IDS) {
      const action = byId.get(paletteActionIdForCommand(command));
      if (action) byCommand.set(command, action);
    }
    for (const command of pluginCommandIds) {
      const action = byId.get(command);
      if (action) byCommand.set(command, action);
    }
    return byCommand;
  }, [actions, pluginCommandIds]);

  const closePalette = useCallback(() => {
    flushSync(() => {
      setOpen(false);
      setMode("commands");
      setQuery("");
    });
    const target = openTargetRef.current;
    if (target instanceof HTMLElement && target.isConnected) {
      target.focus({ preventScroll: true });
    }
  }, []);

  const runAfterClose = useCallback(
    (run: () => void) => {
      closePalette();
      run();
    },
    [closePalette],
  );

  const chooseAction = useCallback(
    (action: PaletteAction) => {
      setRecents((current) => recordPaletteRecent(current, action.id));
      if (
        action.id === THREAD_SEARCH_ACTION_ID ||
        action.id === HISTORY_SEARCH_ACTION_ID
      ) {
        action.run();
        return;
      }
      runAfterClose(action.run);
    },
    [runAfterClose],
  );

  const exitMode = () => {
    setMode("commands");
    setQuery("");
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) setOpen(true);
        else closePalette();
      }}
    >
      <DialogContent
        ref={contentRef}
        inert={!open}
        hideCloseButton
        aria-describedby={undefined}
        compactContentClassName="h-[min(32rem,80dvh)]"
        className={`top-[12%] max-w-[640px] translate-y-0 gap-0 p-0 shadow-lg sm:rounded-xl ${isCompact ? "min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)]" : ""}`}
        onKeyDownCapture={(event) => {
          if (
            !open ||
            isImeComposing(event) ||
            isNonImeKey(event, "Escape") ||
            !(event.target instanceof Node) ||
            !event.currentTarget.contains(event.target)
          ) {
            return;
          }
          const command = runner.getShortcutCommand(event.nativeEvent, [
            "palette.open",
            ...shortcutActions.keys(),
          ]);
          if (command === null) return;
          event.preventDefault();
          event.stopPropagation();
          if (command === "palette.open") {
            runner.dispatch(command, openTargetRef.current);
            return;
          }
          const action = shortcutActions.get(command);
          if (action) chooseAction(action);
        }}
        onEscapeKeyDown={(event) => {
          if (mode !== "commands") {
            event.preventDefault();
            exitMode();
          }
        }}
        data-testid="command-palette"
      >
        <DialogTitle className="sr-only">{t("Quick palette")}</DialogTitle>
        {mode === "commands" ? (
          <LazyCommandPaletteBody
            key={openCount}
            actions={actions}
            installedPlugins={installedPlugins}
            recents={recents}
            query={query}
            onQueryChange={setQuery}
            onChoose={chooseAction}
          />
        ) : mode === "threads" ? (
          <ThreadSearchPaletteMode
            key={openCount}
            query={query}
            onQueryChange={setQuery}
            onExit={exitMode}
            runAfterClose={runAfterClose}
          />
        ) : (
          <HistorySearchPaletteMode
            key={openCount}
            query={query}
            onQueryChange={setQuery}
            onExit={exitMode}
            runAfterClose={runAfterClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
