import { usePanelLanguage } from "./language";
import { useId, useState } from "react";
import { toast } from "sonner";
import { experimental_Icon as Icon } from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  JOB_VARIABLES_MAX,
  type JobVariable,
  type MergeRequest,
  type MergeRequestJob,
  type PipelineAction,
} from "../../contract";
import {
  JOB_VARIABLE_KEY_PATTERN,
  pipelineHasFailures,
  pipelineIsActive,
  runConfirmation,
} from "../../merge-request-view";
import { errorText, useMrDashboardMutation } from "../queries";

const PIPELINE_ACTION_DONE: Record<PipelineAction, string> = {
  retry: "Retrying failed jobs",
  cancel: "Pipeline canceled",
  run: "New pipeline started",
};

export function PipelineActions({
  mergeRequest,
  jobs,
}: {
  mergeRequest: MergeRequest;
  jobs: readonly MergeRequestJob[];
}) {
  const { t } = usePanelLanguage();
  const action = useMrDashboardMutation("pipelineAction");
  const act = (kind: PipelineAction) => {
    action
      .mutate({ key: mergeRequest.key, action: kind })
      .then(({ pipeline }) =>
        toast.success(`${t(PIPELINE_ACTION_DONE[kind])}: #${pipeline.id}`),
      )
      .catch((error: unknown) => toast.error(errorText(error)));
  };
  const hasPipeline = mergeRequest.pipeline !== null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {hasPipeline && pipelineHasFailures(jobs) ? (
        <Button
          size="sm"
          variant="ghost"
          className="h-6 px-2"
          disabled={action.isPending}
          onClick={() => act("retry")}
        >
          {t("Retry failed")}
        </Button>
      ) : null}
      {hasPipeline && pipelineIsActive(jobs) ? (
        <Button
          size="sm"
          variant="ghost"
          className="h-6 px-2"
          disabled={action.isPending}
          onClick={() => act("cancel")}
        >
          {t("Cancel")}
        </Button>
      ) : null}
      <Button
        size="sm"
        variant="ghost"
        className="h-6 px-2"
        disabled={action.isPending}
        onClick={() => act("run")}
      >
        {t("Run pipeline")}
      </Button>
    </div>
  );
}

export function JobRowAction({
  job,
  busy,
  onRun,
  onCancel,
}: {
  job: MergeRequestJob;
  busy: boolean;
  onRun: (job: MergeRequestJob) => void;
  onCancel: (job: MergeRequestJob) => void;
}) {
  const { t, ru } = usePanelLanguage();
  if (job.status === "manual")
    return (
      <Button
        size="sm"
        variant="outline"
        className="h-5 gap-1 px-1.5 text-xs"
        aria-label={ru ? `Запустить ${job.name}` : `Run ${job.name}`}
        disabled={busy}
        onClick={(event) => {
          event.stopPropagation();
          onRun(job);
        }}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <Icon name="Play" className="size-3" />
        {t("Run")}
      </Button>
    );
  if (
    job.status === "running" ||
    job.status === "pending" ||
    job.status === "created"
  )
    return (
      <Button
        size="sm"
        variant="ghost"
        className="h-5 px-1.5 text-xs"
        aria-label={ru ? `Отменить ${job.name}` : `Cancel ${job.name}`}
        disabled={busy}
        onClick={(event) => {
          event.stopPropagation();
          onCancel(job);
        }}
        onKeyDown={(event) => event.stopPropagation()}
      >
        {t("Cancel")}
      </Button>
    );
  return null;
}

interface VariableRow {
  id: number;
  key: string;
  value: string;
}

export function variablesFromRows(
  rows: readonly VariableRow[],
  ru = false,
): {
  variables: JobVariable[];
  error: { rowId: number; message: string } | null;
} {
  const filled = rows.filter(
    (row) => row.key.trim().length > 0 || row.value.length > 0,
  );
  const invalid = filled.find(
    (row) => !JOB_VARIABLE_KEY_PATTERN.test(row.key.trim()),
  );
  if (invalid !== undefined)
    return {
      variables: [],
      error: {
        rowId: invalid.id,
        message:
          invalid.key.trim().length === 0
            ? ru
              ? "Укажи имя каждой переменной."
              : "Give every variable a name."
            : ru
              ? `Недопустимое имя переменной «${invalid.key.trim()}». Начни с латинской буквы или подчёркивания. Дальше можно добавить и цифры.`
              : `${invalid.key.trim()} is not a variable name. Start with a letter or underscore, then use letters, digits and underscores.`,
      },
    };
  return {
    variables: filled.map((row) => ({ key: row.key.trim(), value: row.value })),
    error: null,
  };
}

export function RunJobCard({
  mergeRequest,
  job,
  confirmStages,
  onClose,
}: {
  mergeRequest: MergeRequest;
  job: MergeRequestJob;
  confirmStages: readonly string[];
  onClose: () => void;
}) {
  const { t, ru } = usePanelLanguage();
  const [rows, setRows] = useState<VariableRow[]>([]);
  const [nextId, setNextId] = useState(1);
  const play = useMrDashboardMutation("playJob");
  const confirmation = runConfirmation(
    job,
    mergeRequest.sourceBranch,
    confirmStages,
  );
  const errorId = useId();
  const { variables, error } = variablesFromRows(rows, ru);
  const update = (id: number, patch: Partial<VariableRow>) =>
    setRows((current) =>
      current.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  return (
    <form
      aria-label={ru ? `Запустить ${job.name}` : `Run ${job.name}`}
      className="mt-2 rounded-lg bg-muted/40 p-3 wrap-anywhere"
      onSubmit={(event) => {
        event.preventDefault();
        if (error !== null) return;
        play
          .mutate({
            key: mergeRequest.key,
            jobId: job.id,
            variables,
            confirm: confirmation !== null,
          })
          .then(({ job: started }) => {
            toast.success(
              ru
                ? `Задание ${started.name} запущено`
                : `${started.name} started`,
            );
            onClose();
          })
          .catch((failure: unknown) => toast.error(errorText(failure)));
      }}
    >
      <p className="text-sm font-medium text-foreground">
        {t("Run")} {job.name}?
      </p>
      {confirmation !== null ? (
        <p className="mt-1 text-xs text-muted-foreground">
          {t("This deploys")}{" "}
          <span className="font-medium text-foreground">
            {confirmation.branch}
          </span>{" "}
          {t("to the")}{" "}
          <span className="font-medium text-foreground">
            {confirmation.environment}
          </span>
          {ru
            ? ". Отменить развёртывание из Pult нельзя."
            : " environment. Deploys can't be undone from Pult."}
        </p>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">
          {t("Runs the manual job in the latest pipeline.")}
        </p>
      )}
      <div className="mt-2 space-y-1.5">
        <p className="text-xs text-muted-foreground">
          {t("Variables (optional)")}
        </p>
        {rows.map((row) => (
          <div key={row.id} className="flex items-center gap-1.5">
            <Input
              aria-label={t("Variable name")}
              aria-invalid={error?.rowId === row.id || undefined}
              aria-describedby={error?.rowId === row.id ? errorId : undefined}
              placeholder="KEY"
              value={row.key}
              className="h-7 w-2/5 font-mono text-xs"
              onChange={(event) => update(row.id, { key: event.target.value })}
            />
            <Input
              aria-label={t("Variable value")}
              placeholder="value"
              value={row.value}
              className="h-7 min-w-0 flex-1 font-mono text-xs"
              onChange={(event) =>
                update(row.id, { value: event.target.value })
              }
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-1.5"
              aria-label={t("Remove variable")}
              onClick={() =>
                setRows((current) =>
                  current.filter((entry) => entry.id !== row.id),
                )
              }
            >
              <Icon name="X" className="size-3.5" />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-6 gap-1 px-1.5 text-xs"
          disabled={rows.length >= JOB_VARIABLES_MAX}
          onClick={() => {
            setRows((current) => [
              ...current,
              { id: nextId, key: "", value: "" },
            ]);
            setNextId((value) => value + 1);
          }}
        >
          <Icon name="Plus" className="size-3" />
          {t("Add variable")}
        </Button>
        {error !== null ? (
          <p
            id={errorId}
            className="text-xs wrap-anywhere text-destructive-text"
            role="alert"
          >
            {error.message}
          </p>
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-1.5">
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          {t("Cancel")}
        </Button>
        <Button
          type="submit"
          size="sm"
          className="h-auto min-h-7 max-w-full whitespace-normal"
          disabled={play.isPending || error !== null}
        >
          {confirmation !== null
            ? ru
              ? `Развернуть в ${confirmation.environment}`
              : `Deploy to ${confirmation.environment}`
            : t("Run job")}
        </Button>
      </div>
    </form>
  );
}
