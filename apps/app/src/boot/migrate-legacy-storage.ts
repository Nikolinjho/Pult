import { migrateLegacyLocalStorage } from "@/lib/legacy-storage-migration";

try {
  migrateLegacyLocalStorage(window.localStorage);
} catch {}
