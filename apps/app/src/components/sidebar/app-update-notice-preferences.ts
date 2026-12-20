import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { createJsonLocalStorage } from "@/lib/browser-storage";
import { createSyncedPreferenceAtom } from "@/lib/ui-preferences/synced-preference-atom";

export const skippedAppUpdatesAtom = createSyncedPreferenceAtom(
  "sidebar.updates.skipped",
);

export const installedChangesOpenAtom = atom(false);

export const appUpdateToastShownVersionAtom = atomWithStorage<string | null>(
  "pult.appUpdate.toastShownVersion",
  null,
  createJsonLocalStorage<string | null>(),
  { getOnInit: true },
);
