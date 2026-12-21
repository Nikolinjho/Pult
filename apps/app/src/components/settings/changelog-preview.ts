import changelogSource from "../../../../../CHANGELOG.md?raw";
import { parseChangelog } from "../../../../../changelog-parser";
import { RELEASE_META } from "../../../../../changelog-metadata";

export { RELEASE_META };
export type {
  ChangelogBlock,
  ChangelogEntry,
} from "../../../../../changelog-parser";

const RELEASE_META_ENTRY_PATTERN =
  /"(\d+(?:\.\d+){1,3})":\s*\{\s*date:\s*"([^"\\]+)",\s*headline:\s*"([^"\\]+)",?\s*\}/g;

export type ReleaseMeta = (typeof RELEASE_META)[string];

export const CHANGELOG_ENTRIES = parseChangelog(changelogSource).filter(
  (entry) => entry.version !== "Unreleased",
);

export function parseReleaseMeta(source: string): Record<string, ReleaseMeta> {
  const meta: Record<string, ReleaseMeta> = {};
  for (const [, version, date, headline] of source.matchAll(
    RELEASE_META_ENTRY_PATTERN,
  )) {
    meta[version] = { date, headline };
  }
  return meta;
}
