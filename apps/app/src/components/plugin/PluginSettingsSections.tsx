import { useTranslate } from "@/lib/i18n";
import {
  usePluginSlotKind,
  type PluginSettingsSectionSlot,
} from "@/lib/plugin-slots";
import { PluginSlotMount } from "./PluginSlotMount";

export function PluginSettingsSections({ pluginId }: { pluginId: string }) {
  const settingsSections = usePluginSlotKind("settingsSections");
  const sections = settingsSections.filter(
    (section) =>
      section.pluginId === pluginId && section.experimental_page === undefined,
  );
  if (sections.length === 0) return null;
  return <PluginSettingsSectionList sections={sections} />;
}

export function PluginMobileSettingsSections({
  pluginId,
}: {
  pluginId: string | null;
}) {
  return <PluginPageSettingsSections page="mobile" pluginId={pluginId} />;
}

export function PluginPageSettingsSections({
  page,
  pluginId,
}: {
  page: NonNullable<PluginSettingsSectionSlot["experimental_page"]>;
  pluginId: string | null;
}) {
  const settingsSections = usePluginSlotKind("settingsSections");
  const sections = settingsSections.filter(
    (section) =>
      section.experimental_page === page && section.pluginId === pluginId,
  );
  if (sections.length === 0) return null;
  return <PluginSettingsSectionList sections={sections} />;
}

function PluginSettingsSectionList({
  sections,
}: {
  sections: readonly PluginSettingsSectionSlot[];
}) {
  const t = useTranslate();
  return (
    <div className="space-y-6" data-testid="plugin-settings-sections">
      {sections.map((section) => {
        const key = `${section.pluginId}/${section.id}/${section.generation}`;
        return (
          <div
            key={key}
            className="space-y-3"
            data-settings-anchor={section.id}
          >
            {section.title === undefined ? null : (
              <h3 className="text-xs font-medium text-foreground">
                {t(section.title)}
              </h3>
            )}
            {section.description === undefined ? null : (
              <p className="text-xs leading-snug text-subtle-foreground/75">
                {t(section.description)}
              </p>
            )}
            <PluginSlotMount
              pluginId={section.pluginId}
              slotKind="settingsSection"
              slotId={section.id}
            >
              <section.component />
            </PluginSlotMount>
          </div>
        );
      })}
    </div>
  );
}
