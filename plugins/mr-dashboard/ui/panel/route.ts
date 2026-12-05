import { MR_DASHBOARD_PANEL_PATH } from "../../read-contract";
import {
  mergeRequestKeyFromSubPath,
  mergeRequestSubPath,
} from "../dashboard-route";

export const PANEL_PATH = MR_DASHBOARD_PANEL_PATH;
export const FIRST_DISCUSSION = "first";

export type PanelRoute =
  | { view: "list"; key: string | null }
  | { view: "discussion"; key: string; discussionId: string }
  | { view: "job"; key: string; jobId: number };

function segmentsOf(subPath: string): string[] {
  return subPath
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
}

function validKey(key: string): boolean {
  return /^[^:/]+:[^!]+![1-9]\d*$/.test(key);
}

export function parsePanelRoute(subPath: string): PanelRoute {
  const listKey = mergeRequestKeyFromSubPath(subPath);
  if (listKey !== null)
    return { view: "list", key: validKey(listKey) ? listKey : null };
  const [head, second, ...rest] = segmentsOf(subPath);
  const key = rest.join("/");
  if (second === undefined || !validKey(key))
    return { view: "list", key: null };
  if (head === "discussion")
    return { view: "discussion", key, discussionId: second };
  if (head === "job" && /^[1-9]\d*$/.test(second))
    return { view: "job", key, jobId: Number(second) };
  return { view: "list", key: null };
}

export function panelSubPath(route: PanelRoute): string {
  if (route.key === null) return "";
  switch (route.view) {
    case "list":
      return mergeRequestSubPath(route.key);
    case "discussion":
      return `discussion/${route.discussionId}/${route.key}`;
    case "job":
      return `job/${route.jobId}/${route.key}`;
  }
}
