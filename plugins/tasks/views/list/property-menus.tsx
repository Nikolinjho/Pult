import type { ReactNode } from "react";
import {
  experimental_matchesShortcutKey as matchesShortcutKey,
  type ExperimentalShortcutKeyEvent,
} from "@pult/plugin-sdk/app";
import {
  TASK_STATUSES,
  type Label,
  type Project,
  type Task,
  type TaskPriority,
  type TaskStatus,
} from "../../shared/contract.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import type { TaskEdit } from "./data.js";
import { PriorityIcon, StatusIcon } from "./icons.js";
import { localIsoDate } from "./lib.js";
import { useTaskLanguage } from "../language.js";

export type EditFn = (task: Task, patch: TaskEdit) => void;

export const PRIORITY_MENU_ORDER: readonly TaskPriority[] = [
  "none",
  "urgent",
  "high",
  "medium",
  "low",
];

const SHORTCUT_DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

function shortcutDigit(event: ExperimentalShortcutKeyEvent): string {
  return (
    SHORTCUT_DIGITS.find((digit) => matchesShortcutKey(event, digit)) ??
    event.key
  );
}

export function statusForShortcut(key: string): TaskStatus | null {
  if (!/^[0-9]$/.test(key)) return null;
  const index = Number(key) - 1;
  return index >= 0 && index < TASK_STATUSES.length
    ? (TASK_STATUSES[index] ?? null)
    : null;
}

export function priorityForShortcut(key: string): TaskPriority | null {
  if (!/^[0-9]$/.test(key)) return null;
  const index = Number(key);
  return index >= 0 && index < PRIORITY_MENU_ORDER.length
    ? (PRIORITY_MENU_ORDER[index] ?? null)
    : null;
}

export function isBareKey(event: {
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): boolean {
  return !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
}

function MenuHeading({ label, shortcut }: { label: string; shortcut: string }) {
  return (
    <DropdownMenuLabel className="flex items-center gap-2">
      <span className="flex-1">{label}</span>
      <span className="w-3 text-right text-2xs tabular-nums text-subtle-foreground">
        {shortcut}
      </span>
    </DropdownMenuLabel>
  );
}

function PickerOption({
  icon,
  label,
  active,
  shortcut,
}: {
  icon: ReactNode;
  label: string;
  active: boolean;
  shortcut: number;
}) {
  const { russian } = useTaskLanguage();
  return (
    <>
      <span className="flex flex-1 items-center gap-2">
        {icon}
        {label}
        {active ? (
          <span className="sr-only">
            {russian ? " (выбрано)" : " (current)"}
          </span>
        ) : null}
      </span>
      <span
        aria-hidden
        className="flex w-4 items-center justify-center text-subtle-foreground"
      >
        {active ? <Icon name="Check" className="size-3.5" /> : null}
      </span>
      <span
        aria-hidden
        className="w-3 text-right text-2xs tabular-nums text-subtle-foreground"
      >
        {shortcut}
      </span>
    </>
  );
}

const TRIGGER_CLASS =
  "relative z-10 inline-flex size-5 shrink-0 items-center justify-center rounded-sm hover:bg-state-active focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring data-[state=open]:bg-state-active max-md:pointer-coarse:size-8";

export function StatusEditor({
  task,
  onEdit,
  open,
  onOpenChange,
  className,
}: {
  task: Task;
  onEdit: EditFn;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  className?: string;
}) {
  const { russian, statuses } = useTaskLanguage();
  const select = (status: TaskStatus) => {
    if (status !== task.status) onEdit(task, { status });
  };
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={
            russian
              ? `Изменить статус, сейчас «${statuses[task.status]}»`
              : `Change status, currently ${statuses[task.status]}`
          }
          className={cn(TRIGGER_CLASS, className)}
        >
          <StatusIcon status={task.status} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-56"
        mobileTitle={russian ? "Изменить статус" : "Change status"}
        onKeyDown={(event) => {
          const status = statusForShortcut(shortcutDigit(event));
          if (status !== null && isBareKey(event)) {
            event.preventDefault();
            select(status);
            onOpenChange(false);
          }
        }}
      >
        <MenuHeading
          label={russian ? "Изменить статус…" : "Change status…"}
          shortcut="S"
        />
        {TASK_STATUSES.map((status, index) => (
          <DropdownMenuItem
            key={status}
            aria-current={status === task.status ? "true" : undefined}
            onSelect={() => select(status)}
          >
            <PickerOption
              icon={<StatusIcon status={status} />}
              label={statuses[status]}
              active={status === task.status}
              shortcut={index + 1}
            />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PriorityEditor({
  task,
  onEdit,
  open,
  onOpenChange,
  className,
}: {
  task: Task;
  onEdit: EditFn;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  className?: string;
}) {
  const { russian, priorities } = useTaskLanguage();
  const select = (priority: TaskPriority) => {
    if (priority !== task.priority) onEdit(task, { priority });
  };
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={
            russian
              ? `Задать приоритет, сейчас «${priorities[task.priority]}»`
              : `Set priority, currently ${priorities[task.priority]}`
          }
          className={cn(TRIGGER_CLASS, className)}
        >
          <PriorityIcon priority={task.priority} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-52"
        mobileTitle={russian ? "Задать приоритет" : "Set priority"}
        onKeyDown={(event) => {
          const priority = priorityForShortcut(shortcutDigit(event));
          if (priority !== null && isBareKey(event)) {
            event.preventDefault();
            select(priority);
            onOpenChange(false);
          }
        }}
      >
        <MenuHeading
          label={russian ? "Задать приоритет…" : "Set priority to…"}
          shortcut="P"
        />
        {PRIORITY_MENU_ORDER.map((priority, index) => (
          <DropdownMenuItem
            key={priority}
            aria-current={priority === task.priority ? "true" : undefined}
            onSelect={() => select(priority)}
          >
            <PickerOption
              icon={<PriorityIcon priority={priority} />}
              label={priorities[priority]}
              active={priority === task.priority}
              shortcut={index}
            />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TaskContextMenu({
  task,
  onEdit,
  projectLabels,
  projects,
  onMoveToProject,
  children,
}: {
  task: Task;
  onEdit: EditFn;
  projectLabels: readonly Label[];
  projects: readonly Project[];
  onMoveToProject: (task: Task, projectId: string) => void;
  children: ReactNode;
}) {
  const language = useTaskLanguage();
  const { russian, statuses, priorities, dates } = language;
  const toggleLabel = (labelId: string) => {
    const labelIds = task.labelIds.includes(labelId)
      ? task.labelIds.filter((id) => id !== labelId)
      : [...task.labelIds, labelId];
    onEdit(task, { labelIds });
  };
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-44">
        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <StatusIcon status={task.status} />
            <span>{language.status}</span>
            <ContextMenuShortcut>S</ContextMenuShortcut>
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="min-w-48">
            {TASK_STATUSES.map((status) => (
              <ContextMenuItem
                key={status}
                aria-current={status === task.status ? "true" : undefined}
                onSelect={() => {
                  if (status !== task.status) onEdit(task, { status });
                }}
              >
                <span className="flex flex-1 items-center gap-2">
                  <StatusIcon status={status} />
                  {statuses[status]}
                  {status === task.status ? (
                    <span className="sr-only">
                      {russian ? " (выбрано)" : " (current)"}
                    </span>
                  ) : null}
                </span>
                {status === task.status ? (
                  <Icon name="Check" aria-hidden className="size-3.5" />
                ) : null}
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>

        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <PriorityIcon priority={task.priority} />
            <span>{language.priority}</span>
            <ContextMenuShortcut>P</ContextMenuShortcut>
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="min-w-44">
            {PRIORITY_MENU_ORDER.map((priority) => (
              <ContextMenuItem
                key={priority}
                aria-current={priority === task.priority ? "true" : undefined}
                onSelect={() => {
                  if (priority !== task.priority) onEdit(task, { priority });
                }}
              >
                <span className="flex flex-1 items-center gap-2">
                  <PriorityIcon priority={priority} />
                  {priorities[priority]}
                  {priority === task.priority ? (
                    <span className="sr-only">
                      {russian ? " (выбрано)" : " (current)"}
                    </span>
                  ) : null}
                </span>
                {priority === task.priority ? (
                  <Icon name="Check" aria-hidden className="size-3.5" />
                ) : null}
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>

        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <Icon name="Clock" className="size-3.5" />
            <span>{language.dueDate}</span>
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="min-w-44">
            {dates.map(([label, days]) => {
              const value = localIsoDate(days);
              return (
                <ContextMenuItem
                  key={label}
                  onSelect={() => onEdit(task, { dueDate: value })}
                >
                  <span>{label}</span>
                  <span className="ml-auto text-2xs text-subtle-foreground">
                    {language.formatDate(value)}
                  </span>
                </ContextMenuItem>
              );
            })}
            {task.dueDate !== null ? (
              <>
                <ContextMenuSeparator />
                <ContextMenuItem
                  onSelect={() => onEdit(task, { dueDate: null })}
                >
                  <Icon name="X" className="size-3.5" />
                  <span>{russian ? "Без срока" : "No due date"}</span>
                </ContextMenuItem>
              </>
            ) : null}
          </ContextMenuSubContent>
        </ContextMenuSub>

        {projectLabels.length > 0 ? (
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <Icon name="ListTodo" className="size-3.5" />
              <span>{language.labels}</span>
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="min-w-48">
              {projectLabels.map((label) => (
                <ContextMenuCheckboxItem
                  key={label.id}
                  checked={task.labelIds.includes(label.id)}
                  onSelect={(event) => event.preventDefault()}
                  onCheckedChange={() => toggleLabel(label.id)}
                >
                  <span
                    aria-hidden
                    className="mr-2 size-2 rounded-full"
                    style={{ backgroundColor: label.color }}
                  />
                  {label.name}
                </ContextMenuCheckboxItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
        ) : null}

        {projects.length > 1 ? (
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <Icon name="ArrowUpRight" className="size-3.5" />
              <span>{russian ? "Перенести в проект" : "Move to project"}</span>
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="min-w-48">
              {projects.map((project) => (
                <ContextMenuItem
                  key={project.id}
                  aria-current={
                    project.id === task.projectId ? "true" : undefined
                  }
                  onSelect={() => {
                    if (project.id !== task.projectId) {
                      onMoveToProject(task, project.id);
                    }
                  }}
                >
                  <span className="flex flex-1 items-center gap-2">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: project.color }}
                    />
                    {project.name}
                    {project.id === task.projectId ? (
                      <span className="sr-only">
                        {russian ? " (выбрано)" : " (current)"}
                      </span>
                    ) : null}
                  </span>
                  {project.id === task.projectId ? (
                    <Icon name="Check" aria-hidden className="size-3.5" />
                  ) : (
                    <span className="text-2xs text-subtle-foreground">
                      {project.prefix}
                    </span>
                  )}
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  );
}
