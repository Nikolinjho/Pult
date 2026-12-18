import { usePanelLanguage } from "./language";
import {
  CheckboxFilterPicker,
  checkboxFilterSummary,
  type CheckboxFilterOption,
} from "@/components/ui/checkbox-filter-picker";
import {
  LIST_VIEW_ORGANIZE_CONTENT_CLASS,
  ListViewMenu,
  ListViewMenuCheckItem,
  ListViewMenuSection,
  ListViewSortItems,
} from "@/components/ui/list-view-menu";
import type { Application } from "../../contract";
import { SORT_OPTIONS } from "./format";
import type { ListView } from "./usePanelPreferences";

function applicationOptions(
  applications: readonly Application[],
): CheckboxFilterOption[] {
  return applications.map((app) => ({
    value: app.id,
    label: app.name,
    detail: app.projectPath,
  }));
}

export function applicationFilterLabel(
  view: Pick<ListView, "applicationIds">,
  applications: readonly Application[],
  ru = false,
): string {
  return checkboxFilterSummary(
    view.applicationIds,
    applicationOptions(applications),
    {
      all: ru ? "Приложения" : "Applications",
      none: ru ? "Нет приложений" : "No applications",
      many: (count) => (ru ? `Приложений — ${count}` : `${count} applications`),
    },
  );
}

export function ApplicationFilter({
  view,
  applications,
  onChange,
}: {
  view: ListView;
  applications: readonly Application[];
  onChange: (view: ListView) => void;
}) {
  const { t, ru } = usePanelLanguage();
  return (
    <CheckboxFilterPicker
      {...(ru
        ? {
            filterLabel: "Фильтр по приложениям",
            searchPlaceholder: "Поиск приложений",
          }
        : {})}
      label={t("Applications")}
      allLabel={t("All applications")}
      triggerLabel={applicationFilterLabel(view, applications, ru)}
      options={applicationOptions(applications)}
      selection={view.applicationIds}
      onChange={(applicationIds) =>
        onChange({
          ...view,
          applicationIds: applicationIds === null ? null : [...applicationIds],
        })
      }
      emptyText={t("No applications match.")}
    />
  );
}

export function ListViewOptions({
  view,
  onChange,
  hideMerged,
  onToggleHideMerged,
}: {
  view: ListView;
  onChange: (view: ListView) => void;
  hideMerged: boolean;
  onToggleHideMerged: (() => void) | null;
}) {
  const { t, ru } = usePanelLanguage();
  return (
    <ListViewMenu
      language={ru ? "ru" : "en"}
      label={t("Merge requests")}
      side="bottom"
      align="end"
      sideOffset={4}
      trailing={
        onToggleHideMerged === null ? null : (
          <ListViewMenuCheckItem
            checked={hideMerged}
            onToggle={onToggleHideMerged}
          >
            {t("Hide merged")}
          </ListViewMenuCheckItem>
        )
      }
      pages={[
        {
          id: "organize",
          label: t("Organize"),
          icon: "Layers",
          contentClassName: LIST_VIEW_ORGANIZE_CONTENT_CLASS,
          render: () => (
            <ListViewMenuSection label={t("Groups")}>
              <ListViewMenuCheckItem
                checked={view.grouped}
                onToggle={() => onChange({ ...view, grouped: !view.grouped })}
              >
                {t("By application")}
              </ListViewMenuCheckItem>
            </ListViewMenuSection>
          ),
        },
        {
          id: "sort",
          label: t("Sort by"),
          icon: "ArrowUpDown",
          render: () => (
            <ListViewSortItems
              language={ru ? "ru" : "en"}
              options={SORT_OPTIONS.map((item) => ({
                ...item,
                label: t(item.label),
              }))}
              value={view.sort}
              direction={null}
              onChange={(sort) => onChange({ ...view, sort })}
            />
          ),
        },
      ]}
    />
  );
}
