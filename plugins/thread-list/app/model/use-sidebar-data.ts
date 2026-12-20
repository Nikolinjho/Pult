import { createContext, useContext, useMemo } from "react";
import { useAtomValue } from "jotai";
import { sidebarThreadLifecyclesAtom } from "../preferences/atoms.js";
import {
  experimental_useSidebarThreads,
  type PluginSidebarProject,
  type PluginSidebarSection,
  type PluginSidebarThread,
  type PluginSidebarThreadsState,
} from "@pult/plugin-sdk/app";
import type { SidebarThread } from "./sidebar-thread.js";
import { isSidebarProjectThread } from "./project-thread-groups.js";
import type { PreferenceValue } from "../../shared/preferences.js";

export interface SidebarProject {
  id: string;
  name: string;
  href: string;
  settingsHref: string;
  isPersonal: boolean;
  threads: SidebarThread[];
}

export interface SidebarHost {
  id: string;
  name: string;
}

export interface SidebarData {
  status: PluginSidebarThreadsState["status"];
  sections: readonly PluginSidebarSection[];
  projects: SidebarProject[];
  personalProject: SidebarProject | null;
  queueThreads: Record<PreferenceValue<"queueFilter">, SidebarThread[]>;
  archivedThreads: SidebarThread[];
  snoozedThreads: SidebarThread[];
  hostsById: ReadonlyMap<string, SidebarHost>;
  projectNamesById: ReadonlyMap<string, string>;
}

function sameElements<T>(left: readonly T[], right: readonly T[]): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function sameHosts(
  left: ReadonlyMap<string, SidebarHost>,
  right: ReadonlyMap<string, SidebarHost>,
): boolean {
  if (left.size !== right.size) return false;
  for (const [id, host] of left) {
    const other = right.get(id);
    if (other === undefined || other.name !== host.name) return false;
  }
  return true;
}

function sameProjectNames(
  left: ReadonlyMap<string, string>,
  right: ReadonlyMap<string, string>,
): boolean {
  if (left.size !== right.size) return false;
  for (const [id, name] of left) {
    if (right.get(id) !== name) return false;
  }
  return true;
}

function sameProjectShape(
  previous: SidebarProject,
  project: PluginSidebarProject,
): boolean {
  return (
    previous.id === project.id &&
    previous.name === project.name &&
    previous.href === project.href &&
    previous.settingsHref === project.settingsHref &&
    previous.isPersonal === project.isPersonal
  );
}

const EMPTY_THREADS: SidebarThread[] = [];

function collectSnoozedThreadIds(
  threads: readonly PluginSidebarThread[],
): ReadonlySet<string> {
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  const snoozed = new Set<string>();
  const decided = new Map<string, boolean>();
  const isSnoozed = (thread: PluginSidebarThread): boolean => {
    const known = decided.get(thread.id);
    if (known !== undefined) return known;
    decided.set(thread.id, false);
    const parent =
      thread.parentThreadId === null ? undefined : byId.get(thread.parentThreadId);
    const result =
      thread.snoozedUntil !== null ||
      (parent !== undefined && parent.archivedAt === null && isSnoozed(parent));
    decided.set(thread.id, result);
    return result;
  };
  for (const thread of threads) {
    if (thread.archivedAt === null && isSnoozed(thread)) snoozed.add(thread.id);
  }
  return snoozed;
}
const EMPTY_HOSTS: readonly SidebarHost[] = [];

export function buildSidebarData(
  status: PluginSidebarThreadsState["status"],
  threads: readonly PluginSidebarThread[],
  projects: readonly PluginSidebarProject[],
  sections: readonly PluginSidebarSection[],
  hosts: readonly SidebarHost[] = [],
  previous: SidebarData | null = null,
): SidebarData {
  const threadsByProjectId = new Map<string, SidebarThread[]>();
  const hostsById = new Map(hosts.map((host) => [host.id, host]));
  const queueThreads: SidebarData["queueThreads"] = {
    all: [],
    waiting: [],
    failed: [],
  };
  const archivedThreads: SidebarThread[] = [];
  const snoozedThreads: SidebarThread[] = [];
  const snoozedThreadIds = collectSnoozedThreadIds(threads);
  for (const thread of threads) {
    if (isSidebarProjectThread(thread)) {
      queueThreads.all.push(thread);
      if (thread.queuedWork === "waiting" || thread.queuedWork === "failed") {
        queueThreads[thread.queuedWork].push(thread);
      }
    }
    if (thread.archivedAt !== null) {
      archivedThreads.push(thread);
      continue;
    }
    if (snoozedThreadIds.has(thread.id)) {
      snoozedThreads.push(thread);
      continue;
    }
    const bucket = threadsByProjectId.get(thread.projectId);
    if (bucket === undefined) {
      threadsByProjectId.set(thread.projectId, [thread]);
    } else {
      bucket.push(thread);
    }
    if (thread.host !== null && !hostsById.has(thread.host.id)) {
      hostsById.set(thread.host.id, thread.host);
    }
  }
  const previousProjectsById = new Map(
    previous?.projects.map((project) => [project.id, project]) ?? [],
  );
  const groupedProjects = projects.map<SidebarProject>((project) => {
    const bucket = threadsByProjectId.get(project.id) ?? EMPTY_THREADS;
    const before = previousProjectsById.get(project.id);
    if (
      before !== undefined &&
      sameProjectShape(before, project) &&
      sameElements(before.threads, bucket)
    ) {
      return before;
    }
    return {
      id: project.id,
      name: project.name,
      href: project.href,
      settingsHref: project.settingsHref,
      isPersonal: project.isPersonal,
      threads:
        before !== undefined && sameElements(before.threads, bucket)
          ? before.threads
          : bucket,
    };
  });
  const sharedProjects =
    previous !== null && sameElements(previous.projects, groupedProjects)
      ? previous.projects
      : groupedProjects;
  const projectNamesById = new Map(
    projects.map((project) => [project.id, project.name]),
  );
  return {
    status,
    sections,
    projects: sharedProjects,
    queueThreads,
    archivedThreads:
      previous !== null &&
      sameElements(previous.archivedThreads, archivedThreads)
        ? previous.archivedThreads
        : archivedThreads,
    snoozedThreads:
      previous !== null && sameElements(previous.snoozedThreads, snoozedThreads)
        ? previous.snoozedThreads
        : snoozedThreads,
    personalProject:
      sharedProjects.find((project) => project.isPersonal) ?? null,
    hostsById:
      previous !== null && sameHosts(previous.hostsById, hostsById)
        ? previous.hostsById
        : hostsById,
    projectNamesById:
      previous !== null &&
      sameProjectNames(previous.projectNamesById, projectNamesById)
        ? previous.projectNamesById
        : projectNamesById,
  };
}

interface SidebarDataCacheEntry {
  status: PluginSidebarThreadsState["status"];
  threads: readonly PluginSidebarThread[];
  projects: readonly PluginSidebarProject[];
  sections: readonly PluginSidebarSection[];
  hosts: readonly SidebarHost[];
  data: SidebarData;
}

let sidebarDataCache: SidebarDataCacheEntry | null = null;

export function getSidebarData(state: PluginSidebarThreadsState): SidebarData {
  const cached = sidebarDataCache;
  const hosts = state.experimental_hosts ?? EMPTY_HOSTS;
  if (
    cached !== null &&
    cached.status === state.status &&
    cached.threads === state.threads &&
    cached.projects === state.projects &&
    cached.sections === state.sections &&
    cached.hosts === hosts
  ) {
    return cached.data;
  }
  const data = buildSidebarData(
    state.status,
    state.threads,
    state.projects,
    state.sections,
    hosts,
    cached?.data ?? null,
  );
  sidebarDataCache = {
    status: state.status,
    threads: state.threads,
    projects: state.projects,
    sections: state.sections,
    hosts,
    data,
  };
  return data;
}

export function resetSidebarDataCacheForTest(): void {
  sidebarDataCache = null;
}

export const SidebarProjectNamesContext = createContext<
  ReadonlyMap<string, string>
>(new Map());

export function useSidebarProjectName(
  projectId: string | null,
): string | undefined {
  const projectNamesById = useContext(SidebarProjectNamesContext);
  return projectId === null ? undefined : projectNamesById.get(projectId);
}

export function useSidebarData() {
  const lifecycles = useAtomValue(sidebarThreadLifecyclesAtom);
  const state = experimental_useSidebarThreads({
    experimental_lifecycles: lifecycles,
  });
  return useMemo(
    () => ({ ...getSidebarData(state), archived: state.experimental_archived }),
    [state],
  );
}

export function useSidebarMachineHosts(
  hostsById: ReadonlyMap<string, SidebarHost>,
): SidebarHost[] {
  return useMemo(() => [...hostsById.values()], [hostsById]);
}
