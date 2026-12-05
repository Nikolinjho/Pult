import type { Application, Source } from "../contract.js";
import { normalizeProjectPath } from "./applications.js";
import { mergeRequestKey } from "./model.js";

export type MergeRequestRef =
  | { kind: "iid"; iid: number }
  | { kind: "path"; projectPath: string; iid: number }
  | { kind: "url"; url: string; iid: number };

export type RefResolution =
  | { ok: true; key: string }
  | { ok: false; message: string };

function positiveInteger(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function parseMergeRequestRef(raw: string): MergeRequestRef | null {
  const trimmed = raw.trim();
  const url = trimmed.match(
    /^(https?:\/\/.+?)\/-\/merge_requests\/(\d+)(?:[/?#].*)?$/,
  );
  if (url !== null) {
    const iid = positiveInteger(url[2]!);
    return iid === null ? null : { kind: "url", url: url[1]!, iid };
  }
  const bang = trimmed.lastIndexOf("!");
  if (bang > 0) {
    const projectPath = normalizeProjectPath(trimmed.slice(0, bang));
    const iid = positiveInteger(trimmed.slice(bang + 1));
    return projectPath === null || iid === null
      ? null
      : { kind: "path", projectPath, iid };
  }
  const iid = positiveInteger(trimmed.replace(/^!/, ""));
  return iid === null ? null : { kind: "iid", iid };
}

export function findApplication(
  applications: readonly Application[],
  query: string,
): Application[] {
  const exact = applications.filter((app) => app.id === query);
  if (exact.length > 0) return exact;
  const byPath = applications.filter((app) => app.projectPath === query);
  if (byPath.length > 0) return byPath;
  const lower = query.toLowerCase();
  return applications.filter((app) => app.name.toLowerCase() === lower);
}

export function resolveMergeRequestRef(
  raw: string,
  options: { app: string | undefined; source: string | undefined },
  context: { sources: readonly Source[]; applications: readonly Application[] },
): RefResolution {
  const ref = parseMergeRequestRef(raw);
  if (ref === null)
    return {
      ok: false,
      message: `"${raw}" is not a merge request. Use !123 with --app, group/project!123 or a merge request URL.`,
    };
  if (ref.kind === "url") {
    const source = context.sources.find((entry) =>
      ref.url.startsWith(`${entry.host}/`),
    );
    if (source === undefined)
      return {
        ok: false,
        message: `No source matches ${ref.url}. Add it in Settings → MR dashboard.`,
      };
    const projectPath = normalizeProjectPath(
      ref.url.slice(source.host.length + 1),
    );
    if (projectPath === null)
      return {
        ok: false,
        message: `Cannot read the project path from ${raw}.`,
      };
    return { ok: true, key: mergeRequestKey(source.id, projectPath, ref.iid) };
  }
  if (ref.kind === "iid") {
    if (options.app === undefined)
      return {
        ok: false,
        message:
          "Pass --app <application> with !<iid>, or use group/project!<iid>.",
      };
    const matches = findApplication(context.applications, options.app);
    if (matches.length === 0)
      return {
        ok: false,
        message: `No application matches "${options.app}". Run \`pult mr apps\`.`,
      };
    if (matches.length > 1)
      return {
        ok: false,
        message: `"${options.app}" matches several applications; pass its id from \`pult mr apps\`.`,
      };
    const app = matches[0]!;
    return {
      ok: true,
      key: mergeRequestKey(app.sourceId, app.projectPath, ref.iid),
    };
  }
  if (options.source !== undefined) {
    const wanted = options.source;
    const source = context.sources.find(
      (entry) =>
        entry.id === wanted ||
        entry.host === wanted ||
        new URL(entry.host).host === wanted,
    );
    if (source === undefined)
      return {
        ok: false,
        message: `No source matches "${options.source}". Run \`pult mr sources\`.`,
      };
    return {
      ok: true,
      key: mergeRequestKey(source.id, ref.projectPath, ref.iid),
    };
  }
  const known = context.applications.filter(
    (app) => app.projectPath === ref.projectPath,
  );
  const candidates =
    known.length > 0
      ? [...new Set(known.map((app) => app.sourceId))]
      : context.sources.map((source) => source.id);
  if (candidates.length === 0)
    return {
      ok: false,
      message: "No source is configured. Add one in Settings → MR dashboard.",
    };
  if (candidates.length > 1)
    return {
      ok: false,
      message: `Several sources could host ${ref.projectPath}; pass --source <id>.`,
    };
  return {
    ok: true,
    key: mergeRequestKey(candidates[0]!, ref.projectPath, ref.iid),
  };
}
