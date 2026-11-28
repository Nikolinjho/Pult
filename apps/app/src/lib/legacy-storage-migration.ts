import { LEGACY_LOCAL_STORAGE_PREFIXES } from "@pult/config/legacy-names";

const CURRENT_PREFIX_BY_LEGACY_SEPARATOR: Record<string, string> = {
  ".": "pult.",
  ":": "pult:",
};

function currentKeyFor(legacyKey: string): string | null {
  for (const prefix of LEGACY_LOCAL_STORAGE_PREFIXES) {
    if (!legacyKey.startsWith(prefix)) continue;
    const current = CURRENT_PREFIX_BY_LEGACY_SEPARATOR[prefix.slice(-1)];
    if (current === undefined) return null;
    return current + legacyKey.slice(prefix.length);
  }
  return null;
}

export function migrateLegacyLocalStorage(storage: Storage): number {
  try {
    const legacyKeys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key !== null && currentKeyFor(key) !== null) legacyKeys.push(key);
    }
    let copied = 0;
    for (const legacyKey of legacyKeys) {
      const currentKey = currentKeyFor(legacyKey);
      if (currentKey === null || storage.getItem(currentKey) !== null) continue;
      const value = storage.getItem(legacyKey);
      if (value === null) continue;
      storage.setItem(currentKey, value);
      copied += 1;
    }
    return copied;
  } catch {
    return 0;
  }
}
