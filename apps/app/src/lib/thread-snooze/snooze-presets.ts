import { createSyncedPreferenceAtom } from "@/lib/ui-preferences/synced-preference-atom";

export const snoozePresetsAtom = createSyncedPreferenceAtom(
  "threads.snoozePresets",
);
