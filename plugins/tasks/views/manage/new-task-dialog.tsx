import { useEffect, useMemo, useRef, useState } from "react";
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  type Label,
  type Task,
  type TaskPriority,
  type TaskStatus,
} from "../../shared/contract.js";
import { errorMessage } from "../../shared/errors.js";
import {
  AttachmentChip,
  settleStagedUploads,
  stageFiles,
  uploadStagedAttachments,
  useStagedAttachmentRetry,
  type StagedAttachment,
} from "../../components/staged-attachments.js";
import {
  selectLabels,
  useProjects,
  useTasksQuery,
  useTasksRpc,
} from "../../shell/data.js";
import { useTasksNavigation } from "../../shell/routes.js";
import { TasksEditor } from "../../editor/tasks-editor.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { CheckboxField } from "./shared.js";
import {
  clearNewTaskDraft,
  hasDraftContent,
  loadNewTaskDraft,
  storeNewTaskDraft,
  type NewTaskDraft,
} from "./new-task-draft.js";
import { LabelPicker } from "../label-picker.js";
import { useTaskLanguage } from "../language.js";
import { isNonImeKey } from "@/lib/ime-keyboard";

const NO_LABELS: Label[] = [];

const CHIP_TRIGGER =
  "h-7 w-auto gap-1.5 rounded-md px-2 text-xs text-muted-foreground";

function TaskFieldPicker<Value extends string>({
  dialogOpen,
  label,
  value,
  options,
  onValueChange,
}: {
  dialogOpen: boolean;
  label: string;
  value: Value | null;
  options: ReadonlyArray<{
    value: Value;
    label: string;
    color?: string;
    keywords?: string[];
  }>;
  onValueChange: (value: Value) => void;
}) {
  const { russian } = useTaskLanguage();
  const [pickerOpen, setPickerOpen] = useState(false);
  useEffect(() => {
    if (!dialogOpen) setPickerOpen(false);
  }, [dialogOpen]);
  const selected = options.find((option) => option.value === value);
  return (
    <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
      <PopoverTrigger asChild>
        <Button
          aria-label={label}
          variant="secondary"
          size="sm"
          className={cn(CHIP_TRIGGER, "max-w-44 font-normal")}
        >
          <span className="truncate">{selected?.label ?? label}</span>
          <Icon name="ChevronDown" className="size-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-0" align="start">
        <Command label={label}>
          <CommandInput
            className="focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
            placeholder={russian ? "Поиск…" : `Choose ${label.toLowerCase()}…`}
          />
          <CommandList>
            <CommandEmpty>
              {russian ? "Ничего не найдено." : "No matching options."}
            </CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={option.value}
                  keywords={[option.label, ...(option.keywords ?? [])]}
                  onSelect={() => {
                    if (option.value !== value) onValueChange(option.value);
                    setPickerOpen(false);
                  }}
                >
                  {option.color ? (
                    <span
                      aria-hidden
                      className="size-2.5 rounded-sm"
                      style={{ backgroundColor: option.color }}
                    />
                  ) : null}
                  <span className="flex-1 truncate">{option.label}</span>
                  {option.value === value ? (
                    <Icon name="Check" className="size-3.5" />
                  ) : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function blankDraft(
  projectId: string | null,
  defaultStatus: TaskStatus | undefined,
): NewTaskDraft {
  return {
    projectId,
    title: "",
    description: "",
    status: defaultStatus ?? "todo",
    priority: "none",
    labelIds: [],
    dueDate: "",
  };
}

interface NewTaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string | null;
  defaultStatus?: TaskStatus;
}

export function NewTaskDialog({
  open,
  onOpenChange,
  projectId,
  defaultStatus,
}: NewTaskDialogProps) {
  const language = useTaskLanguage();
  const { russian } = language;
  const rpc = useTasksRpc();
  const navigation = useTasksNavigation();
  const projects = useProjects();

  const [draft, setDraft] = useState(() =>
    blankDraft(projectId, defaultStatus),
  );
  const [createMore, setCreateMore] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingFiles, setPendingFiles] = useState<StagedAttachment[]>([]);
  const [createdTask, setCreatedTask] = useState<Task | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const updateDraft = (
    change: (current: NewTaskDraft) => Partial<NewTaskDraft>,
  ) =>
    setDraft((current) => {
      const resolved = {
        ...current,
        projectId: effectiveProjectId,
        labelIds: labels.data
          ? current.labelIds.filter((id) =>
              labels.data?.some((label) => label.id === id),
            )
          : current.labelIds,
      };
      const next = { ...resolved, ...change(resolved) };
      storeNewTaskDraft(next);
      return next;
    });

  useEffect(() => {
    if (!open) return;
    const restored = loadNewTaskDraft();
    setDraft(restored ?? blankDraft(projectId, defaultStatus));
    setPendingFiles([]);
    setCreatedTask(null);
    setError(null);
    // oxlint-disable-next-line react/exhaustive-deps
  }, [open]);

  const { title, description, status, priority, dueDate } = draft;
  const projectList = projects.data ?? [];
  const project =
    projectList.find((entry) => entry.id === draft.projectId) ??
    projectList.find((entry) => entry.id === projectId) ??
    projectList[0] ??
    null;
  const effectiveProjectId = project?.id ?? null;

  useEffect(() => {
    if (!open || draft.projectId !== null || effectiveProjectId === null)
      return;
    setDraft((current) => {
      if (current.projectId !== null) return current;
      const next = { ...current, projectId: effectiveProjectId };
      storeNewTaskDraft(next);
      return next;
    });
  }, [open, draft.projectId, effectiveProjectId]);

  const labelsQuery = useTasksQuery(
    "listLabels",
    { projectId: effectiveProjectId ?? "" },
    selectLabels,
    { enabled: effectiveProjectId !== null },
  );
  const labels =
    effectiveProjectId === null
      ? { ...labelsQuery, data: NO_LABELS, isLoading: false }
      : labelsQuery;
  const labelIds = draft.labelIds.filter((id) =>
    labels.data?.some((label) => label.id === id),
  );

  const changeProject = (id: string) =>
    updateDraft(() => ({ projectId: id, labelIds: [] }));

  const toggleLabel = (labelId: string) =>
    updateDraft((current) => ({
      labelIds: current.labelIds.includes(labelId)
        ? current.labelIds.filter((id) => id !== labelId)
        : [...current.labelIds, labelId],
    }));

  const discardDraft = () => {
    clearNewTaskDraft();
    setDraft(blankDraft(projectId, defaultStatus));
    setPendingFiles([]);
    setError(null);
    titleRef.current?.focus();
  };

  const stageMore = (files: File[]) => {
    if (files.length === 0 || submitting || createdTask !== null) return;
    setPendingFiles((current) => [...current, ...stageFiles(files)]);
  };

  const removeFile = (id: number) => {
    if (submitting) return;
    setPendingFiles((files) => files.filter((entry) => entry.id !== id));
  };

  const retryUpload = useStagedAttachmentRetry(setPendingFiles);

  const finish = (task: Task) => {
    onOpenChange(false);
    navigation.go({ kind: "task", taskKey: task.key });
  };

  const requestClose = (next: boolean) => {
    if (!next && createdTask !== null && pendingFiles.length > 0) return;
    onOpenChange(next);
  };

  useEffect(() => {
    if (createdTask && pendingFiles.length === 0) finish(createdTask);
    // oxlint-disable-next-line react/exhaustive-deps
  }, [createdTask, pendingFiles.length]);

  const hasOversized = pendingFiles.some(
    (entry) => entry.status === "oversized",
  );
  const canSubmit =
    effectiveProjectId !== null &&
    title.trim().length > 0 &&
    !submitting &&
    !labels.isLoading &&
    labels.data !== undefined &&
    labels.error === null &&
    !hasOversized &&
    createdTask === null;

  const submit = async () => {
    if (!canSubmit || effectiveProjectId === null) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await rpc.call("createTask", {
        projectId: effectiveProjectId,
        title: title.trim(),
        description,
        status,
        priority,
        dueDate: dueDate === "" ? null : dueDate,
        parentTaskId: null,
        labelIds,
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      clearNewTaskDraft();
      const staged = pendingFiles.filter((entry) => entry.status === "staged");
      const failed = await uploadStagedAttachments(staged, {
        taskId: result.task.id,
      });
      if (failed.length > 0) {
        setPendingFiles((files) => settleStagedUploads(files, staged, failed));
        setCreatedTask(result.task);
        return;
      }
      if (createMore) {
        setDraft((current) => ({
          ...current,
          title: "",
          description: "",
          labelIds: [],
          dueDate: "",
        }));
        setPendingFiles([]);
        titleRef.current?.focus();
      } else {
        finish(result.task);
      }
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  const selectedLabels = useMemo(
    () => (labels.data ?? []).filter((label) => labelIds.includes(label.id)),
    [labels.data, labelIds],
  );
  const failedCount = pendingFiles.filter(
    (entry) => entry.status === "failed",
  ).length;

  return (
    <Dialog open={open} onOpenChange={requestClose}>
      <DialogContent
        className="flex max-h-[85dvh] min-h-0 max-w-xl flex-col gap-0 overflow-y-auto overscroll-contain p-0"
        onKeyDown={(event) => {
          if (
            !event.defaultPrevented &&
            isNonImeKey(event, "Enter") &&
            (event.metaKey || event.ctrlKey)
          ) {
            event.preventDefault();
            void submit();
          }
        }}
        onPaste={(event) => {
          if (event.defaultPrevented || submitting || createdTask !== null)
            return;
          const files = [...(event.clipboardData?.files ?? [])];
          if (files.length === 0) return;
          event.preventDefault();
          stageMore(files);
        }}
      >
        <DialogTitle className="flex shrink-0 items-center gap-2 px-4 pt-4 text-xs font-normal text-muted-foreground">
          {project ? (
            <span
              aria-hidden
              className="size-3 shrink-0 rounded-sm"
              style={{ backgroundColor: project.color }}
            />
          ) : null}
          <span className="min-w-0 truncate pr-6">
            {language.newTask}
            {project ? ` · ${project.name}` : ""}
          </span>
        </DialogTitle>
        <DialogDescription className="sr-only">
          {russian
            ? "Добавь название, описание, свойства и вложения задачи."
            : "Create a task with a title, description, attributes, and attachments."}
        </DialogDescription>
        {createdTask ? (
          <div className="min-h-0 flex-auto overflow-y-auto overscroll-contain px-4 pt-2">
            <p role="alert" className="text-sm">
              {russian ? (
                `Задача ${createdTask.key} создана. Не удалось загрузить вложения · ${failedCount}.`
              ) : (
                <>
                  Task <span className="font-medium">{createdTask.key}</span>{" "}
                  was created, but {failedCount} attachment
                  {failedCount === 1 ? "" : "s"} failed to upload.
                </>
              )}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {russian
                ? "Повтори загрузку, убери отдельные файлы или открой задачу без них."
                : "Retry the uploads below, remove a file to skip it, or skip them all and open the task."}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {pendingFiles.map((entry) => (
                <AttachmentChip
                  key={entry.id}
                  entry={entry}
                  onRemove={() => removeFile(entry.id)}
                  onRetry={
                    entry.status === "failed"
                      ? () => void retryUpload(entry)
                      : undefined
                  }
                />
              ))}
            </div>
          </div>
        ) : null}
        <div
          className={cn(
            "flex min-h-0 flex-auto flex-col px-4 pt-2",
            createdTask && "hidden",
          )}
        >
          <input
            ref={titleRef}
            autoFocus
            value={title}
            onChange={(event) => {
              const next = event.target.value;
              updateDraft(() => ({ title: next }));
            }}
            onKeyDown={(event) => {
              if (isNonImeKey(event, "Enter")) {
                event.preventDefault();
                event.stopPropagation();
                void submit();
              }
            }}
            placeholder={language.title}
            aria-label={language.title}
            className="w-full shrink-0 rounded-sm bg-transparent text-base font-semibold text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          />
          <TasksEditor
            variant="comment"
            value={description}
            onChange={(markdown) =>
              updateDraft(() => ({ description: markdown }))
            }
            ariaLabel={language.description}
            placeholder={
              russian
                ? "Описание задачи. Агенты получат его в формате Markdown."
                : "Description — rich text, round-trips as markdown for agents"
            }
            className="mt-2 min-h-16 flex-auto overflow-y-auto overscroll-contain"
            onAttachFiles={stageMore}
          />
          {pendingFiles.length > 0 ? (
            <div className="mt-2 flex max-h-24 shrink-0 flex-wrap gap-1.5 overflow-y-auto overscroll-contain">
              {pendingFiles.map((entry) => (
                <AttachmentChip
                  key={entry.id}
                  entry={entry}
                  disabled={submitting}
                  onRemove={() => removeFile(entry.id)}
                />
              ))}
            </div>
          ) : null}
          {hasOversized ? (
            <p className="mt-2 shrink-0 text-xs text-destructive-text">
              {russian
                ? "Перед созданием задачи убери вложения больше 25 МБ."
                : "Remove attachments over the 25 MB limit before creating the task."}
            </p>
          ) : null}
        </div>
        <div
          className={cn(
            "flex shrink-0 flex-wrap items-center gap-1.5 px-4 pt-3",
            createdTask && "hidden",
          )}
        >
          <TaskFieldPicker
            dialogOpen={open}
            label={language.project}
            value={effectiveProjectId}
            options={projectList.map((entry) => ({
              value: entry.id,
              label: entry.name,
              color: entry.color,
              keywords: [entry.prefix],
            }))}
            onValueChange={changeProject}
          />
          <TaskFieldPicker<TaskStatus>
            dialogOpen={open}
            label={language.status}
            value={status}
            options={TASK_STATUSES.map((value) => ({
              value,
              label: language.statuses[value],
            }))}
            onValueChange={(status) => updateDraft(() => ({ status }))}
          />
          <TaskFieldPicker<TaskPriority>
            dialogOpen={open}
            label={language.priority}
            value={priority}
            options={TASK_PRIORITIES.map((value) => ({
              value,
              label: language.priorities[value],
            }))}
            onValueChange={(priority) => updateDraft(() => ({ priority }))}
          />
          {effectiveProjectId !== null && labels.data && (
            <LabelPicker
              key={effectiveProjectId}
              projectId={effectiveProjectId}
              labels={labels.data}
              selected={labelIds}
              onToggle={toggleLabel}
            >
              <Button
                variant="secondary"
                size="sm"
                className={cn(CHIP_TRIGGER, "max-w-full font-normal")}
              >
                {selectedLabels.length === 0 ? (
                  <>
                    <Icon name="Plus" className="size-3" />
                    {language.labels}
                  </>
                ) : (
                  <>
                    <span className="flex shrink-0 items-center gap-0.5">
                      {selectedLabels.slice(0, 3).map((label) => (
                        <span
                          key={label.id}
                          aria-hidden
                          className="size-2 rounded-full"
                          style={{ backgroundColor: label.color }}
                        />
                      ))}
                    </span>
                    <span className="truncate">
                      {selectedLabels.length === 1
                        ? selectedLabels[0]!.name
                        : russian
                          ? `Метки · ${selectedLabels.length}`
                          : `${selectedLabels.length} labels`}
                    </span>
                  </>
                )}
              </Button>
            </LabelPicker>
          )}
          <input
            type="date"
            value={dueDate}
            onChange={(event) => {
              const next = event.target.value;
              updateDraft(() => ({ dueDate: next }));
            }}
            aria-label={language.dueDate}
            className="h-7 rounded-md border border-input bg-transparent px-2 text-xs text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
        {error || labels.error ? (
          <p
            role="alert"
            className="shrink-0 px-4 pt-2 text-xs text-destructive-text"
          >
            {error ?? labels.error}
            {labels.error && (
              <Button variant="ghost" size="sm" onClick={labels.refresh}>
                {language.retry}
              </Button>
            )}
          </p>
        ) : null}
        <DialogFooter className="mt-4 shrink-0 flex-row flex-wrap items-center border-t border-border-hairline px-4 py-3 sm:justify-between">
          {createdTask ? (
            <>
              <span />
              <Button size="sm" onClick={() => finish(createdTask)}>
                {russian
                  ? "Открыть задачу без вложений"
                  : "Skip attachments and open task"}
              </Button>
            </>
          ) : (
            <>
              <CheckboxField
                checked={createMore}
                onCheckedChange={setCreateMore}
                label={russian ? "Создать ещё" : "Create more"}
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {hasDraftContent(draft) ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={submitting}
                    className="text-muted-foreground"
                    onClick={discardDraft}
                  >
                    {russian ? "Удалить черновик" : "Discard draft"}
                  </Button>
                ) : null}
                <button
                  type="button"
                  title={russian ? "Прикрепить файлы" : "Attach files"}
                  aria-label={russian ? "Прикрепить файлы" : "Attach files"}
                  disabled={submitting}
                  className="flex size-6.5 items-center justify-center rounded-md text-muted-foreground hover:bg-state-hover hover:text-foreground disabled:opacity-50"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Icon name="Paperclip" className="size-4" />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  aria-hidden
                  tabIndex={-1}
                  className="hidden"
                  onChange={(event) => {
                    stageMore([...(event.target.files ?? [])]);
                    event.target.value = "";
                  }}
                />
                <Button
                  size="sm"
                  disabled={!canSubmit}
                  onClick={() => void submit()}
                >
                  {russian ? "Создать задачу" : "Create task"}
                </Button>
              </div>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
