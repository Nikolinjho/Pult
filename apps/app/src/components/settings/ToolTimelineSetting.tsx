import { useLanguage, useTranslate } from "@/lib/i18n";
import {
  TOOL_TIMELINE_DETAIL_LEVELS,
  TOOL_TIMELINE_KINDS,
  toolTimelineDetailLevelSchema,
  type ToolTimelineDetail,
  type ToolTimelineDetailLevel,
  type ToolTimelineKind,
} from "@pult/domain";
import { ToggleGroup, ToggleGroupItem } from "@pult/shared-ui/toggle-group";
import { LIST_HOVER_TRANSITION } from "@pult/shared-ui/motion";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  SettingsDetailRow,
  SettingsRowList,
  SettingsWithControl,
} from "@/components/ui/settings-section";
import { settingDescriptions } from "./setting-descriptions";

export const TOOL_TIMELINE_SETTING_LABEL = "Tool timeline";

export const TOOL_TIMELINE_KIND_LABELS: Record<ToolTimelineKind, string> = {
  fileReads: "File reads",
  searches: "Searches",
  shell: "Shell commands",
  fileEdits: "File edits",
  web: "Web fetch and search",
  tools: "MCP and other tools",
};

export const TOOL_TIMELINE_LEVEL_LABELS: Record<
  ToolTimelineDetailLevel,
  string
> = {
  hidden: "Hidden",
  title: "Title",
  summary: "Summary",
  full: "Full",
};

interface ToolTimelineSettingProps {
  disabled: boolean;
  onChange: (next: ToolTimelineDetail) => void;
  value: ToolTimelineDetail;
}

export function ToolTimelineSetting({
  disabled,
  onChange,
  value,
}: ToolTimelineSettingProps) {
  const t = useTranslate();
  const language = useLanguage();
  const levelLabel = (level: ToolTimelineDetailLevel) =>
    language === "ru" && level === "full"
      ? "Всё"
      : t(TOOL_TIMELINE_LEVEL_LABELS[level]);
  return (
    <SettingsWithControl
      label={TOOL_TIMELINE_SETTING_LABEL}
      description={settingDescriptions[TOOL_TIMELINE_SETTING_LABEL]}
      controlPlacement="below"
    >
      <SettingsRowList>
        {TOOL_TIMELINE_KINDS.map((kind) => (
          <SettingsDetailRow key={kind} label={TOOL_TIMELINE_KIND_LABELS[kind]}>
            <ToggleGroup
              type="single"
              aria-label={t(TOOL_TIMELINE_KIND_LABELS[kind])}
              value={value[kind]}
              disabled={disabled}
              onValueChange={(next) => {
                const level = toolTimelineDetailLevelSchema.safeParse(next);
                if (!level.success || level.data === value[kind]) return;
                onChange({ ...value, [kind]: level.data });
              }}
              className="grid w-full grid-cols-2 gap-0.5 @min-[22rem]/settings:grid-cols-4 rounded-md bg-muted/50 p-0.5 @min-[36rem]/settings:w-auto"
            >
              {TOOL_TIMELINE_DETAIL_LEVELS.map((level) => (
                <ToggleGroupItem
                  key={level}
                  value={level}
                  aria-label={`${t(TOOL_TIMELINE_KIND_LABELS[kind])}: ${levelLabel(level)}`}
                  className={cn(
                    "h-6 min-w-0 whitespace-nowrap rounded-sm px-2 text-xs font-normal text-muted-foreground shadow-none hover:bg-state-hover hover:text-foreground data-[state=on]:bg-state-active data-[state=on]:text-foreground data-[state=on]:hover:bg-state-active",
                    "max-md:pointer-coarse:h-9 max-md:pointer-coarse:text-sm",
                    LIST_HOVER_TRANSITION,
                  )}
                >
                  {levelLabel(level)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </SettingsDetailRow>
        ))}
      </SettingsRowList>
    </SettingsWithControl>
  );
}
