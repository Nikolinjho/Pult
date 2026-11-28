import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const directory = join(homedir(), ".claude", "cache", "model-catalog");
const snapshotPath = process.argv[2];
const caches = readdirSync(directory)
  .filter((name) => name.endsWith("-cc.json"))
  .map((name) => JSON.parse(readFileSync(join(directory, name), "utf8")));
const states = caches.map((cache) => ({
  version: cache.version,
  fetchedAt: cache.fetchedAt,
  staleAt: cache.staleAt,
  models: cache.catalog.config.models.length,
}));
process.stdout.write(`${JSON.stringify({ now: Date.now(), states })}\n`);
if (snapshotPath && caches.length === 1) {
  const [cache] = caches;
  const config = cache.catalog.config;
  writeFileSync(snapshotPath, `${JSON.stringify({
    takenAt: Date.now(),
    version: cache.version,
    fetchedAt: cache.fetchedAt,
    staleAt: cache.staleAt,
    surface: cache.catalog.surface,
    stateModel: cache.catalog.state?.model,
    aliasTargets: Object.fromEntries(
      Object.entries(config.provider_alias_targets ?? {}).map(([alias, target]) => [alias, target.default]),
    ),
    models: config.models.map((model) => ({
      id: model.id,
      name: model.name,
      description: model.description ?? null,
      section: model.section,
      thinkingType: model.thinking?.type ?? null,
      effortLevels: model.runtime?.effort_levels ?? null,
      defaultEffort: model.runtime?.default_effort ?? null,
      fastMode: model.fast_mode !== undefined,
      runtimeCapabilities: model.runtime?.capabilities ?? [],
      autoPermissionMode: model.auto_permission_mode ?? null,
      maxInputTokens: model.runtime?.max_input_tokens ?? null,
      minClaudeCodeVersion: model.min_claude_code_version ?? null,
    })),
  }, null, 2)}\n`);
}
