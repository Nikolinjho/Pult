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
): string {
  return checkboxFilterSummary(
    view.applicationIds,
    applicationOptions(applications),
    {
      all: "Applications",
      none: "No applications",
      many: (count) => `${count} applications`,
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
  return (
    <CheckboxFilterPicker
      label="Applications"
      allLabel="All applications"
      triggerLabel={applicationFilterLabel(view, applications)}
      options={applicationOptions(applications)}
      selection={view.applicationIds}
      onChange={(applicationIds) =>
        onChange({
          ...view,
          applicationIds: applicationIds === null ? null : [...applicationIds],
        })
      }
      emptyText="No applications match."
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
  return (
    <ListViewMenu
      label="Merge requests"
      side="bottom"
      align="end"
      sideOffset={4}
      trailing={
        onToggleHideMerged === null ? null : (
          <ListViewMenuCheckItem
            checked={hideMerged}
            onToggle={onToggleHideMerged}
          >
            Hide merged
          </ListViewMenuCheckItem>
        )
      }
      pages={[
        {
          id: "organize",
          label: "Organize",
          icon: "Layers",
          contentClassName: LIST_VIEW_ORGANIZE_CONTENT_CLASS,
          render: () => (
            <ListViewMenuSection label="Groups">
              <ListViewMenuCheckItem
                checked={view.grouped}
                onToggle={() => onChange({ ...view, grouped: !view.grouped })}
              >
                By application
              </ListViewMenuCheckItem>
            </ListViewMenuSection>
          ),
        },
        {
          id: "sort",
          label: "Sort by",
          icon: "ArrowUpDown",
          render: () => (
            <ListViewSortItems
              options={SORT_OPTIONS}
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
