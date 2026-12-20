import { useLayoutEffect, useMemo, useRef } from "react";
import type { BoardCardMeta } from "./board-data.js";
import type { Task, TaskStatus } from "../../shared/contract.js";
import { STATUS_LABELS } from "../list/lib.js";
import { StatusIcon } from "./icons.js";
import { Button, type ButtonProps } from "@/components/ui/button";
import { COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS } from "@/components/ui/coarse-pointer-sizing";
import { Icon } from "@/components/ui/icon";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const RUSSIAN_STATUS: Record<TaskStatus, string> = {
  backlog: "Бэклог",
  todo: "К выполнению",
  in_progress: "В работе",
  in_review: "На проверке",
  done: "Готово",
  canceled: "Отменено",
};

export function SubtaskAnchor({
  branch,
  ready,
  movable,
  task,
  russian,
  selecting,
  ...props
}: {
  branch: boolean;
  ready: boolean;
  movable: boolean;
  task: Task;
  russian: boolean;
  selecting: boolean;
} & ButtonProps) {
  const action = russian ? "Сделать подзадачей" : "Make a subtask";
  const hint = russian
    ? "Перетащи к значку ветки или выбери родителя стрелками. Enter – перенести, Esc – отменить."
    : "Drag to a branch or use the arrow keys to choose a parent. Enter to move, Esc to cancel.";
  return (
    <span
      data-subtask-anchor={task.id}
      className={cn(
        COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS,
        "inline-flex shrink-0 items-center justify-center",
        branch && "bg-timeline-accent/10 text-timeline-accent",
        ready && "outline-2 outline-timeline-accent",
      )}
    >
      {branch || !movable ? (
        <Icon name="GitBranch" />
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(
                COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS,
                "touch-none cursor-grab bg-timeline-accent/10 text-timeline-accent hover:bg-timeline-accent/20 active:cursor-grabbing",
              )}
              aria-label={`${action} · ${task.key} · ${task.title}`}
              aria-description={hint}
              onClick={(event) => event.stopPropagation()}
              {...props}
            >
              <Icon name="DragDropHorizontal" />
            </Button>
          </TooltipTrigger>
          {!selecting && (
            <TooltipContent>
              {action}. {hint}
            </TooltipContent>
          )}
        </Tooltip>
      )}
    </span>
  );
}

export function SubtaskPreview({
  tasks,
  progress,
  parent,
  source,
  amount,
  ready,
  russian,
}: {
  tasks: readonly Task[];
  progress: Pick<BoardCardMeta, "subDone" | "subTotal">;
  parent: Task;
  source: Task;
  amount: number;
  ready: boolean;
  russian: boolean;
}) {
  const rows = useMemo(
    () =>
      tasks.filter(
        (task) => task.parentTaskId === parent.id || task.id === source.id,
      ),
    [tasks, parent.id, source.id],
  );
  const { subDone: done, subTotal: total } = progress;
  const status = (russian ? RUSSIAN_STATUS : STATUS_LABELS)[source.status];
  const list = useRef<HTMLUListElement>(null);
  const future = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    const row = future.current;
    const container = list.current;
    if (row && container) {
      container.scrollTop =
        row.offsetTop - (container.clientHeight - row.offsetHeight) / 2;
    }
  }, [tasks, source.id, parent.id]);

  return (
    <div
      className="grid"
      style={{ gridTemplateRows: `${amount}fr` }}
      data-subtask-preview={ready ? "ready" : "near"}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full bg-success"
            style={{ width: `${total ? (100 * done) / total : 0}%` }}
          />
        </div>
        <span className="sr-only" role="status">
          {parent.title} · {source.title} · {status} · {done}/{total}
        </span>
        <ul
          ref={list}
          className="relative max-h-32 space-y-1 overflow-hidden pt-1.5 text-xs"
        >
          {rows.map((task) => {
            const incoming = task.id === source.id;
            return (
              <li
                key={task.id}
                ref={incoming ? future : undefined}
                className={cn(
                  "flex items-center gap-1.5",
                  task.status === "done"
                    ? "text-success-foreground"
                    : "text-muted-foreground",
                  incoming && "font-medium text-timeline-accent",
                  incoming && !ready && "opacity-50",
                )}
              >
                <StatusIcon status={task.status} />
                <span className="truncate">{task.title}</span>
                {incoming && <span className="shrink-0">{status}</span>}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
