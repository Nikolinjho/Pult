import { useMemo, useState } from "react";
import { useSystemConfig } from "@/hooks/queries/system-queries";
import { useLocalHostDaemonAccess } from "@/hooks/useHostDaemon";
import {
  getDesktopBrowserApi,
  isDesktopBrowserAvailable,
  isGhosttyTerminalAvailable,
} from "@/lib/pult-desktop";
import { localhostLinkRewriteDescription } from "@/lib/localhost-link-rewrite-description";
import { usePluginSlotKind } from "@/lib/plugin-slots";
import type { SettingsSearchCondition } from "./settings-search";

export function useSettingsSearchConditions(): ReadonlySet<SettingsSearchCondition> {
  const composers = usePluginSlotKind("composers");
  const diffRenderers = usePluginSlotKind("diffRenderers");
  const experimentalSidebarNavigations = usePluginSlotKind(
    "experimentalSidebarNavigations",
  );
  const fileOpeners = usePluginSlotKind("fileOpeners");
  const sourceCodeRenderers = usePluginSlotKind("sourceCodeRenderers");
  const threadLists = usePluginSlotKind("threadLists");
  const { accessState } = useLocalHostDaemonAccess();
  const systemConfig = useSystemConfig().data;
  const performanceDiagnosticsAvailable =
    systemConfig?.performanceDiagnosticsAvailable ?? false;
  const [desktopBrowserAvailable] = useState(isDesktopBrowserAvailable);
  const [browserLoginsAvailable] = useState(
    () => getDesktopBrowserApi()?.logins !== undefined,
  );
  const hasTerminalRendererSetting =
    isGhosttyTerminalAvailable() &&
    systemConfig?.generalSettings.terminalRenderer !== undefined;
  const [rewritesLocalhostLinks] = useState(
    () =>
      localhostLinkRewriteDescription(
        typeof window === "undefined" ? undefined : window.location.hostname,
      ) !== null,
  );
  const hasFileOpeners = fileOpeners.some(
    (opener) => opener.extensions.length > 0,
  );
  const hasComposers = composers.length > 0;
  const hasDiffRenderers = diffRenderers.length > 0;
  const hasSourceCodeRenderers = sourceCodeRenderers.length > 0;
  const hasThreadLists = threadLists.length > 0;
  const hasSidebarNavigations = experimentalSidebarNavigations.length > 0;
  const hasFilePreferences = accessState !== "unavailable";

  return useMemo(() => {
    const conditions: [SettingsSearchCondition, boolean][] = [
      ["browserLogins", browserLoginsAvailable],
      ["composers", hasComposers],
      ["desktopBrowser", desktopBrowserAvailable],
      ["diffRenderers", hasDiffRenderers],
      ["fileOpeners", hasFileOpeners],
      ["filePreferences", hasFilePreferences],
      ["ghosttyTerminal", hasTerminalRendererSetting],
      ["localhostLinkRewrite", rewritesLocalhostLinks],
      ["performanceDiagnostics", performanceDiagnosticsAvailable],
      ["sidebarNavigations", hasSidebarNavigations],
      ["sourceCodeRenderers", hasSourceCodeRenderers],
      ["threadLists", hasThreadLists],
    ];
    return new Set(
      conditions.flatMap(([condition, met]) => (met ? [condition] : [])),
    );
  }, [
    browserLoginsAvailable,
    desktopBrowserAvailable,
    hasComposers,
    hasDiffRenderers,
    hasFileOpeners,
    hasFilePreferences,
    hasSidebarNavigations,
    hasSourceCodeRenderers,
    hasThreadLists,
    hasTerminalRendererSetting,
    performanceDiagnosticsAvailable,
    rewritesLocalhostLinks,
  ]);
}
