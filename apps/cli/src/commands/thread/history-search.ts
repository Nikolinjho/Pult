import type { Command } from "commander";
import type {
  ThreadSemanticIndexStatus,
  ThreadSemanticSearchResult,
} from "@pult/sdk";
import { outputJson } from "../../command-result.js";
import { action } from "../../action.js";
import { createCliPultSdk } from "../../client.js";
import { resolveExplicitIdFlag } from "../../context-env.js";

export const SEMANTIC_SEARCH_LIMIT_MAX = 50;

const DURATION_UNITS_MS: Record<string, number> = {
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

export function parseSinceOption(value: string, now: number): number {
  const relative = /^(\d+)\s*([mhdw])$/u.exec(value.trim());
  if (relative !== null) {
    const amount = Number(relative[1]);
    const unit = DURATION_UNITS_MS[relative[2] ?? ""];
    if (unit !== undefined && amount > 0) return Math.max(0, now - amount * unit);
  }
  if (/^\d{4}-\d{2}-\d{2}/u.test(value.trim())) {
    const parsed = Date.parse(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new Error(
    "--since takes a duration such as 30m, 12h, 7d, or 2w, or a date such as 2026-11-01.",
  );
}

export function formatAge(timestamp: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - timestamp) / 60_000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export interface SemanticSearchOptions {
  project: string[];
  agent: string[];
  since?: string;
  archived: boolean;
  limit?: string;
  json?: boolean;
}

export async function runSemanticSearch(
  getUrl: () => string,
  query: string,
  opts: SemanticSearchOptions,
): Promise<void> {
  const now = Date.now();
  const projectIds = opts.project.flatMap(
    (value) => resolveExplicitIdFlag({ flagName: "--project", value }) ?? [],
  );
  const limit = opts.limit === undefined ? undefined : Number(opts.limit);
  if (
    limit !== undefined &&
    (!Number.isInteger(limit) || limit < 1 || limit > SEMANTIC_SEARCH_LIMIT_MAX)
  ) {
    throw new Error(`--limit must be 1-${SEMANTIC_SEARCH_LIMIT_MAX}.`);
  }
  const sdk = createCliPultSdk(getUrl());
  const result = await sdk.threads.experimental_semanticSearch({
    query,
    projectIds: projectIds.length === 0 ? null : projectIds,
    providerIds: opts.agent.length === 0 ? null : opts.agent,
    since: opts.since === undefined ? null : parseSinceOption(opts.since, now),
    includeArchived: opts.archived,
    ...(limit === undefined ? {} : { limit }),
  });
  if (outputJson(opts, result)) return;
  const projects = await sdk.projects.list({ includePersonal: true });
  printSemanticResults(
    result,
    new Map(projects.map((project) => [project.id, project.name])),
    now,
  );
}

export function printSemanticResults(
  result: ThreadSemanticSearchResult,
  projectNames: ReadonlyMap<string, string>,
  now: number,
): void {
  if (result.semantic.kind !== "ready") {
    console.log(`Keyword matches only: ${result.semantic.message}`);
  }
  if (result.results.length === 0) {
    console.log("No matching threads");
    return;
  }
  for (const entry of result.results) {
    const title =
      entry.thread.title ?? entry.thread.titleFallback ?? entry.thread.id;
    const timestamp = entry.messageAt ?? entry.thread.updatedAt;
    const meta = [
      projectNames.get(entry.thread.projectId) ?? entry.thread.projectId,
      new Date(timestamp).toLocaleDateString(),
      formatAge(timestamp, now),
      entry.thread.providerId,
      entry.thread.archivedAt === null ? null : "archived",
    ]
      .filter((part) => part !== null)
      .join(" · ");
    console.log(`${Math.round(entry.score * 100)}%  ${title}  (${entry.thread.id})`);
    console.log(`     ${meta}`);
    console.log(`     ${entry.snippet.text.replace(/\s+/gu, " ")}`);
  }
}

export function printIndexStatus(
  status: ThreadSemanticIndexStatus,
  projectNames: ReadonlyMap<string, string>,
): void {
  console.log(
    status.semantic.kind === "ready"
      ? `Embedding service: ${status.semantic.serviceName}`
      : `Search by meaning is unavailable: ${status.semantic.message}`,
  );
  console.log(
    `Indexed ${status.indexedMessages} of ${status.totalMessages} messages`,
  );
  if (status.lastError !== null) console.log(`Last error: ${status.lastError}`);
  for (const project of status.projects) {
    console.log(
      `  ${projectNames.get(project.projectId) ?? project.projectId}: ${project.indexedMessages}/${project.totalMessages}`,
    );
  }
}

export function registerSearchIndexCommand(
  parent: Command,
  getUrl: () => string,
): void {
  parent
    .command("search-index")
    .description("Show how much history the search-by-meaning index covers")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (opts: { json?: boolean }) => {
        const sdk = createCliPultSdk(getUrl());
        const status = await sdk.threads.experimental_semanticIndexStatus();
        if (outputJson(opts, status)) return;
        const projects = await sdk.projects.list({ includePersonal: true });
        printIndexStatus(
          status,
          new Map(projects.map((project) => [project.id, project.name])),
        );
      }),
    );
}
