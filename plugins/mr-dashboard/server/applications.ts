import type { Application, Source } from "../contract.js";
import type { Config } from "./config-store.js";

export interface ProjectRemote {
  id: string;
  name: string;
  gitRemoteUrl: string | null;
}

export function applicationId(sourceId: string, projectPath: string): string {
  return `${sourceId}:${projectPath}`;
}

export function normalizeProjectPath(raw: string): string | null {
  const path = raw
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .replace(/\.git$/, "");
  if (path.length === 0) return null;
  const segments = path.split("/");
  if (segments.length < 2) return null;
  if (!segments.every((segment) => /^[\w.-]+$/.test(segment))) return null;
  return segments.join("/");
}

export function parseRemote(
  remote: string,
): { hostname: string; path: string } | null {
  const trimmed = remote.trim();
  const scp = trimmed.match(/^(?:[^@/\s]+@)?([^:/\s]+):(?!\/)(.+)$/);
  if (scp !== null && !/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    return { hostname: scp[1]!.toLowerCase(), path: scp[2]! };
  }
  try {
    const url = new URL(trimmed);
    if (url.hostname.length === 0) return null;
    return { hostname: url.hostname.toLowerCase(), path: url.pathname };
  } catch {
    return null;
  }
}

export function remoteProjectPath(
  remote: string,
  source: Pick<Source, "host">,
): string | null {
  const parsed = parseRemote(remote);
  if (parsed === null) return null;
  const host = new URL(source.host);
  if (parsed.hostname !== host.hostname.toLowerCase()) return null;
  let path = parsed.path.replace(/^\/+/, "");
  const prefix = host.pathname.replace(/^\/+|\/+$/g, "");
  if (prefix.length > 0 && path.startsWith(`${prefix}/`))
    path = path.slice(prefix.length + 1);
  return normalizeProjectPath(path);
}

export interface DiscoveredProject {
  sourceId: string;
  projectPath: string;
}

function projectName(projectPath: string): string {
  return projectPath.split("/").at(-1) ?? projectPath;
}

export function resolveApplications(
  config: Config,
  projects: readonly ProjectRemote[],
  discovered: readonly DiscoveredProject[],
): Application[] {
  const byId = new Map<string, Application>();
  for (const project of projects) {
    if (project.gitRemoteUrl === null) continue;
    for (const source of config.sources) {
      const projectPath = remoteProjectPath(project.gitRemoteUrl, source);
      if (projectPath === null) continue;
      const id = applicationId(source.id, projectPath);
      if (byId.has(id)) continue;
      const override = config.applications[id];
      byId.set(id, {
        id,
        sourceId: source.id,
        projectPath,
        name: project.name,
        projectId: project.id,
        origin: "project",
        showInDashboard: override?.showInDashboard ?? true,
        watchByDefault: override?.watchByDefault ?? false,
        startThreadOnWatch: override?.startThreadOnWatch ?? false,
      });
      break;
    }
  }
  for (const extra of config.extraPaths) {
    const id = applicationId(extra.sourceId, extra.projectPath);
    if (byId.has(id)) continue;
    const override = config.applications[id];
    byId.set(id, {
      id,
      sourceId: extra.sourceId,
      projectPath: extra.projectPath,
      name: projectName(extra.projectPath),
      projectId: null,
      origin: "extra",
      showInDashboard: override?.showInDashboard ?? true,
      watchByDefault: override?.watchByDefault ?? false,
      startThreadOnWatch: false,
    });
  }
  const sourceIds = new Set(config.sources.map((source) => source.id));
  for (const project of discovered) {
    if (!sourceIds.has(project.sourceId)) continue;
    const id = applicationId(project.sourceId, project.projectPath);
    if (byId.has(id)) continue;
    const override = config.applications[id];
    byId.set(id, {
      id,
      sourceId: project.sourceId,
      projectPath: project.projectPath,
      name: projectName(project.projectPath),
      projectId: null,
      origin: "discovered",
      showInDashboard: override?.showInDashboard ?? true,
      watchByDefault: override?.watchByDefault ?? false,
      startThreadOnWatch: false,
    });
  }
  return [...byId.values()];
}
