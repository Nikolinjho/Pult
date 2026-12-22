import { useTranslate } from "@/lib/i18n";
import { useRef } from "react";
import { useAtom } from "jotai";
import {
  builtInThemes,
  CUSTOM_THEME_CSS_MAX_LENGTH,
  type AppTheme,
  type PluginThemeMeta,
} from "@pult/domain";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { COARSE_POINTER_ICON_SIZE_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@pult/shared-ui/dropdown-menu";
import { cn } from "@pult/shared-ui/lib/utils";
import { SettingsWithControl } from "@/components/ui/settings-section";
import { appToast } from "@/components/ui/app-toast";
import { settingDescription } from "@/components/settings/setting-descriptions";
import { SettingResetButton } from "@/components/settings/AppearancePreferenceRows";
import { useCreatePalette } from "@/hooks/mutations/settings-mutations";
import { darkPaletteAtom } from "@/lib/appearance/appearance-preferences";
import {
  downloadPaletteFile,
  duplicatePaletteName,
  uniquePaletteName,
} from "@/lib/appearance/palette-files";
import { resolveAppThemeCss } from "@/lib/themes";

const TRIGGER_CLASS =
  "h-7 w-full justify-between border-border/60 bg-card px-2 text-xs @min-[36rem]/settings:w-44";

interface PaletteEntry {
  id: string;
  name: string;
}

function paletteEntries(
  customThemes: readonly string[],
  pluginThemes: readonly PluginThemeMeta[],
): PaletteEntry[] {
  return [
    ...builtInThemes.map((theme) => ({ id: theme.id, name: theme.name })),
    ...customThemes.map((name) => ({ id: name, name })),
    ...pluginThemes.map((theme) => ({ id: theme.id, name: theme.name })),
  ];
}

export function DarkPaletteSetting({
  customThemes,
  pluginThemes,
  disabled,
}: {
  customThemes: readonly string[];
  pluginThemes: readonly PluginThemeMeta[];
  disabled: boolean;
}) {
  const t = useTranslate();
  const [darkPalette, setDarkPalette] = useAtom(darkPaletteAtom);
  const entries = paletteEntries(customThemes, pluginThemes);
  const selectedName =
    darkPalette === null
      ? t("Same as palette")
      : (entries.find((entry) => entry.id === darkPalette)?.name ??
        darkPalette);
  return (
    <SettingsWithControl
      label="Dark palette"
      description={settingDescription("Dark palette")}
    >
      <div className="flex w-full min-w-0 items-center justify-end gap-2 @min-[36rem]/settings:w-auto">
        {darkPalette !== null ? (
          <SettingResetButton
            label={t("Reset dark palette to default")}
            onReset={() => setDarkPalette(null)}
          />
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className={TRIGGER_CLASS}
              aria-label={`${t("Dark palette")}: ${selectedName}`}
              disabled={disabled}
            >
              <span className="min-w-0 truncate">{selectedName}</span>
              <Icon
                name="ChevronDown"
                className="size-3.5 text-muted-foreground"
              />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="min-w-[var(--radix-dropdown-menu-trigger-width)]"
          >
            <DropdownMenuItem
              role="menuitemradio"
              aria-checked={darkPalette === null}
              onSelect={() => setDarkPalette(null)}
            >
              {t("Same as palette")}
              <CheckMark active={darkPalette === null} />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {entries.map((entry) => (
              <DropdownMenuItem
                key={entry.id}
                role="menuitemradio"
                aria-checked={darkPalette === entry.id}
                onSelect={() => setDarkPalette(entry.id)}
              >
                <span className="min-w-0 truncate">{entry.name}</span>
                <CheckMark active={darkPalette === entry.id} />
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </SettingsWithControl>
  );
}

function CheckMark({ active }: { active: boolean }) {
  return (
    <Icon
      name="Check"
      className={cn(
        "ml-auto",
        !active && "opacity-0",
        COARSE_POINTER_ICON_SIZE_CLASS,
      )}
    />
  );
}

export function PaletteFileSetting({
  appearance,
  customThemes,
  pluginThemes,
  disabled,
  onActivate,
}: {
  appearance: AppTheme;
  customThemes: readonly string[];
  pluginThemes: readonly PluginThemeMeta[];
  disabled: boolean;
  onActivate: (themeId: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const t = useTranslate();
  const createPalette = useCreatePalette();
  const css = resolveAppThemeCss(appearance);
  const sourceName =
    paletteEntries(customThemes, pluginThemes).find(
      (entry) => entry.id === appearance.themeId,
    )?.name ?? appearance.themeId;
  const hasCss = css.trim().length > 0;
  const busy = disabled || createPalette.isPending;

  const create = (name: string, paletteCss: string, verb: string) => {
    createPalette.mutate(
      { name, css: paletteCss },
      {
        onSuccess: (created) => {
          onActivate(created.themeId);
          appToast.success(`${verb} palette ${created.themeId}`);
        },
      },
    );
  };

  return (
    <SettingsWithControl
      label="Palette file"
      description={settingDescription("Palette file")}
    >
      <div className="flex w-full min-w-0 flex-wrap items-center justify-end gap-2 @min-[36rem]/settings:w-auto">
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs"
          disabled={busy || !hasCss}
          onClick={() => downloadPaletteFile(sourceName, css)}
        >
          <Icon name="Download" className="size-3.5" />
          {t("Export")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
        >
          <Icon name="ArrowUp" className="size-3.5" />
          {t("Import")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs"
          disabled={busy || !hasCss}
          onClick={() =>
            create(
              duplicatePaletteName(
                appearance.themeId,
                sourceName,
                customThemes,
              ),
              css,
              "Duplicated",
            )
          }
        >
          <Icon name="Copy" className="size-3.5" />
          {t("Duplicate")}
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".css,text/css"
          className="hidden"
          aria-label={t("Import palette file")}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file === undefined) return;
            if (file.size > CUSTOM_THEME_CSS_MAX_LENGTH) {
              appToast.error("Palette file is too large");
              return;
            }
            void file.text().then((text) => {
              if (text.trim().length === 0) {
                appToast.error("Palette file is empty");
                return;
              }
              create(
                uniquePaletteName(file.name, customThemes),
                text,
                "Imported",
              );
            });
          }}
        />
      </div>
    </SettingsWithControl>
  );
}
