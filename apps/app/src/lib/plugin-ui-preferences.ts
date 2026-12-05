import { atom, useAtomValue } from "jotai";
import {
  getUiPreferenceDefault,
  isUiPreferenceKey,
  type UiPreferenceKey,
  type UiPreferenceValue,
} from "@pult/domain";
import { useUiPreferences } from "@/hooks/queries/system-queries";
import { getRegisteredUiPreferenceAtom } from "./ui-preferences/ui-preferences-sync";

const unregisteredPreferenceAtom = atom<undefined>(undefined);

export function usePluginUiPreference<Key extends UiPreferenceKey>(
  key: Key,
): UiPreferenceValue<Key> {
  const known = isUiPreferenceKey(key);
  const registered = known ? getRegisteredUiPreferenceAtom(key) : undefined;
  const local = useAtomValue(registered ?? unregisteredPreferenceAtom);
  const { data } = useUiPreferences({ enabled: known });
  if (!known) return undefined as UiPreferenceValue<Key>;
  if (registered !== undefined) return local as UiPreferenceValue<Key>;
  const entry = data?.preferences[key];
  return entry === undefined
    ? getUiPreferenceDefault(key)
    : (entry.value as UiPreferenceValue<Key>);
}
