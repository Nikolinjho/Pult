import { resolve } from "node:path";
import {
  applyRebrand,
  reportLeftovers,
  type Leftover,
} from "../rebrand/rebrand.js";
import { repoRoot, runMainIfEntrypoint } from "../lib/script-entry.js";

const USAGE = [
  "Usage:",
  "  rebrand apply [root] [--dry-run]   rename bb paths and tokens to Pult",
  "  rebrand report [root] [--json]     list remaining bb tokens with reasons",
  "",
  "root defaults to the repository root. The file set is git ls-files",
  "(tracked plus untracked files that are not ignored).",
].join("\n");

interface ParsedArgs {
  readonly command: "apply" | "report" | "help";
  readonly root: string;
  readonly dryRun: boolean;
  readonly json: boolean;
}

export function parseRebrandArgs(args: readonly string[]): ParsedArgs {
  const flags = new Set(args.filter((arg) => arg.startsWith("-")));
  const positional = args.filter((arg) => !arg.startsWith("-"));
  for (const flag of flags) {
    if (!["--dry-run", "--json", "--help", "-h"].includes(flag)) {
      throw new Error(`Unknown flag: ${flag}\n\n${USAGE}`);
    }
  }
  const [command, root, ...rest] = positional;
  if (flags.has("--help") || flags.has("-h") || command === undefined) {
    return { command: "help", root: repoRoot, dryRun: false, json: false };
  }
  if (command !== "apply" && command !== "report") {
    throw new Error(`Unknown command: ${command}\n\n${USAGE}`);
  }
  if (rest.length > 0) {
    throw new Error(`Unexpected arguments: ${rest.join(" ")}\n\n${USAGE}`);
  }
  return {
    command,
    root: root === undefined ? repoRoot : resolve(root),
    dryRun: flags.has("--dry-run"),
    json: flags.has("--json"),
  };
}

function formatLeftover(item: Leftover): string {
  return `${item.file}:${item.line}\t${item.token}\t${item.reason}`;
}

function summarize(leftovers: readonly Leftover[]): string {
  const counts = new Map<string, number>();
  for (const item of leftovers) {
    const kind = item.reason.slice(0, item.reason.indexOf(":"));
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const files = new Set(leftovers.map((item) => item.file)).size;
  const parts = [...counts.entries()].map(
    ([kind, count]) => `${kind} ${count}`,
  );
  return `${leftovers.length} leftovers in ${files} files (${parts.join(", ")})`;
}

async function main(args: string[] = process.argv.slice(2)): Promise<void> {
  const parsed = parseRebrandArgs(args);
  if (parsed.command === "help") {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  const startedAt = performance.now();
  if (parsed.command === "apply") {
    const result = await applyRebrand(parsed.root, { dryRun: parsed.dryRun });
    for (const item of result.casingReview) {
      process.stdout.write(`${formatLeftover(item)}\n`);
    }
    const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
    process.stdout.write(
      `${parsed.dryRun ? "dry run: would rename" : "renamed"} ${result.renamedPaths} paths, ${parsed.dryRun ? "would edit" : "edited"} ${result.editedFiles} files, ${result.casingReview.length} casing items to review (${seconds}s)\n`,
    );
    return;
  }
  const leftovers = await reportLeftovers(parsed.root);
  if (parsed.json) {
    process.stdout.write(`${JSON.stringify(leftovers, null, 2)}\n`);
  } else {
    for (const item of leftovers) {
      process.stdout.write(`${formatLeftover(item)}\n`);
    }
    const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
    process.stdout.write(`${summarize(leftovers)} (${seconds}s)\n`);
  }
  if (leftovers.length > 0) {
    process.exitCode = 1;
  }
}

runMainIfEntrypoint(import.meta.url, main);
