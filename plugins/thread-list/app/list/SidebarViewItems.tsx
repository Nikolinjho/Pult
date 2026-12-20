import {
  QUEUE_FILTER_LABELS,
  useTranslate,
  useThreadListLanguage,
} from "../language.js";
import { useSidebarData } from "../model/use-sidebar-data.js";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  DropdownMenuGroup,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  LIST_VIEW_ORGANIZE_CONTENT_CLASS,
  ListViewMenuCheckItem,
  ListViewMenuRadioItem,
  ListViewMenuSection,
  ListViewSortItems,
  type ListViewMenuPage,
} from "@/components/ui/list-view-menu";
import {
  sidebarQueueFilterAtom,
  sidebarThreadLifecyclesAtom,
  sidebarOrganizationModeAtom,
  sidebarChronologicalSortAtom,
  sidebarSortDirectionAtom,
  sidebarGroupThreadsByEnvironmentAtom,
  sidebarEnvironmentGroupingAtom,
  sidebarGroupByReadStatusAtom,
  sidebarShowProviderIconsAtom,
  sidebarShowRowMetadataAtom,
  sidebarShowEmptyProjectsAtom,
} from "../preferences/atoms.js";

const SIDEBAR_ORGANIZE_OPTIONS = [
  { label: "By project", mode: "project" },
  { label: "By machine", mode: "machine" },
  { label: "Custom", mode: "chronological" },
] as const;

const SIDEBAR_SORT_OPTIONS = [
  { label: "Updated at", value: "updated", direction: "descending" },
  { label: "Created at", value: "created", direction: "descending" },
  { label: "Alphabetical", value: "alpha", direction: "ascending" },
] as const;

export const SIDEBAR_VIEW_PAGES: readonly ListViewMenuPage[] = [
  {
    id: "organize",
    label: "Organize",
    icon: "Layers",
    contentClassName: LIST_VIEW_ORGANIZE_CONTENT_CLASS,
    render: () => <SidebarOrganizeItems />,
  },
  {
    id: "sort",
    label: "Sort by",
    icon: "ArrowUpDown",
    render: () => <SidebarSortItems />,
  },
  {
    id: "filter",
    label: "Filter",
    icon: "SlidersHorizontal",
    render: () => <SidebarFilterItems />,
  },
];

function SidebarFilterItems() {
  const t = useTranslate();
  const [lifecycles, setLifecycles] = useAtom(sidebarThreadLifecyclesAtom);
  const [filter, setFilter] = useAtom(sidebarQueueFilterAtom);
  const { queueThreads } = useSidebarData();
  const organization = useAtomValue(sidebarOrganizationModeAtom);
  const [showEmptyProjects, setShowEmptyProjects] = useAtom(
    sidebarShowEmptyProjectsAtom,
  );
  return (
    <DropdownMenuGroup aria-label={t("Filter")}>
      {(["active", "archived"] as const).map((lifecycle) => {
        const checked = lifecycles.includes(lifecycle);
        const required = checked && lifecycles.length === 1;
        return (
          <ListViewMenuCheckItem
            key={lifecycle}
            checked={checked}
            title={
              required ? t("Keep at least one filter selected") : undefined
            }
            onToggle={() => {
              if (required) return;
              setLifecycles(
                checked
                  ? lifecycles.filter((value) => value !== lifecycle)
                  : [...lifecycles, lifecycle],
              );
            }}
          >
            {t(lifecycle === "active" ? "Active" : "Archived")}
          </ListViewMenuCheckItem>
        );
      })}
      {organization === "project" && (
        <ListViewMenuCheckItem
          checked={showEmptyProjects}
          onToggle={() => setShowEmptyProjects(!showEmptyProjects)}
        >
          {t("Empty projects")}
        </ListViewMenuCheckItem>
      )}
      <DropdownMenuSeparator />
      <ListViewMenuSection label={t("Send status")}>
        {(["all", "waiting", "failed"] as const).map((value) => (
          <ListViewMenuRadioItem
            key={value}
            checked={filter === value}
            onSelect={() => setFilter(value)}
          >
            {t(QUEUE_FILTER_LABELS[value])} · {queueThreads[value].length}
          </ListViewMenuRadioItem>
        ))}
      </ListViewMenuSection>
    </DropdownMenuGroup>
  );
}

function SidebarOrganizeItems() {
  const t = useTranslate();
  const [organization, setOrganization] = useAtom(sidebarOrganizationModeAtom);
  const setEnvironmentGrouping = useSetAtom(sidebarEnvironmentGroupingAtom);
  const groupByEnvironment = useAtomValue(sidebarGroupThreadsByEnvironmentAtom);
  const [groupByReadStatus, setGroupByReadStatus] = useAtom(
    sidebarGroupByReadStatusAtom,
  );
  const [showProviderIcons, setShowProviderIcons] = useAtom(
    sidebarShowProviderIconsAtom,
  );
  const [showRowMetadata, setShowRowMetadata] = useAtom(
    sidebarShowRowMetadataAtom,
  );
  return (
    <>
      <ListViewMenuSection label={t("Sections")}>
        {SIDEBAR_ORGANIZE_OPTIONS.map((option) => (
          <ListViewMenuRadioItem
            key={option.mode}
            checked={organization === option.mode}
            onSelect={() => setOrganization(option.mode)}
          >
            {t(option.label)}
          </ListViewMenuRadioItem>
        ))}
      </ListViewMenuSection>
      <DropdownMenuSeparator />
      <ListViewMenuSection label={t("Groups")}>
        <ListViewMenuCheckItem
          checked={groupByEnvironment}
          onToggle={() => {
            setEnvironmentGrouping(!groupByEnvironment);
            if (!groupByEnvironment) setGroupByReadStatus(false);
          }}
        >
          {t("By environment")}
        </ListViewMenuCheckItem>
        <ListViewMenuCheckItem
          checked={groupByReadStatus}
          onToggle={() => setGroupByReadStatus(!groupByReadStatus)}
        >
          {t("By read status")}
        </ListViewMenuCheckItem>
      </ListViewMenuSection>
      <DropdownMenuSeparator />
      <ListViewMenuSection label={t("Rows")}>
        <ListViewMenuCheckItem
          checked={showProviderIcons}
          onToggle={() => setShowProviderIcons(!showProviderIcons)}
        >
          {t("Provider icons")}
        </ListViewMenuCheckItem>
        <ListViewMenuCheckItem
          checked={showRowMetadata}
          onToggle={() => setShowRowMetadata(!showRowMetadata)}
        >
          {t("Metadata")}
        </ListViewMenuCheckItem>
      </ListViewMenuSection>
    </>
  );
}

function SidebarSortItems() {
  const language = useThreadListLanguage();
  const t = useTranslate();
  const [sort, setSort] = useAtom(sidebarChronologicalSortAtom);
  const [savedDirection, setDirection] = useAtom(sidebarSortDirectionAtom);
  return (
    <ListViewSortItems
      language={language}
      options={SIDEBAR_SORT_OPTIONS.map((option) => ({
        ...option,
        label: t(option.label),
      }))}
      value={sort === "none" ? "updated" : sort}
      direction={savedDirection}
      onChange={(value, direction) => {
        setSort(value);
        if (direction !== null) setDirection(direction);
      }}
    />
  );
}
