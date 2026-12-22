import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import SmilePlusIcon from "@hugeicons/core-free-icons/SmilePlusIcon";
import type { Attachment, Task, TaskThread } from "../../shared/contract.js";
import { errorMessage } from "../../shared/errors.js";
import type { DelegationRpcContract } from "../../delegate/contract.js";
import { usePultNavigate, useRpc } from "@pult/plugin-sdk/app";
import {
  selectLabels,
  selectPresets,
  selectProjects,
  selectTasks,
  useMentionItems,
  useTasksQuery,
  useTasksRpc,
} from "../../shell/data.js";
import { useTasksNavigation } from "../../shell/routes.js";
import { TasksEditor } from "../../editor/tasks-editor.js";
import { TaskActivity } from "../activity/task-activity.js";
import { AttachmentsGrid, uploadAttachment } from "./attachments.js";
import {
  createDescriptionSaver,
  type DescriptionSaver,
} from "./description-save.js";
import { StatusIcon } from "./meta.js";
import { useTaskLanguage } from "../language.js";
import { usePrefersReducedMotion } from "@/components/ui/hooks/use-media-query";
import { Button } from "@/components/ui/button";
import {
  InlineProperties,
  PropertiesRail,
  type TaskPropertyUpdate,
} from "./rail.js";
import { ThreadsSection } from "./threads.js";
import { DetailToasts, useDetailToasts } from "./toast.js";
import { DelayedLoading } from "@/components/ui/delayed-loading";
import { Icon } from "@/components/ui/icon";
import { Skeleton } from "@/components/ui/skeleton";
import { isNonImeKey } from "@/lib/ime-keyboard";

interface DetailViewProps {
  taskKey: string;
  onCanonicalKey?: (taskKey: string) => void;
}

const DESCRIPTION_SAVE_DELAY_MS = 800;

const selectTask = (result: { task: Task | null }) => result.task;
const selectAttachments = (result: { attachments: Attachment[] }) =>
  result.attachments;
const selectThreads = (result: { taskThreads: TaskThread[] }) =>
  result.taskThreads;
const selectPullRequests = <T,>(result: T) => result;

function SubTaskDonut({
  subtasks,
  onClick,
}: {
  subtasks: Task[];
  onClick: () => void;
}) {
  const { russian } = useTaskLanguage();
  if (subtasks.length === 0) return null;
  const done = subtasks.filter((subtask) => subtask.status === "done").length;
  const degrees = (done / subtasks.length) * 360;
  return (
    <button
      type="button"
      title={russian ? "Выполненные подзадачи" : "Sub-tasks completed"}
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-xs tabular-nums text-muted-foreground hover:bg-state-hover hover:text-foreground"
    >
      <span
        aria-hidden
        className="inline-block size-3 rounded-full"
        style={{
          background: `conic-gradient(var(--primary) ${degrees}deg, var(--muted) 0)`,
        }}
      />
      {russian
        ? `Подзадачи · ${done}/${subtasks.length}`
        : `${done}/${subtasks.length} sub-tasks`}
    </button>
  );
}

function EditableTitle({
  task,
  onSave,
}: {
  task: Task;
  onSave: (title: string) => void;
}) {
  const language = useTaskLanguage();
  return (
    <h1
      key={`${task.id}:${task.title}`}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-label={language.title}
      className="mb-2.5 mt-1 wrap-anywhere rounded-sm text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      onKeyDown={(event) => {
        if (isNonImeKey(event, "Enter")) {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
      onBlur={(event) => {
        const next = event.currentTarget.textContent?.trim() ?? "";
        if (!next) {
          event.currentTarget.textContent = task.title;
          return;
        }
        if (next !== task.title) onSave(next);
      }}
    >
      {task.title}
    </h1>
  );
}

function SubTasksSection({
  ref,
  task,
  subtasks,
  onCreate,
}: {
  ref: React.Ref<HTMLElement>;
  task: Task;
  subtasks: Task[];
  onCreate: (title: string) => Promise<boolean>;
}) {
  const navigation = useTasksNavigation();
  const { russian, statuses, openTask } = useTaskLanguage();
  const addButton = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    inputRef.current?.focus();
    const trimmed = title.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    const created = await onCreate(trimmed);
    setBusy(false);
    if (created) setTitle("");
  };

  return (
    <section ref={ref} className="mt-5">
      {subtasks.map((subtask) => (
        <button
          key={subtask.id}
          type="button"
          className="flex h-8 w-full items-center gap-2 border-b border-border-hairline px-0.5 text-left text-sm hover:bg-state-hover"
          aria-label={openTask(subtask)}
          title={statuses[subtask.status]}
          onClick={() => navigation.go({ kind: "task", taskKey: subtask.key })}
        >
          <StatusIcon status={subtask.status} />
          <span className="shrink-0 text-xs text-muted-foreground">
            {subtask.key}
          </span>
          <span className="min-w-0 truncate">{subtask.title}</span>
        </button>
      ))}
      {adding ? (
        <div className="flex h-8 items-center gap-2 border-b border-border-hairline px-0.5">
          <StatusIcon status="todo" className="opacity-60" />
          <input
            ref={inputRef}
            autoFocus
            readOnly={busy}
            aria-label={russian ? "Название подзадачи" : "Sub-task title"}
            value={title}
            placeholder={
              russian
                ? `Подзадача для ${task.key}…`
                : `Sub-task of ${task.key}…`
            }
            className="h-full min-w-0 flex-1 rounded-sm bg-transparent text-sm placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring max-md:pointer-coarse:text-base"
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (isNonImeKey(event, "Enter")) {
                event.preventDefault();
                if (!event.repeat) void submit();
              }
              if (isNonImeKey(event, "Escape")) {
                event.preventDefault();
                setAdding(false);
                setTitle("");
                addButton.current?.focus();
              }
            }}
            onBlur={(event) => {
              if (!title.trim() && event.relatedTarget !== addButton.current)
                setAdding(false);
            }}
          />
        </div>
      ) : null}
      <button
        type="button"
        className="flex items-center gap-1.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        ref={addButton}
        disabled={busy}
        onClick={() => {
          if (adding) void submit();
          else setAdding(true);
        }}
      >
        <Icon name="Plus" className="size-3" />
        {russian ? "Добавить подзадачу" : "Add sub-task"}
      </button>
    </section>
  );
}

function DetailSkeleton() {
  return (
    <DelayedLoading>
      <div className="mx-auto w-full max-w-3xl px-8 py-12">
        <Skeleton className="mb-4 h-7 w-2/3" />
        <Skeleton className="mb-2 h-4 w-full" />
        <Skeleton className="mb-2 h-4 w-5/6" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    </DelayedLoading>
  );
}

function TaskDetail({ task }: { task: Task }) {
  const language = useTaskLanguage();
  const reducedMotion = usePrefersReducedMotion();
  const rpc = useTasksRpc();
  const delegationRpc = useRpc<DelegationRpcContract>();
  const navigation = useTasksNavigation();
  const { toasts, push, dismiss } = useDetailToasts();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const subtasksRef = useRef<HTMLElement>(null);

  const [draft, setDraft] = useState<{ taskId: string; markdown: string }>();
  const rpcRef = useRef(rpc);
  rpcRef.current = rpc;
  const pushRef = useRef(push);
  pushRef.current = push;
  const saverRef = useRef<DescriptionSaver | null>(null);
  saverRef.current ??= createDescriptionSaver({
    save: async (taskId, markdown) => {
      const result = await rpcRef.current.call("updateTask", {
        taskId,
        description: markdown,
      });
      return result.ok
        ? { ok: true }
        : { ok: false, errorMessage: result.error.message };
    },
    onError: (message) => pushRef.current(message),
    delayMs: DESCRIPTION_SAVE_DELAY_MS,
  });

  const projects = useTasksQuery("listProjects", {}, selectProjects);
  const project = projects.data?.find((entry) => entry.id === task.projectId);

  const parent = useTasksQuery(
    "getTask",
    { taskId: task.parentTaskId ?? task.id },
    selectTask,
    { enabled: task.parentTaskId !== null },
  );
  const subtasks = useTasksQuery(
    "listAllTasks",
    { projectId: task.projectId, parentTaskId: task.id },
    selectTasks,
    { enabled: task.parentTaskId === null },
  );
  const labels = useTasksQuery(
    "listLabels",
    { projectId: task.projectId },
    selectLabels,
  );
  const attachments = useTasksQuery(
    "listAttachments",
    { taskId: task.id },
    selectAttachments,
  );
  const threads = useTasksQuery(
    "listTaskThreads",
    { taskId: task.id },
    selectThreads,
  );
  const presets = useTasksQuery("listPresets", null, selectPresets);
  const pullRequests = useTasksQuery(
    "listTaskPullRequests",
    { taskId: task.id },
    selectPullRequests,
  );
  const refreshPullRequests = pullRequests.refresh;
  useEffect(() => {
    window.addEventListener("focus", refreshPullRequests);
    return () => window.removeEventListener("focus", refreshPullRequests);
  }, [refreshPullRequests]);

  const updateTask = async (
    input: TaskPropertyUpdate & { title?: string; description?: string },
  ) => {
    try {
      const result = await rpc.call("updateTask", {
        taskId: task.id,
        ...input,
      });
      if (!result.ok) push(result.error.message);
    } catch (error) {
      push(errorMessage(error));
    }
  };

  const moveToProject = async (projectId: string) => {
    saverRef.current?.flush(task.id);
    try {
      const result = await rpc.call("moveTaskToProject", {
        taskId: task.id,
        projectId,
      });
      if (!result.ok) {
        push(result.error.message);
        return;
      }
      navigation.go(
        { kind: "task", taskKey: result.task.key },
        { replace: true },
      );
    } catch (error) {
      push(errorMessage(error));
    }
  };

  const onDescriptionChange = (markdown: string) => {
    setDraft({ taskId: task.id, markdown });
    saverRef.current?.onChange(task.id, markdown);
  };

  useEffect(() => {
    return () => saverRef.current?.flush(task.id);
  }, [task.id]);

  const uploadForTask = async (file: File) => {
    return uploadAttachment(file, { taskId: task.id });
  };

  const onPickFiles = async (files: FileList | null) => {
    for (const file of files ?? []) {
      try {
        await uploadAttachment(file, { taskId: task.id });
      } catch (error) {
        push(errorMessage(error));
      }
    }
  };

  const createSubtask = async (title: string): Promise<boolean> => {
    try {
      const result = await rpc.call("createTask", {
        projectId: task.projectId,
        title,
        parentTaskId: task.id,
        status: "todo",
      });
      if (!result.ok) {
        push(result.error.message);
        return false;
      }
      return true;
    } catch (error) {
      push(errorMessage(error));
      return false;
    }
  };

  const mentionItems = useMentionItems();
  const navigate = usePultNavigate();

  const descriptionValue =
    draft && draft.taskId === task.id ? draft.markdown : task.description;
  const parentTask = task.parentTaskId === null ? null : (parent.data ?? null);

  return (
    <div className="@container flex min-h-full flex-col bg-surface-recessed-solid p-3">
      <div className="flex flex-1 items-stretch rounded-lg border border-border bg-card">
        <div className="mx-auto w-full min-w-0 max-w-[55rem] flex-1 px-3 pb-16 pt-8 @md:px-7 @3xl:px-13 @3xl:pt-11">
          {parentTask || subtasks.data?.length ? (
            <div className="mb-4 flex flex-wrap items-center gap-2">
              {parentTask ? (
                <button
                  type="button"
                  className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-xs tabular-nums text-muted-foreground hover:bg-state-hover"
                  onClick={() =>
                    navigation.go({ kind: "task", taskKey: parentTask.key })
                  }
                >
                  {language.russian ? "Подзадача" : "Sub-task of"}
                  <StatusIcon status={parentTask.status} className="size-3" />
                  <span className="font-medium text-foreground">
                    {parentTask.key}
                  </span>
                  <span className="min-w-0 truncate">{parentTask.title}</span>
                </button>
              ) : null}
              <SubTaskDonut
                subtasks={subtasks.data ?? []}
                onClick={() => {
                  const section = subtasksRef.current;
                  section
                    ?.querySelector("button")
                    ?.focus({ preventScroll: true });
                  section?.scrollIntoView({
                    behavior: reducedMotion ? "instant" : "smooth",
                    block: "start",
                  });
                }}
              />
            </div>
          ) : null}

          <EditableTitle
            task={task}
            onSave={(title) => void updateTask({ title })}
          />

          <InlineProperties
            task={task}
            project={project}
            projects={projects.data}
            labels={labels.data}
            presets={presets.data}
            onUpdate={(update) => void updateTask(update)}
            onMoveToProject={(projectId) => void moveToProject(projectId)}
            onError={(message) => push(message)}
            className="mb-4 @[45rem]:hidden"
          />

          <TasksEditor
            value={descriptionValue}
            onChange={onDescriptionChange}
            variant="doc"
            className="min-h-24"
            ariaLabel={language.description}
            placeholder={
              language.russian
                ? "Добавь описание… Заголовки, списки, код, флажки, @упоминания"
                : "Add a description… rich text: headings, lists, code, checkboxes, @mentions"
            }
            onUploadImage={uploadForTask}
            mentionItems={mentionItems}
            onOpenThread={(threadId) => navigate.toThread(threadId)}
          />

          <div className="mb-1 mt-3 flex items-center gap-1">
            <button
              type="button"
              title="Reactions coming soon"
              aria-label="Add reaction"
              disabled
              className="flex size-6.5 items-center justify-center rounded-md text-muted-foreground opacity-50"
            >
              <HugeiconsIcon icon={SmilePlusIcon} className="size-4" />
            </button>
            <button
              type="button"
              title={language.russian ? "Прикрепить файл" : "Attach file"}
              aria-label={language.russian ? "Прикрепить файл" : "Attach file"}
              className="flex size-6.5 items-center justify-center rounded-md text-muted-foreground hover:bg-state-hover hover:text-foreground"
              onClick={() => fileInputRef.current?.click()}
            >
              <Icon name="Paperclip" className="size-4" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(event) => {
                void onPickFiles(event.target.files);
                event.target.value = "";
              }}
            />
          </div>

          <AttachmentsGrid
            attachments={attachments.data ?? []}
            onRemove={async (attachment) => {
              const result = await rpc.call("deleteAttachment", {
                attachmentId: attachment.id,
                removeDescriptionReferences: true,
              });
              if (!result.ok) throw new Error(result.error.message);
            }}
            onError={(message) => push(message)}
          />

          {task.parentTaskId === null && (
            <SubTasksSection
              ref={subtasksRef}
              task={task}
              subtasks={subtasks.data ?? []}
              onCreate={createSubtask}
            />
          )}

          {(threads.data ?? []).length > 0 ? (
            <div className="mt-6">
              <ThreadsSection
                threads={threads.data ?? []}
                pullRequests={pullRequests.data?.pullRequests}
                unavailableThreadIds={
                  pullRequests.data?.unavailableThreadIds ?? []
                }
                onDetach={async (thread) => {
                  await delegationRpc.call("taskThreadsDetach", {
                    taskId: task.id,
                    threadId: thread.threadId,
                  });
                }}
                onError={(message) => push(message)}
              />
            </div>
          ) : null}

          <div className="mt-1">
            <TaskActivity taskId={task.id} />
          </div>
        </div>

        <PropertiesRail
          task={task}
          project={project}
          projects={projects.data}
          labels={labels.data}
          threads={threads.data ?? []}
          presets={presets.data}
          onUpdate={(update) => void updateTask(update)}
          onMoveToProject={(projectId) => void moveToProject(projectId)}
          onError={(message) => push(message)}
          className="hidden @[45rem]:block"
        />
      </div>
      <DetailToasts toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}

export function DetailView({ taskKey, onCanonicalKey }: DetailViewProps) {
  const { russian, retry } = useTaskLanguage();
  const query = useTasksQuery("getTaskByKey", { taskKey }, selectTask);
  const canonicalKey = query.data?.key;
  useEffect(() => {
    if (canonicalKey) onCanonicalKey?.(canonicalKey);
  }, [canonicalKey, onCanonicalKey]);

  if (query.data === undefined) {
    return query.error ? (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-sm">
        <p role="alert" className="text-destructive-text">
          {query.error}
        </p>
        <Button size="sm" variant="outline" onClick={query.refresh}>
          {retry}
        </Button>
      </div>
    ) : (
      <DetailSkeleton />
    );
  }
  if (query.data === null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
        <Icon name="FileQuestion" className="size-5" />
        {russian
          ? `Задача ${taskKey} не найдена.`
          : `Task ${taskKey} was not found.`}
      </div>
    );
  }
  return <TaskDetail task={query.data} />;
}
