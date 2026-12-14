import { useMemo } from "react";
import { useLocation } from "react-router-dom";
import type { PultContext } from "@pult/plugin-sdk";
import { useRouteState } from "@/hooks/useRouteState";
import { paneContentForPathname } from "@/views/thread-detail/splitThreadNavigation";

const SETTINGS_PATH_PATTERN = /^\/settings(?:\/([^/]+))?\/?(?:$|\/)/u;

export function settingsSectionForPathname(pathname: string): string | null {
  const match = SETTINGS_PATH_PATTERN.exec(pathname);
  if (match === null) return null;
  const section = match[1];
  return section === undefined ? "general" : decodeURIComponent(section);
}

export function usePultContext(): PultContext {
  const { projectId, threadId } = useRouteState();
  const { pathname } = useLocation();
  const content = paneContentForPathname(pathname);
  const settingsSection = settingsSectionForPathname(pathname);
  const pluginPanel = content?.kind === "plugin-panel" ? content : null;
  const pluginId = pluginPanel?.pluginId ?? null;
  const path = pluginPanel?.panelPath ?? null;
  const subPath = pluginPanel?.subPath ?? "";
  return useMemo(
    () => ({
      projectId: projectId ?? null,
      threadId: threadId ?? null,
      experimental_pluginPanel:
        pluginId === null || path === null ? null : { pluginId, path, subPath },
      experimental_settingsSection: settingsSection,
    }),
    [path, pluginId, projectId, settingsSection, subPath, threadId],
  );
}
