import { useQuery } from "@tanstack/react-query";
import { matchPath } from "react-router-dom";
import type {
  ExperimentalPageTitle,
  PluginNavPanelProps,
} from "@pult/plugin-sdk/app";
import { usePluginList } from "@/hooks/queries/plugin-settings-queries";
import { projectSkillsQueryKey } from "@/hooks/queries/query-keys";
import { sdk } from "@/lib/sdk";
import { fetchRegistrySkillEntry } from "@/lib/skills-registry";
import { PERSONAL_PROJECT_ID } from "@pult/domain";
import {
  PLUGIN_DETAIL_ROUTE_PATH,
  SKILL_DETAIL_ROUTE_PATH,
  REGISTRY_SKILL_DETAIL_ROUTE_PATH,
} from "@/lib/route-paths";
import { resolveToolsBreadcrumbs } from "@/components/tools/tools-navigation";
import { pluginDetailKeyFromRoute } from "@/components/plugin/plugin-detail-key";
import { resolvePluginDetailKey } from "@/components/plugin/management/installed-plugin-catalog";

function routeParameter(pattern: string, key: string, pathname: string) {
  const value = matchPath(pattern, pathname)?.params[key];
  if (value === undefined) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function useCorePageTitle({
  subPath,
}: PluginNavPanelProps): ExperimentalPageTitle | null {
  const { pathname, search } = new URL(subPath, "http://pult.local");
  const pluginId = routeParameter(
    PLUGIN_DETAIL_ROUTE_PATH,
    "pluginId",
    pathname,
  );
  const skillId = routeParameter(SKILL_DETAIL_ROUTE_PATH, "skillId", pathname);
  const registrySkillId = routeParameter(
    REGISTRY_SKILL_DETAIL_ROUTE_PATH,
    "registrySkillId",
    pathname,
  );
  const plugins = usePluginList({ enabled: pluginId !== undefined });
  const skills = useQuery({
    queryKey: projectSkillsQueryKey(PERSONAL_PROJECT_ID),
    queryFn: ({ signal }) =>
      sdk.skills.list({
        projectId: PERSONAL_PROJECT_ID,
        environmentId: null,
        signal,
      }),
    enabled: skillId !== undefined,
  });
  const registryEntry = useQuery({
    queryKey: ["skills-registry-entry", registrySkillId ?? "none"],
    queryFn: ({ signal }) => fetchRegistrySkillEntry(registrySkillId!, signal),
    enabled: registrySkillId !== undefined,
  });
  const detail = pluginId
    ? resolvePluginDetailKey(
        pluginDetailKeyFromRoute(pluginId, search),
        plugins.data?.plugins ?? [],
        [],
        { allowSourceFallback: false },
      )
    : null;
  const label =
    detail?.plugin?.name ??
    detail?.plugin?.id ??
    skills.data?.skills.find((skill) => skill.id === skillId)?.name ??
    registryEntry.data?.name;
  const breadcrumbs = resolveToolsBreadcrumbs(pathname, search, label);
  if (!breadcrumbs) return null;
  const trail = breadcrumbs.slice(1);
  const sectionLabel = breadcrumbs[0]?.label ?? "Pult";
  const leaf = trail.at(-1)?.label ?? sectionLabel;
  return {
    ...(trail.length === 1 ? { title: leaf } : { breadcrumbs: trail }),
    windowTitle:
      leaf === sectionLabel ? sectionLabel : `${leaf} · ${sectionLabel}`,
  };
}
