import { fuzzyMatchText } from "@pult/fuzzy-match";
import type { PaletteAction } from "./palette-action";

export const PALETTE_RESULT_LIMIT = 50;

export interface RankedPaletteAction {
  action: PaletteAction;
  positions: readonly number[];
}

export interface RankPaletteActionsArgs {
  actions: readonly PaletteAction[];
  query: string;
  recentIds: readonly string[];
}

enum MatchKind {
  Fuzzy,
  Keyword,
  Title,
}

function matchKind(action: PaletteAction, query: string): MatchKind {
  if (action.title.toLowerCase().includes(query)) return MatchKind.Title;
  if (action.keywords?.some((keyword) => keyword.toLowerCase() === query)) {
    return MatchKind.Keyword;
  }
  return MatchKind.Fuzzy;
}

function titleMatchPositions(title: string, query: string): number[] {
  const positions: number[] = [];
  const haystack = title.toLowerCase();
  let cursor = Math.max(0, haystack.indexOf(query));
  for (const character of query) {
    if (character === " ") continue;
    const found = haystack.indexOf(character, cursor);
    if (found === -1) return [];
    positions.push(found);
    cursor = found + 1;
  }
  return positions;
}

export function rankPaletteActions(
  args: RankPaletteActionsArgs,
): RankedPaletteAction[] {
  const query = args.query.trim().toLowerCase();
  if (query === "") {
    return args.actions.map((action) => ({ action, positions: [] }));
  }

  const buildOrder = new Map(
    args.actions.map((action, index) => [action.id, index]),
  );
  const recentRank = new Map(
    args.recentIds.map((id, index) => [id, index] as const),
  );
  const rankOf = (action: PaletteAction) =>
    recentRank.get(action.id) ?? Number.MAX_SAFE_INTEGER;
  const orderOf = (action: PaletteAction) => buildOrder.get(action.id) ?? 0;

  const matches = fuzzyMatchText({
    items: args.actions,
    query,
    getText: (action) => action.title,
    getAliases: (action) => [action.group, ...(action.keywords ?? [])],
    limit: args.actions.length,
  });

  return matches
    .map(({ item, score }) => ({ item, score, kind: matchKind(item, query) }))
    .sort(
      (left, right) =>
        right.kind - left.kind ||
        right.score - left.score ||
        rankOf(left.item) - rankOf(right.item) ||
        orderOf(left.item) - orderOf(right.item),
    )
    .slice(0, PALETTE_RESULT_LIMIT)
    .map(({ item, kind }) => ({
      action: item,
      positions:
        kind === MatchKind.Keyword
          ? []
          : titleMatchPositions(item.title, query),
    }));
}
