import { useMemo, useState } from "react";
import type { PluginPendingInteractionProps } from "@pult/plugin-sdk/app";
import { Button } from "@pult/shared-ui/button";
import {
  commitGuardPayloadSchema,
  type CommitGuardPayload,
  type CommitGuardResponse,
} from "../../commit-guard-contract.js";

const BRANCH_LABEL: Record<CommitGuardPayload["operation"], string> = {
  commit: "and commit",
  merge: "and merge",
  push: "and push it",
};

const ALLOW_LABEL: Record<CommitGuardPayload["operation"], string> = {
  commit: "Commit to",
  merge: "Merge into",
  push: "Push to",
};

export function CommitGuardInteraction({
  interaction,
  submit,
  cancel,
}: PluginPendingInteractionProps) {
  const parsed = useMemo(
    () => commitGuardPayloadSchema.safeParse(interaction.payload),
    [interaction.payload],
  );
  const [busy, setBusy] = useState(false);
  const choose = (choice: CommitGuardResponse["choice"]) => {
    setBusy(true);
    void submit({ choice }).finally(() => setBusy(false));
  };
  if (!parsed.success) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          This request could not be displayed.
        </p>
        <Button type="button" variant="outline" onClick={() => void cancel()}>
          Cancel
        </Button>
      </div>
    );
  }
  const payload = parsed.data;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        <code className="font-mono text-xs text-foreground">
          {payload.command}
        </code>{" "}
        targets{" "}
        <code className="font-mono text-xs text-foreground">
          {payload.defaultBranch}
        </code>
        , the default branch of{" "}
        <span className="text-foreground">{payload.repositoryName}</span>.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={() => choose("branch")}
        >
          Create branch{" "}
          <span className="font-mono">{payload.branchName}</span>{" "}
          {BRANCH_LABEL[payload.operation]}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => choose("allow")}
        >
          {ALLOW_LABEL[payload.operation]} {payload.defaultBranch} anyway
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => choose("cancel")}
        >
          Cancel
        </Button>
      </div>
      <p className="text-xs text-subtle-foreground">
        {payload.projectName === null
          ? "No Pult project uses this repository, so Pult asks. Add it as a project to change this."
          : `Change this in Settings → Projects → ${payload.projectName} → Commits to the default branch.`}
      </p>
    </div>
  );
}
