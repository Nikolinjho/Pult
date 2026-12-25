import { SEASONS, type Season, seasonOfDate } from "./seasons.js";

const STORAGE_KEY = "pult-tailscale.qr-tree-season";

export function readSeason(now: Date): Season {
  try {
    const stored = globalThis.localStorage?.getItem(STORAGE_KEY);
    const chosen = SEASONS.find((season) => season === stored);
    if (chosen) return chosen;
  } catch {
    return seasonOfDate(now);
  }
  return seasonOfDate(now);
}

export function saveSeason(season: Season, now: Date): void {
  try {
    if (season === seasonOfDate(now))
      globalThis.localStorage?.removeItem(STORAGE_KEY);
    else globalThis.localStorage?.setItem(STORAGE_KEY, season);
  } catch {
    return;
  }
}
