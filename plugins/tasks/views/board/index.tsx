import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  type Label,
  type Task,
  type TaskStatus,
  type TaskThread,
} from "../../shared/contract.js";
import { useTaskLanguage } from "../language.js";
import { useTasksRpc } from "../../shell/data.js";
import { useTasksNavigation } from "../../shell/routes.js";
import { NewTaskDialog } from "../manage/new-task-dialog.js";
import {
  applyBoardMove,
  BOARD_STATUSES,
  dropIndexForPointer,
  dropNeighborsForIndex,
  visibleBoardStatuses,
} from "./drop-position.js";
import { PriorityIcon, StatusIcon } from "./icons.js";
import { EMPTY_META, useBoard, type BoardCardMeta } from "./board-data.js";
import {
  canBeParent,
  canMoveToSubtasks,
  subtaskDropForPointer,
  validSubtaskSelection,
  type SubtaskDrop,
} from "./subtask-drop.js";
import { SubtaskAnchor, SubtaskPreview } from "./subtask-preview.js";
import { Button } from "@/components/ui/button";
import { DelayedLoading } from "@/components/ui/delayed-loading";
import { usePrefersReducedMotion } from "@/components/ui/hooks/use-media-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Icon } from "@/components/ui/icon";
import { Skeleton } from "@/components/ui/skeleton";
import { isImeComposing, isNonImeKey } from "@/lib/ime-keyboard";
import { cn } from "@/lib/utils";

const DRAG_THRESHOLD_PX = 5;

type ColumnMap = Record<TaskStatus, Task[]>;

function groupColumns(tasks: readonly Task[]): ColumnMap {
  const columns: ColumnMap = {
    backlog: [],
    todo: [],
    in_progress: [],
    in_review: [],
    done: [],
    canceled: [],
  };
  for (const task of tasks) columns[task.status].push(task);
  return columns;
}

interface PointerPlacement {
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

interface DragState {
  taskId: string;
  pointer: PointerPlacement | null;
  drop:
    | SubtaskDrop
    | { kind: "column"; status: TaskStatus; index: number }
    | null;
}

function WorkingAgentsChip({ threads }: { threads: TaskThread[] }) {
  const { russian } = useTaskLanguage();
  if (threads.length === 0) return null;
  return (
    <span className="flex min-w-0 items-center gap-1 text-xs font-medium text-success-foreground">
      <span
        aria-hidden
        className="size-1.5 shrink-0 motion-safe:animate-pulse rounded-full bg-success"
      />
      <span className="truncate">
        {threads.length === 1
          ? threads[0]!.presetName
          : russian
            ? `Агенты · ${threads.length}`
            : `${threads.length} agents`}
      </span>
    </span>
  );
}

interface TaskCardProps {
  task: Task;
  labelsById: Map<string, Label>;
  meta: BoardCardMeta;
  handle?: ReactNode;
  preview?: ReactNode;
  ready?: boolean;
  error?: string;
  ghost?: boolean;
  dragging?: boolean;
  cardRef?: (element: HTMLDivElement | null) => void;
  onPointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
}

function TaskCard({
  task,
  labelsById,
  meta,
  handle,
  preview,
  ready,
  error,
  ghost = false,
  dragging = false,
  cardRef,
  onPointerDown,
  onClick,
}: TaskCardProps) {
  const language = useTaskLanguage();
  const labels = task.labelIds
    .map((labelId) => labelsById.get(labelId))
    .filter((label): label is Label => label !== undefined);
  return (
    <div
      ref={cardRef}
      data-task-key={task.key}
      onPointerDown={onPointerDown}
      className={cn(
        "relative shrink-0 rounded-lg border border-border bg-card px-2.5 py-2 select-none",
        ghost
          ? "rotate-2 shadow-md motion-reduce:rotate-0"
          : "cursor-pointer touch-none hover:border-input",
        dragging && "opacity-40",
        ready && "border-timeline-accent",
      )}
    >
      {onClick && (
        <button
          type="button"
          aria-label={language.openTask(task)}
          className="absolute inset-0 cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
          onClick={onClick}
          onKeyDown={(event) => {
            if (!isNonImeKey(event, "Enter")) return;
            event.preventDefault();
            if (!event.repeat) event.currentTarget.click();
          }}
        />
      )}
      <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
        {handle}
        <span className="shrink-0 tabular-nums">{task.key}</span>
        <WorkingAgentsChip threads={meta.workingThreads} />
        {meta.subTotal > 0 && (
          <span className="ml-auto shrink-0 tabular-nums">
            {meta.subDone}/{meta.subTotal}
          </span>
        )}
      </div>
      <div className="mt-1 line-clamp-2 wrap-anywhere text-sm font-medium">
        {task.title}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <PriorityIcon priority={task.priority} />
        <span className="sr-only">{language.priorities[task.priority]}</span>
        {labels.map((label) => (
          <span
            key={label.id}
            className="flex min-w-0 max-w-full items-center gap-1 rounded-md bg-secondary px-1.5 text-xs text-muted-foreground"
          >
            <span
              aria-hidden
              className="size-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: label.color }}
            />
            <span className="wrap-anywhere">{label.name}</span>
          </span>
        ))}
        {meta.attachmentCount > 0 ? (
          <Icon
            name="Paperclip"
            className="size-3 text-muted-foreground"
            aria-label={
              language.russian
                ? `Вложения · ${meta.attachmentCount}`
                : `${meta.attachmentCount} ${meta.attachmentCount === 1 ? "attachment" : "attachments"}`
            }
          />
        ) : null}
      </div>
      {preview}
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-destructive-text">
          {error}
        </p>
      )}
    </div>
  );
}

function BoardSkeleton() {
  return (
    <DelayedLoading>
      <div className="flex h-full items-start gap-3 overflow-x-auto p-4">
        {BOARD_STATUSES.map((status) => (
          <div
            key={status}
            className="flex w-[230px] shrink-0 flex-col gap-2 p-1"
          >
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-20 w-full rounded-lg" />
            <Skeleton className="h-20 w-full rounded-lg" />
            <Skeleton className="h-14 w-full rounded-lg" />
          </div>
        ))}
      </div>
    </DelayedLoading>
  );
}

interface BoardViewProps {
  projectId: string;
}

export function BoardView({ projectId }: BoardViewProps) {
  return <ProjectBoard key={projectId} projectId={projectId} />;
}

function ProjectBoard({ projectId }: BoardViewProps) {
  const rpc = useTasksRpc();
  const navigation = useTasksNavigation();
  const board = useBoard(projectId);
  const dataRef = useRef(board.data);
  const { russian, statuses, retry } = useTaskLanguage();
  const reducedMotion = usePrefersReducedMotion();
  const [saving, setSaving] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const [snapshot, setSnapshot] = useState<typeof board.data>();
  const [columns, setColumns] = useState<ColumnMap>();
  const columnsRef = useRef(columns);
  useLayoutEffect(() => {
    columnsRef.current = columns;
    dataRef.current = board.data;
  }, [board.data, columns]);

  const [drag, setDrag] = useState<DragState | null>(null);
  const [quickAddStatus, setQuickAddStatus] = useState<TaskStatus | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const columnRefs = useRef(new Map<TaskStatus, HTMLDivElement>());
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const suppressClickRef = useRef(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => dragCleanupRef.current?.(), []);

  if (board.data !== snapshot) {
    setSnapshot(board.data);
    if (board.data) setColumns(groupColumns(board.data.tasks));
    if (
      drag?.drop?.kind === "subtask" &&
      !validSubtaskSelection(
        board.data,
        projectId,
        drag.taskId,
        drag.drop.parentId,
      )
    )
      setDrag(null);
  }

  const findDropTarget = (
    x: number,
    y: number,
    draggedTaskId: string,
  ): { status: TaskStatus; index: number } | null => {
    const current = columnsRef.current;
    if (!current) return null;
    const boardRect = boardRef.current?.getBoundingClientRect();
    if (
      boardRect &&
      (y < boardRect.top - 24 ||
        y > boardRect.bottom + 24 ||
        x < boardRect.left ||
        x > boardRect.right)
    ) {
      return null;
    }
    for (const status of visibleBoardStatuses(current)) {
      const columnElement = columnRefs.current.get(status);
      if (!columnElement) continue;
      const rect = columnElement.getBoundingClientRect();
      if (x < rect.left - 6 || x > rect.right + 6) continue;
      const centers = current[status]
        .filter((task) => task.id !== draggedTaskId)
        .map((task) => {
          const cardElement = cardRefs.current.get(task.id);
          if (!cardElement) return Number.NEGATIVE_INFINITY;
          const cardRect = cardElement.getBoundingClientRect();
          return cardRect.top + cardRect.height / 2;
        });
      return { status, index: dropIndexForPointer(centers, y) };
    }
    return null;
  };

  const restoreColumns = () => {
    if (board.data) setColumns(groupColumns(board.data.tasks));
    board.refresh();
  };

  const commitDrop = (
    taskId: string,
    toStatus: TaskStatus,
    dropIndex: number,
  ) => {
    const current = columnsRef.current;
    if (!current) return;
    const neighbors = dropNeighborsForIndex(
      current[toStatus].map((task) => task.id),
      taskId,
      dropIndex,
    );
    setColumns(applyBoardMove(current, taskId, toStatus, dropIndex));
    void rpc
      .call("boardMove", {
        taskId,
        status: toStatus,
        beforeTaskId: neighbors.beforeTaskId,
        afterTaskId: neighbors.afterTaskId,
        authorName: "You",
      })
      .then((result) => {
        if (!result.ok) restoreColumns();
      }, restoreColumns);
  };

  const commitSubtask = async (
    taskId: string,
    parentId: string,
    keyboard: boolean,
  ) => {
    if (!validSubtaskSelection(dataRef.current, projectId, taskId, parentId))
      return;
    setFailure(null);
    setSaving(taskId);
    try {
      const result = await rpc.call("updateTask", {
        taskId,
        parentTaskId: parentId,
      });
      if (!result.ok) {
        setFailure(taskId);
      } else if (keyboard) {
        cardRefs.current
          .get(parentId)
          ?.querySelector<HTMLButtonElement>(":scope > button")
          ?.focus();
      }
    } catch {
      setFailure(taskId);
    } finally {
      setSaving(null);
      board.refresh();
    }
  };

  const handleSubtaskKey = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    task: Task,
  ) => {
    if (!columns || dragCleanupRef.current || saving || isImeComposing(event))
      return;
    const selected =
      drag?.taskId === task.id && drag.drop?.kind === "subtask"
        ? drag.drop.parentId
        : null;
    const { key } = event;
    const confirm = key === "Enter" || key === " ";
    const previous = key === "ArrowUp" || key === "ArrowLeft";
    if (
      !previous &&
      key !== "ArrowDown" &&
      key !== "ArrowRight" &&
      !confirm &&
      key !== "Escape"
    )
      return;
    if (key === "Escape" && !selected) return;

    event.preventDefault();
    event.stopPropagation();
    if (confirm && event.repeat) return;
    if (key === "Escape" || (confirm && selected)) {
      setDrag(null);
      if (confirm && selected) void commitSubtask(task.id, selected, true);
      else
        event.currentTarget.scrollIntoView({
          block: "nearest",
          inline: "nearest",
        });
      return;
    }

    const choices = visibleBoardStatuses(columns)
      .flatMap((status) => columns[status])
      .filter((entry) => entry.id === task.id || canBeParent(entry, task));
    const index = choices.findIndex(
      (entry) => entry.id === (selected ?? task.id),
    );
    const next =
      choices[
        (index + (previous || confirm ? -1 : 1) + choices.length) %
          choices.length
      ];
    if (!next || next.id === task.id) {
      setDrag(null);
      return;
    }
    setFailure(null);
    setDrag({
      taskId: task.id,
      pointer: null,
      drop: { kind: "subtask", parentId: next.id, amount: 1, ready: true },
    });
  };

  const handleCardPointerDown = (
    event: ReactPointerEvent<HTMLElement>,
    task: Task,
    subtask = false,
  ) => {
    if (event.button !== 0 || dragCleanupRef.current || saving === task.id)
      return;
    const rect = cardRefs.current.get(task.id)?.getBoundingClientRect();
    if (!rect) return;
    setDrag(null);
    suppressClickRef.current = false;
    const { pointerId, clientX, clientY } = event;
    const handle = event.currentTarget;
    if (subtask) handle.setPointerCapture?.(pointerId);
    let active = false;
    let previewId: string | null = null;

    const dropAt = (x: number, y: number): DragState["drop"] => {
      if (!subtask) {
        const target = findDropTarget(x, y, task.id);
        return target && { kind: "column", ...target };
      }
      const data = dataRef.current;
      const source = data?.tasks.find((entry) => entry.id === task.id);
      if (
        !boardRef.current ||
        !data ||
        !source ||
        !canMoveToSubtasks(data, source, projectId)
      )
        return null;
      return subtaskDropForPointer(
        source,
        data.tasks,
        cardRefs.current,
        boardRef.current,
        x,
        y,
      );
    };

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      const { clientX: x, clientY: y } = moveEvent;
      if (!active) {
        if (Math.hypot(x - clientX, y - clientY) < DRAG_THRESHOLD_PX) return;
        active = true;
        setFailure(null);
      }
      moveEvent.preventDefault();
      const drop = dropAt(x, y);
      previewId = drop?.kind === "subtask" ? drop.parentId : null;
      setDrag({
        taskId: task.id,
        pointer: {
          x,
          y,
          offsetX: clientX - rect.left,
          offsetY: clientY - rect.top,
          width: rect.width,
          height: rect.height,
        },
        drop,
      });
    };
    const finish = (upEvent: PointerEvent | null) => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
      if (!active) return;
      if (upEvent) {
        const drop = dropAt(upEvent.clientX, upEvent.clientY);
        if (drop?.kind === "column")
          commitDrop(task.id, drop.status, drop.index);
        if (
          drop?.kind === "subtask" &&
          drop.ready &&
          previewId &&
          drop.parentId === previewId
        ) {
          void commitSubtask(task.id, previewId, false);
        }
      }
      setDrag(null);
      suppressClickRef.current = true;
      if (upEvent) {
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
    };
    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId === pointerId) finish(upEvent);
    };
    const onCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId === pointerId) finish(null);
    };
    const onBlur = () => finish(null);
    const onKey = (keyEvent: KeyboardEvent) => {
      if (isNonImeKey(keyEvent, "Escape")) {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        finish(null);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKey, true);
    if (subtask) handle.addEventListener("lostpointercapture", onCancel);
    dragCleanupRef.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKey, true);
      handle.removeEventListener("lostpointercapture", onCancel);
      if (handle.hasPointerCapture?.(pointerId))
        handle.releasePointerCapture(pointerId);
    };
  };

  const subtaskDrop = drag?.drop?.kind === "subtask" ? drag.drop : null;
  const pointer = drag?.pointer;
  const keyboardParent = !pointer ? subtaskDrop?.parentId : null;
  useEffect(() => {
    if (keyboardParent) {
      cardRefs.current.get(keyboardParent)?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
    }
  }, [keyboardParent]);

  const openTask = (task: Task, event: React.MouseEvent<HTMLButtonElement>) => {
    if (
      dragCleanupRef.current ||
      (suppressClickRef.current && event.detail > 0)
    )
      return;
    navigation.go({ kind: "task", taskKey: task.key });
  };

  if (columns === undefined) {
    if (board.error) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-sm text-muted-foreground">
          <p role="alert">
            {russian
              ? "Не удалось загрузить доску"
              : "Failed to load the board"}
            : {board.error}
          </p>
          <Button variant="outline" size="sm" onClick={board.refresh}>
            {retry}
          </Button>
        </div>
      );
    }
    return <BoardSkeleton />;
  }

  const labelsById = board.data?.labelsById ?? new Map<string, Label>();
  const metaByTaskId =
    board.data?.metaByTaskId ?? new Map<string, BoardCardMeta>();
  const ghostTask = drag
    ? Object.values(columns)
        .flat()
        .find((task) => task.id === drag.taskId)
    : undefined;

  const shrink = reducedMotion ? 0 : (subtaskDrop?.amount ?? 0);

  const renderColumn = (status: TaskStatus) => {
    const cards = columns[status];
    const columnDrop =
      drag?.drop?.kind === "column" && drag.drop.status === status
        ? drag.drop
        : null;
    const remaining = drag
      ? cards.filter((task) => task.id !== drag.taskId)
      : cards;
    const indicatorBeforeTaskId = columnDrop
      ? (remaining[columnDrop.index]?.id ?? null)
      : undefined;
    const indicator = (
      <div
        key="drop-indicator"
        className="h-0.5 shrink-0 rounded-full bg-primary"
      />
    );
    const children: ReactNode[] = [];
    for (const task of cards) {
      if (task.id === indicatorBeforeTaskId) children.push(indicator);
      const current = metaByTaskId.get(task.id) ?? EMPTY_META;
      const target = subtaskDrop?.parentId === task.id ? subtaskDrop : null;
      const meta =
        target?.ready && ghostTask
          ? {
              ...current,
              subTotal: current.subTotal + 1,
              subDone: current.subDone + Number(ghostTask.status === "done"),
            }
          : current;
      const branch =
        !!subtaskDrop && !!ghostTask && canBeParent(task, ghostTask);
      const movable =
        !!board.data &&
        board.data.tasks.length > 1 &&
        canMoveToSubtasks(board.data, task, projectId);
      children.push(
        <TaskCard
          key={task.id}
          task={task}
          labelsById={labelsById}
          meta={meta}
          dragging={drag?.taskId === task.id || saving === task.id}
          ready={target?.ready}
          error={
            failure === task.id
              ? russian
                ? "Не удалось перенести задачу. Попробуй ещё раз."
                : "Couldn't move this task. Try again."
              : undefined
          }
          handle={
            branch || movable || current.subTotal > 0 ? (
              <SubtaskAnchor
                task={task}
                russian={russian}
                branch={branch}
                movable={movable}
                ready={!!target?.ready}
                selecting={drag !== null}
                aria-disabled={saving !== null}
                onPointerDown={(event) => {
                  event.stopPropagation();
                  if (!saving) handleCardPointerDown(event, task, true);
                }}
                onKeyDown={(event) => handleSubtaskKey(event, task)}
                onBlur={() => {
                  if (keyboardParent) setDrag(null);
                }}
              />
            ) : null
          }
          preview={
            target &&
            ghostTask &&
            board.data &&
            (!reducedMotion || target.ready) ? (
              <SubtaskPreview
                tasks={board.data.allTasks}
                progress={meta}
                parent={task}
                source={ghostTask}
                amount={target.amount}
                ready={target.ready}
              />
            ) : null
          }
          cardRef={(element) => {
            if (element) cardRefs.current.set(task.id, element);
            else cardRefs.current.delete(task.id);
          }}
          onPointerDown={(event) => handleCardPointerDown(event, task)}
          onClick={(event) => openTask(task, event)}
        />,
      );
    }
    if (indicatorBeforeTaskId === null) children.push(indicator);

    return (
      <div key={status} className="flex max-h-full w-[230px] shrink-0 flex-col">
        <div className="flex items-center gap-1.5 px-1 pb-2 text-sm font-semibold">
          <StatusIcon status={status} />
          <span>{statuses[status]}</span>
          <span className="font-normal tabular-nums text-muted-foreground">
            {cards.length}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto size-6 text-muted-foreground"
            aria-label={
              russian
                ? `Новая задача в колонке «${statuses[status]}»`
                : `New ${statuses[status]} task`
            }
            onClick={() => setQuickAddStatus(status)}
          >
            <Icon name="Plus" className="size-3.5" />
          </Button>
        </div>
        <div
          ref={(element) => {
            if (element) columnRefs.current.set(status, element);
            else columnRefs.current.delete(status);
          }}
          data-board-column={status}
          className={cn(
            "flex min-h-16 flex-col gap-2 overflow-y-auto rounded-lg p-1",
            columnDrop &&
              "bg-surface-selected outline-2 outline-dashed outline-input",
          )}
        >
          {children}
        </div>
      </div>
    );
  };

  return (
    <div
      ref={boardRef}
      className={cn(
        "flex h-full items-start gap-3 overflow-x-auto p-4",
        !!pointer && "cursor-grabbing",
      )}
    >
      <TooltipProvider delayDuration={350}>
        {visibleBoardStatuses(columns).map(renderColumn)}
      </TooltipProvider>
      {pointer && ghostTask ? (
        <div
          aria-hidden
          className="pointer-events-none fixed z-50"
          style={{
            left: pointer.x - pointer.offsetX,
            top: pointer.y - pointer.offsetY,
            width: pointer.width,
            transformOrigin: `${pointer.offsetX}px ${pointer.offsetY}px`,
            transform: subtaskDrop
              ? `translateY(${-shrink * pointer.height * 0.75}px) scale(${1 - shrink * 0.46})`
              : undefined,
            opacity:
              reducedMotion && subtaskDrop
                ? subtaskDrop.ready
                  ? 0
                  : 0.4
                : 1 - shrink * 0.26,
          }}
        >
          <TaskCard
            task={ghostTask}
            labelsById={labelsById}
            meta={metaByTaskId.get(ghostTask.id) ?? EMPTY_META}
            ghost
          />
        </div>
      ) : null}
      <NewTaskDialog
        open={quickAddStatus !== null}
        onOpenChange={(open) => {
          if (!open) setQuickAddStatus(null);
        }}
        projectId={projectId}
        defaultStatus={quickAddStatus ?? undefined}
      />
    </div>
  );
}
