import { useAtom, type WritableAtom } from "jotai";
import {
  AUTOMATIC_REPLACEMENT_PROVIDER,
  BUILT_IN_REPLACEMENT_PROVIDER,
  effectiveReplacementPreference,
  findAutomaticReplacement,
  replacementProviderKey,
} from "@/lib/plugin-replacement-preference";
import { useBuiltinPluginIds } from "@/lib/plugin-slots";
import { ChoiceDropdownSetting } from "./ChoiceDropdownSetting";
import { fillTemplate } from "@/lib/i18n";
import { useSettingsTranslate } from "./settings-i18n";

interface ReplacementProviderSlot {
  pluginId: string;
  id: string;
  title: string;
  description?: string;
}

export function ReplacementProviderSetting({
  label,
  description,
  triggerAriaLabel,
  builtInDescription,
  preferenceAtom,
  slots,
}: {
  label: string;
  description: string;
  triggerAriaLabel: string;
  builtInDescription?: string;
  preferenceAtom: WritableAtom<string, [string], void>;
  slots: readonly ReplacementProviderSlot[];
}) {
  const t = useSettingsTranslate();
  const [preference, setPreference] = useAtom(preferenceAtom);

  const builtinPluginIds = useBuiltinPluginIds();
  const isBuiltin = (slot: ReplacementProviderSlot) =>
    builtinPluginIds.has(slot.pluginId);
  const automaticProvider = findAutomaticReplacement(slots, builtinPluginIds);
  if (automaticProvider === undefined) return null;
  const automaticOption = {
    key: AUTOMATIC_REPLACEMENT_PROVIDER,
    title: "Automatic",
    description: fillTemplate(t("Chooses {name} ({source})."), {
      name: automaticProvider.title,
      source: isBuiltin(automaticProvider)
        ? t("built-in")
        : automaticProvider.pluginId,
    }),
  };
  const builtInOption =
    builtInDescription === undefined
      ? null
      : {
          key: BUILT_IN_REPLACEMENT_PROVIDER,
          title: "Pult (built-in)",
          description: builtInDescription,
        };
  const optionFor = (slot: ReplacementProviderSlot) =>
    isBuiltin(slot)
      ? {
          key: replacementProviderKey(slot),
          title: fillTemplate(t("{name} (built-in)"), { name: slot.title }),
          description: slot.description ?? "",
        }
      : {
          key: replacementProviderKey(slot),
          title: slot.title,
          description:
            slot.description === undefined
              ? fillTemplate(t("From the {plugin} plugin."), {
                  plugin: slot.pluginId,
                })
              : fillTemplate(t("{plugin} plugin. {description}"), {
                  plugin: slot.pluginId,
                  description: slot.description,
                }),
        };
  const options = [
    automaticOption,
    ...slots.filter((slot) => !isBuiltin(slot)).map(optionFor),
    ...slots.filter(isBuiltin).map(optionFor),
    ...(builtInOption === null ? [] : [builtInOption]),
  ];
  const effectivePreference = effectiveReplacementPreference(slots, preference);
  const selected =
    options.find((option) => option.key === effectivePreference) ??
    automaticOption;

  return (
    <ChoiceDropdownSetting
      label={label}
      description={description}
      triggerAriaLabel={triggerAriaLabel}
      options={options}
      selected={selected}
      onSelect={setPreference}
    />
  );
}
