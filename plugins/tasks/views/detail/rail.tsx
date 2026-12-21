import { useState } from "react";
import type {
  Label,
  Project,
  Task,
  TaskPriority,
  TaskStatus,
  TaskThread,
} from "../../shared/contract.js";
import { TASK_PRIORITIES, TASK_STATUSES } from "../../shared/contract.js";
import type { Preset } from "../../shared/contract.js";
import { errorMessage } from "../../shared/errors.js";
import {
  selectPultProjects,
  useTasksQuery,
  useTasksRpc,
} from "../../shell/data.js";
import { PriorityIcon, StatusIcon, isActiveThread } from "./meta.js";
import { localIsoDate } from "../list/lib.js";
import { DispatchControl } from "./threads.js";
import { LabelPicker } from "../label-picker.js";
import { useTaskLanguage } from "../language.js";
import { PultProjectLinkPicker } from "../manage/pult-project-link.js";
import type { PultProjectOption } from "../../shared/contract.js";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

export interface TaskPropertyUpdate {
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string | null;
  labelIds?: string[];
}

interface TaskPropertiesProps {
  task: Task;
  project: Project | undefined;
  projects: Project[] | undefined;
  labels: Label[] | undefined;
  threads: TaskThread[];
  onUpdate: (update: TaskPropertyUpdate) => void;
  onMoveToProject: (projectId: string) => void;
}

function LabelChip({ label }: { label: Label }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-secondary px-2 py-0.5 text-xs text-muted-foreground">
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: label.color }}
      />
      <span className="wrap-anywhere">{label.name}</span>
    </span>
  );
}

function StatusMenu({
  task,
  onUpdate,
  triggerClassName,
}: {
  task: Task;
  onUpdate: (update: TaskPropertyUpdate) => void;
  triggerClassName: string;
}) {
  const { statuses } = useTaskLanguage();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={triggerClassName}>
          <StatusIcon status={task.status} />
          {statuses[task.status]}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {TASK_STATUSES.map((status) => (
          <DropdownMenuItem key={status} onSelect={() => onUpdate({ status })}>
            <StatusIcon status={status} />
            {statuses[status]}
            {status === task.status ? (
              <Icon name="Check" className="ml-auto size-3.5" />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PriorityMenu({
  task,
  onUpdate,
  triggerClassName,
}: {
  task: Task;
  onUpdate: (update: TaskPropertyUpdate) => void;
  triggerClassName: string;
}) {
  const { priorities } = useTaskLanguage();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={triggerClassName}>
          <PriorityIcon priority={task.priority} />
          {priorities[task.priority]}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {TASK_PRIORITIES.map((priority) => (
          <DropdownMenuItem
            key={priority}
            onSelect={() => onUpdate({ priority })}
          >
            <PriorityIcon priority={priority} />
            {priorities[priority]}
            {priority === task.priority ? (
              <Icon name="Check" className="ml-auto size-3.5" />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DueDateMenu({
  task,
  onUpdate,
  triggerClassName,
}: {
  task: Task;
  onUpdate: (update: TaskPropertyUpdate) => void;
  triggerClassName: string;
}) {
  const [open, setOpen] = useState(false);
  const { russian, dates, dueDate, formatDate } = useTaskLanguage();
  const pick = (dueDate: string | null) => {
    onUpdate({ dueDate });
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={triggerClassName}>
          <Icon name="Clock" className="size-3.5 shrink-0" />
          {task.dueDate
            ? formatDate(task.dueDate)
            : russian
              ? "Указать срок"
              : "Set due date"}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-52 p-2">
        <div className="flex flex-col">
          {dates.map(([label, days]) => (
            <button
              key={label}
              type="button"
              className="flex items-center justify-between rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
              onClick={() => pick(localIsoDate(days))}
            >
              {label}
              <span className="text-xs text-muted-foreground">
                {formatDate(localIsoDate(days))}
              </span>
            </button>
          ))}
          <input
            type="date"
            aria-label={dueDate}
            className="mt-1 h-7 rounded-md border border-input bg-transparent px-2 text-sm text-foreground"
            value={task.dueDate ?? ""}
            onChange={(event) => {
              if (event.target.value) pick(event.target.value);
            }}
          />
          {task.dueDate ? (
            <button
              type="button"
              className="mt-1 flex items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              onClick={() => pick(null)}
            >
              <Icon name="X" className="size-3.5" />
              {russian ? "Убрать срок" : "Remove due date"}
            </button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function LabelsMenu({
  task,
  labels,
  onUpdate,
  children,
}: {
  task: Task;
  labels: Label[] | undefined;
  onUpdate: (update: TaskPropertyUpdate) => void;
  children: React.ReactElement;
}) {
  if (!labels) return null;
  return (
    <LabelPicker
      projectId={task.projectId}
      labels={labels}
      selected={task.labelIds}
      onToggle={(id) =>
        onUpdate({
          labelIds: task.labelIds.includes(id)
            ? task.labelIds.filter((current) => current !== id)
            : [...task.labelIds, id],
        })
      }
    >
      {children}
    </LabelPicker>
  );
}

function ProjectSwatch({ project }: { project: Project | undefined }) {
  return (
    <span
      aria-hidden
      className="size-3 shrink-0 rounded-sm"
      style={{ backgroundColor: project?.color }}
    />
  );
}

function ProjectMenu({
  task,
  project,
  projects,
  onMoveToProject,
  triggerClassName,
}: {
  task: Task;
  project: Project | undefined;
  projects: Project[] | undefined;
  onMoveToProject: (projectId: string) => void;
  triggerClassName: string;
}) {
  const [open, setOpen] = useState(false);
  const { russian } = useTaskLanguage();
  const move = russian ? "Перенести в проект" : "Move to project";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={move} className={triggerClassName}>
          <ProjectSwatch project={project} />
          <span className="truncate">{project?.name ?? "…"}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-0" align="start">
        <Command label={move}>
          <CommandInput
            className="focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
            placeholder={`${move}…`}
          />
          <CommandList>
            <CommandEmpty>
              {russian ? "Нет подходящих проектов." : "No matching projects."}
            </CommandEmpty>
            <CommandGroup>
              {(projects ?? []).map((candidate) => (
                <CommandItem
                  key={candidate.id}
                  value={`${candidate.name} ${candidate.prefix}`}
                  onSelect={() => {
                    setOpen(false);
                    if (candidate.id !== task.projectId) {
                      onMoveToProject(candidate.id);
                    }
                  }}
                >
                  <ProjectSwatch project={candidate} />
                  <span className="flex-1 truncate">{candidate.name}</span>
                  {candidate.id === task.projectId ? (
                    <Icon name="Check" className="size-3.5" />
                  ) : (
                    <span className="text-2xs text-muted-foreground">
                      {candidate.prefix}
                    </span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function DispatchTargetMenu({
  project,
  pultProjects,
  onError,
  triggerClassName,
}: {
  project: Project;
  pultProjects: readonly PultProjectOption[];
  onError: (message: string) => void;
  triggerClassName: string;
}) {
  const rpc = useTasksRpc();
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const linkedPultProjectId = project.linkedPultProjectId;
  const linkedName = pultProjects.find(
    (candidate) => candidate.id === linkedPultProjectId,
  )?.name;

  const save = async (linkedId: string | null) => {
    if (saving) return;
    setSaving(true);
    try {
      await rpc.call("updateProject", {
        projectId: project.id,
        linkedPultProjectId: linkedId,
      });
      setOpen(false);
    } catch (saveError) {
      onError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setSelection(linkedPultProjectId);
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Edit dispatch target"
          className={triggerClassName}
        >
          <Icon name="ArrowUpRight" className="size-3.5 shrink-0" />
          {linkedPultProjectId !== null ? (
            <span className="truncate" title={linkedPultProjectId}>
              {linkedName ?? linkedPultProjectId}
            </span>
          ) : (
            <span className="truncate text-muted-foreground">
              Link a Pult project…
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-3">
        <PultProjectLinkPicker
          value={selection}
          onChange={setSelection}
          pultProjects={pultProjects}
          noneLabel={linkedPultProjectId !== null ? "Unlink" : "Not linked"}
        />
        <div className="mt-2.5 flex items-center justify-between gap-2">
          {linkedPultProjectId !== null ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-muted-foreground"
              disabled={saving}
              onClick={() => void save(null)}
            >
              <Icon name="X" className="size-3.5" />
              Unlink
            </Button>
          ) : (
            <span />
          )}
          <Button
            size="sm"
            className="h-7"
            disabled={saving}
            onClick={() => void save(selection)}
          >
            Save
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

const RAIL_ROW_CLASS =
  "-mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm hover:bg-state-hover";

export function PropertiesRail({
  task,
  project,
  projects,
  labels,
  threads,
  presets,
  onUpdate,
  onMoveToProject,
  onError,
  className,
}: TaskPropertiesProps & {
  presets: Preset[] | undefined;
  onError: (message: string) => void;
  className?: string;
}) {
  const language = useTaskLanguage();
  const taskLabels = (labels ?? []).filter((label) =>
    task.labelIds.includes(label.id),
  );
  const active = threads.filter(isActiveThread);
  const pultProjects = useTasksQuery(
    "listPultProjects",
    null,
    selectPultProjects,
  );
  return (
    <aside className={cn("w-56 shrink-0 py-10 pl-2 pr-6", className)}>
      <h2 className="mb-1.5 text-xs font-semibold text-muted-foreground">
        {language.russian ? "Свойства" : "Properties"}
      </h2>
      <StatusMenu
        task={task}
        onUpdate={onUpdate}
        triggerClassName={RAIL_ROW_CLASS}
      />
      <PriorityMenu
        task={task}
        onUpdate={onUpdate}
        triggerClassName={RAIL_ROW_CLASS}
      />
      <DueDateMenu
        task={task}
        onUpdate={onUpdate}
        triggerClassName={RAIL_ROW_CLASS}
      />

      <div className="mb-1 mt-3 text-xs font-semibold text-muted-foreground">
        {language.labels}
      </div>
      <div className="flex flex-wrap items-center gap-1 py-0.5">
        {taskLabels.map((label) => (
          <LabelChip key={label.id} label={label} />
        ))}
        <LabelsMenu task={task} labels={labels} onUpdate={onUpdate}>
          <button
            type="button"
            aria-label={language.russian ? "Изменить метки" : "Edit labels"}
            className="inline-flex size-6 items-center justify-center rounded-md bg-secondary text-muted-foreground hover:bg-state-hover hover:text-foreground"
          >
            <Icon name="Plus" className="size-3" />
          </button>
        </LabelsMenu>
      </div>

      <div className="mb-1 mt-3 text-xs font-semibold text-muted-foreground">
        {language.project}
      </div>
      <ProjectMenu
        task={task}
        project={project}
        projects={projects}
        onMoveToProject={onMoveToProject}
        triggerClassName={RAIL_ROW_CLASS}
      />

      <div className="mb-1 mt-3 text-xs font-semibold text-muted-foreground">
        {language.russian ? "Проект для запуска" : "Dispatch target"}
      </div>
      {project !== undefined ? (
        <DispatchTargetMenu
          project={project}
          pultProjects={pultProjects.data ?? []}
          onError={onError}
          triggerClassName={RAIL_ROW_CLASS}
        />
      ) : (
        <div className="py-0.5 text-sm text-muted-foreground">…</div>
      )}

      <div className="mt-2.5 py-0.5">
        <DispatchControl
          taskId={task.id}
          presets={presets}
          onError={onError}
          align="start"
          className="w-full"
        />
      </div>

      <div className="mb-1 mt-3 text-xs font-semibold text-muted-foreground">
        {language.russian ? "Агенты" : "Agents"}
      </div>
      <div className="flex flex-col gap-1 py-0.5 text-xs">
        {active.length > 0 ? (
          active.map((thread) => (
            <span
              key={thread.id}
              className="flex items-center gap-1.5 font-medium text-success-foreground"
            >
              <span
                aria-hidden
                className="size-1.5 shrink-0 motion-safe:animate-pulse rounded-full bg-success"
              />
              <span className="truncate">
                {thread.presetName}{" "}
                {thread.liveStatus === "starting"
                  ? language.russian
                    ? "запускается"
                    : "starting"
                  : language.russian
                    ? "работает"
                    : "working"}
              </span>
            </span>
          ))
        ) : (
          <span className="text-muted-foreground">
            {language.russian ? "Нет активных агентов" : "none active"}
          </span>
        )}
      </div>
    </aside>
  );
}

const CHIP_CLASS =
  "inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-md bg-secondary px-2.5 py-0.5 text-xs text-foreground hover:bg-state-hover";

export function InlineProperties({
  task,
  project,
  projects,
  labels,
  presets,
  onUpdate,
  onMoveToProject,
  onError,
  className,
}: Omit<TaskPropertiesProps, "threads"> & {
  presets: Preset[] | undefined;
  onError: (message: string) => void;
  className?: string;
}) {
  const language = useTaskLanguage();
  const taskLabels = (labels ?? []).filter((label) =>
    task.labelIds.includes(label.id),
  );
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      <ProjectMenu
        task={task}
        project={project}
        projects={projects}
        onMoveToProject={onMoveToProject}
        triggerClassName={CHIP_CLASS}
      />
      <StatusMenu
        task={task}
        onUpdate={onUpdate}
        triggerClassName={CHIP_CLASS}
      />
      <PriorityMenu
        task={task}
        onUpdate={onUpdate}
        triggerClassName={CHIP_CLASS}
      />
      <DueDateMenu
        task={task}
        onUpdate={onUpdate}
        triggerClassName={CHIP_CLASS}
      />
      {taskLabels.map((label) => (
        <LabelChip key={label.id} label={label} />
      ))}
      <LabelsMenu task={task} labels={labels} onUpdate={onUpdate}>
        <button
          type="button"
          aria-label={language.russian ? "Изменить метки" : "Edit labels"}
          className="inline-flex size-6 items-center justify-center rounded-md bg-secondary text-muted-foreground hover:bg-state-hover hover:text-foreground"
        >
          <Icon name="Plus" className="size-3" />
        </button>
      </LabelsMenu>
      <DispatchControl
        taskId={task.id}
        presets={presets}
        onError={onError}
        className="ml-auto max-w-56"
      />
    </div>
  );
}
