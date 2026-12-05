import { useState } from "react";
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
  const action = useMrDashboardMutation("pipelineAction");
  const act = (kind: PipelineAction) => {
    action
      .mutate({ key: mergeRequest.key, action: kind })
      .then(({ pipeline }) =>
        toast.success(`${PIPELINE_ACTION_DONE[kind]}: #${pipeline.id}`),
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
          Retry failed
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
          Cancel
        </Button>
      ) : null}
      <Button
        size="sm"
        variant="ghost"
        className="h-6 px-2"
        disabled={action.isPending}
        onClick={() => act("run")}
      >
        Run pipeline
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
  if (job.status === "manual")
    return (
      <Button
        size="sm"
        variant="outline"
        className="h-5 gap-1 px-1.5 text-xs"
        aria-label={`Run ${job.name}`}
        disabled={busy}
        onClick={(event) => {
          event.stopPropagation();
          onRun(job);
        }}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <Icon name="Play" className="size-3" />
        Run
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
        aria-label={`Cancel ${job.name}`}
        disabled={busy}
        onClick={(event) => {
          event.stopPropagation();
          onCancel(job);
        }}
        onKeyDown={(event) => event.stopPropagation()}
      >
        Cancel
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
): { variables: JobVariable[]; error: string | null } {
  const filled = rows.filter(
    (row) => row.key.trim().length > 0 || row.value.length > 0,
  );
  const invalid = filled.find(
    (row) => !JOB_VARIABLE_KEY_PATTERN.test(row.key.trim()),
  );
  if (invalid !== undefined)
    return {
      variables: [],
      error:
        invalid.key.trim().length === 0
          ? "Give every variable a name."
          : `${invalid.key.trim()} is not a variable name. Use letters, digits and underscores.`,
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
  const [rows, setRows] = useState<VariableRow[]>([]);
  const [nextId, setNextId] = useState(1);
  const play = useMrDashboardMutation("playJob");
  const confirmation = runConfirmation(
    job,
    mergeRequest.sourceBranch,
    confirmStages,
  );
  const { variables, error } = variablesFromRows(rows);
  const update = (id: number, patch: Partial<VariableRow>) =>
    setRows((current) =>
      current.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  return (
    <form
      aria-label={`Run ${job.name}`}
      className="mt-2 rounded-lg border border-border bg-card p-3"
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
            toast.success(`${started.name} started`);
            onClose();
          })
          .catch((failure: unknown) => toast.error(errorText(failure)));
      }}
    >
      <p className="text-sm font-medium text-foreground">Run {job.name}?</p>
      {confirmation !== null ? (
        <p className="mt-1 text-xs text-muted-foreground">
          This deploys{" "}
          <span className="font-medium text-foreground">
            {confirmation.branch}
          </span>{" "}
          to the{" "}
          <span className="font-medium text-foreground">
            {confirmation.environment}
          </span>{" "}
          environment. Deploys can&apos;t be undone from Pult.
        </p>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">
          Runs the manual job in the latest pipeline.
        </p>
      )}
      <div className="mt-2 space-y-1.5">
        <p className="text-xs text-muted-foreground">Variables (optional)</p>
        {rows.map((row) => (
          <div key={row.id} className="flex items-center gap-1.5">
            <Input
              aria-label="Variable name"
              placeholder="KEY"
              value={row.key}
              className="h-7 w-2/5 font-mono text-xs"
              onChange={(event) => update(row.id, { key: event.target.value })}
            />
            <Input
              aria-label="Variable value"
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
              aria-label="Remove variable"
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
          Add variable
        </Button>
        {error !== null ? (
          <p className="text-xs text-destructive-text" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="mt-3 flex justify-end gap-1.5">
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={play.isPending || error !== null}
        >
          {confirmation !== null
            ? `Deploy to ${confirmation.environment}`
            : "Run job"}
        </Button>
      </div>
    </form>
  );
}
