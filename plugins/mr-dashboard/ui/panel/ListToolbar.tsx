import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import { sortSchema, type Application } from "../../contract";
import { SORT_OPTIONS } from "./format";
import type { ListView } from "./usePanelPreferences";

const TRIGGER_CLASS = "h-7 max-w-56 gap-1 px-2 text-xs";

export function applicationFilterLabel(
  view: Pick<ListView, "applicationIds">,
  applications: readonly Application[],
): string {
  const ids = view.applicationIds;
  if (ids === null) return "All applications";
  const selected = applications.filter((app) => ids.includes(app.id));
  if (selected.length === 0) return "No applications";
  if (selected.length === 1) return selected[0]!.name;
  return `${selected.length} applications`;
}

export function toggleApplication(
  view: ListView,
  applications: readonly Application[],
  applicationId: string,
): ListView {
  const all = applications.map((app) => app.id);
  const current = view.applicationIds ?? all;
  const next = current.includes(applicationId)
    ? current.filter((id) => id !== applicationId)
    : [...current, applicationId];
  const coversAll = all.every((id) => next.includes(id));
  return { ...view, applicationIds: coversAll ? null : next };
}

export function ListToolbarControls({
  view,
  applications,
  onChange,
}: {
  view: ListView;
  applications: readonly Application[];
  onChange: (view: ListView) => void;
}) {
  const sortLabel =
    SORT_OPTIONS.find((option) => option.value === view.sort)?.label ??
    view.sort;
  const ids = view.applicationIds;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className={TRIGGER_CLASS}
            aria-label="Filter by application"
          >
            <span className="min-w-0 truncate">
              {applicationFilterLabel(view, applications)}
            </span>
            <Icon
              name="ChevronDown"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-96 min-w-56">
          <DropdownMenuCheckboxItem
            checked={ids === null}
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={() =>
              onChange({ ...view, applicationIds: ids === null ? [] : null })
            }
          >
            All applications
          </DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
          {applications.map((app) => (
            <DropdownMenuCheckboxItem
              key={app.id}
              checked={ids === null || ids.includes(app.id)}
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={() =>
                onChange(toggleApplication(view, applications, app.id))
              }
            >
              <span className="min-w-0 truncate">{app.name}</span>
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className={TRIGGER_CLASS}
            aria-label="Sort and group"
          >
            <Icon
              name="ArrowUpDown"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <span className="min-w-0 truncate">{sortLabel}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-52">
          <DropdownMenuLabel className="text-xs text-muted-foreground">
            Sort by
          </DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={view.sort}
            onValueChange={(value) => {
              const sort = sortSchema.safeParse(value);
              if (sort.success) onChange({ ...view, sort: sort.data });
            }}
          >
            {SORT_OPTIONS.map((option) => (
              <DropdownMenuRadioItem key={option.value} value={option.value}>
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem
            checked={view.grouped}
            onCheckedChange={(checked) =>
              onChange({ ...view, grouped: checked === true })
            }
          >
            Group by application
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
