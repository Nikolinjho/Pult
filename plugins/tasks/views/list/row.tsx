import { memo, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type {
  Label,
  Project,
  Task,
  TaskThread,
} from "../../shared/contract.js";
import { experimental_matchesShortcutKey as matchesShortcutKey } from "@pult/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { observeSharedResize } from "@/lib/shared-resize-observer";
import { cn } from "@/lib/utils";
import { useTaskLanguage } from "../language.js";
import type { TaskRowMeta } from "./data.js";
import { activeWorkLabel, partitionLabels } from "./lib.js";
import type { EditFn } from "./property-menus.js";
import {
  isBareKey,
  PriorityEditor,
  StatusEditor,
  TaskContextMenu,
} from "./property-menus.js";

const RAIL_CHIP_CLASS =
  "flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-secondary px-1.5 py-px text-xs text-muted-foreground";

function ActiveChip({ threads }: { threads: readonly TaskThread[] }) {
  const { russian } = useTaskLanguage();
  if (threads.length === 0) return null;
  return (
    <span
      title={
        russian
          ? `Активные агенты · ${threads.length}`
          : activeWorkLabel(threads)
      }
      className={RAIL_CHIP_CLASS}
    >
      <span
        aria-hidden
        className="size-1.5 shrink-0 motion-safe:animate-pulse rounded-full bg-success"
      />
      {russian ? "В работе" : "Active"}
    </span>
  );
}

function LabelChip({ label }: { label: Label }) {
  return (
    <span
      title={label.name}
      className={cn(RAIL_CHIP_CLASS, "min-w-0 max-w-32 shrink")}
    >
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: label.color }}
      />
      <span className="truncate">{label.name}</span>
    </span>
  );
}

function LabelChipRow({
  labels,
  maxVisible,
}: {
  labels: readonly Label[];
  maxVisible: number;
}) {
  const { visible, hidden, hiddenTitle } = partitionLabels(labels, maxVisible);
  return (
    <>
      {visible.map((label) => (
        <LabelChip key={label.id} label={label} />
      ))}
      {hidden.length > 0 ? (
        <span title={hiddenTitle} className={`${RAIL_CHIP_CLASS} tabular-nums`}>
          +{hidden.length}
        </span>
      ) : null}
    </>
  );
}

function LabelChips({
  task,
  labelsById,
}: {
  task: Task;
  labelsById: Map<string, Label>;
}) {
  const labels = task.labelIds.flatMap((id) => labelsById.get(id) ?? []);
  if (labels.length === 0) return null;
  return (
    <>
      <span className="hidden min-w-0 items-center gap-1.5 @xl:flex">
        <LabelChipRow labels={labels} maxVisible={2} />
      </span>
      <span className="flex min-w-0 items-center gap-1.5 @xl:hidden">
        <LabelChipRow labels={labels} maxVisible={1} />
      </span>
    </>
  );
}

interface TaskRowProps {
  task: Task;
  meta: TaskRowMeta | undefined;
  project: Project | undefined;
  showProject: boolean;
  labelsById: Map<string, Label>;
  projectLabels: readonly Label[];
  projects: readonly Project[];
  onEdit: EditFn;
  onMoveToProject: (task: Task, projectId: string) => void;
  onOpen: (taskKey: string) => void;
  pending: boolean;
}

const KEY_TYPOGRAPHY = "text-xs tabular-nums";

export function KeyColumnScope({
  keys,
  className,
  children,
}: {
  keys: readonly string[];
  className: string;
  children: ReactNode;
}) {
  const scopeRef = useRef<HTMLDivElement>(null);
  const sizerRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scope = scopeRef.current;
    const sizer = sizerRef.current;
    if (scope === null || sizer === null) return;
    const measure = () => Math.ceil(sizer.getBoundingClientRect().width);
    const apply = (width: number) => {
      scope.style.setProperty("--task-key-width", `${width}px`);
    };
    apply(measure());
    return observeSharedResize(sizer, { read: measure, write: apply });
  }, []);
  return (
    <div ref={scopeRef} className={cn("relative", className)}>
      <div
        ref={sizerRef}
        aria-hidden
        className={cn(
          "pointer-events-none invisible absolute left-0 top-0 flex h-0 w-max flex-col overflow-hidden",
          KEY_TYPOGRAPHY,
        )}
      >
        {keys.map((key) => (
          <span
            key={key}
            data-key-sizer={key}
            className="before:content-[attr(data-key-sizer)]"
          />
        ))}
      </div>
      {children}
    </div>
  );
}

export const TaskRow = memo(function TaskRow({
  task,
  meta,
  project,
  showProject,
  labelsById,
  projectLabels,
  projects,
  onEdit,
  onMoveToProject,
  onOpen,
  pending,
}: TaskRowProps) {
  const language = useTaskLanguage();
  const [openMenu, setOpenMenu] = useState<"status" | "priority" | null>(null);

  return (
    <TaskContextMenu
      task={task}
      onEdit={onEdit}
      projectLabels={projectLabels}
      projects={projects}
      onMoveToProject={onMoveToProject}
    >
      <div
        data-task-key={task.key}
        aria-busy={pending || undefined}
        className={cn(
          "relative grid w-full grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 border-b border-border-hairline px-3.5 py-1.5 text-left transition-opacity hover:bg-state-hover",
          "@md:flex @md:h-[34px] @md:py-0",
          pending && "opacity-70",
        )}
      >
        <button
          type="button"
          aria-label={language.openTask(task)}
          aria-description={showProject ? project?.name : undefined}
          onClick={() => onOpen(task.key)}
          onKeyDown={(event) => {
            if (!isBareKey(event)) return;
            if (matchesShortcutKey(event, "s")) {
              event.preventDefault();
              setOpenMenu("status");
            } else if (matchesShortcutKey(event, "p")) {
              event.preventDefault();
              setOpenMenu("priority");
            }
          }}
          className="absolute inset-0 rounded-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
        />
        <PriorityEditor
          task={task}
          onEdit={onEdit}
          open={openMenu === "priority"}
          onOpenChange={(next) => setOpenMenu(next ? "priority" : null)}
          className="col-start-1 row-start-2"
        />
        <span
          title={task.key}
          className={cn(
            "col-start-2 row-start-2 min-w-0 truncate text-subtle-foreground @max-md:max-w-32 @md:w-[var(--task-key-width,3.5rem)] @md:shrink-0",
            KEY_TYPOGRAPHY,
          )}
        >
          {task.key}
        </span>
        <StatusEditor
          task={task}
          onEdit={onEdit}
          open={openMenu === "status"}
          onOpenChange={(next) => setOpenMenu(next ? "status" : null)}
          className="col-start-1 row-start-1"
        />
        <span className="col-start-2 col-span-2 row-start-1 min-w-0 truncate text-sm @md:flex-1">
          {task.title}
        </span>
        <span className="col-start-3 row-start-2 flex min-w-0 items-center gap-1.5 justify-self-end text-xs text-subtle-foreground overflow-hidden @md:max-w-1/2 @md:shrink-0">
          {meta ? <ActiveChip threads={meta.activeThreads} /> : null}
          <LabelChips task={task} labelsById={labelsById} />
          {task.dueDate !== null ? (
            <span className={`${RAIL_CHIP_CLASS} shrink-0 tabular-nums`}>
              <Icon name="Clock" className="size-3 shrink-0" />
              {language.formatDate(task.dueDate)}
            </span>
          ) : null}
          {showProject && project !== undefined ? (
            <span
              aria-hidden
              title={project.name}
              className="size-2.5 shrink-0 rounded-sm"
              style={{ backgroundColor: project.color }}
            />
          ) : null}
        </span>
      </div>
    </TaskContextMenu>
  );
});
