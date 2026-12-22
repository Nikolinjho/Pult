import type { Host } from "@pult/domain";
import { Button } from "@pult/shared-ui/button";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@pult/shared-ui/dialog";
import { ConfirmDeleteDialog } from "@pult/shared-ui/confirm-delete-dialog";
import { useRemoveHost } from "@/hooks/mutations/host-mutations";
import { canForceRemoveMachine } from "@/components/machines/machine-status";
import { useMachineThreadPreview } from "@/hooks/queries/thread-queries";
import { getMutationErrorMessage } from "@/lib/mutation-errors";
import { getThreadDisplayTitle } from "@/lib/thread-title";
import {
  fillTemplate,
  pluralLabel,
  useLanguage,
  useTranslate,
} from "@/lib/i18n";

const MACHINE_THREAD_PREVIEW_LIMIT = 5;

export const SERVER_MACHINE_REMOVE_DISABLED_REASON =
  "The server machine can't be removed.";

export function machineRemovalConsequences(host: Host): string {
  if (host.type === "ephemeral") {
    return "The compute and its saved snapshots are deleted. Its environments remain as read-only history.";
  }
  if (host.machineProviderId !== null) {
    return "The provider cleans up resources it owns. Its environments remain as read-only history.";
  }
  return "Project checkouts stay on its disk, but its environments become read-only history and it cannot run new work until paired again.";
}

function MachineThreadPreviewList({ hostId }: { hostId: string }) {
  const t = useTranslate();
  const language = useLanguage();
  const preview = useMachineThreadPreview({
    hostId,
    limit: MACHINE_THREAD_PREVIEW_LIMIT,
  });
  if (preview.data === undefined || preview.data.total === 0) return null;
  const { threads, total } = preview.data;
  const hiddenCount = total - threads.length;
  const summary = pluralLabel(language, total, {
    en: [
      "{count} unarchived thread on this machine:",
      "{count} unarchived threads on this machine:",
    ],
    ru: [
      "{count} неархивированный тред на этом компьютере:",
      "{count} неархивированных треда на этом компьютере:",
      "{count} неархивированных тредов на этом компьютере:",
    ],
  });
  return (
    <div className="space-y-1 text-sm text-muted-foreground">
      <p>{summary}</p>
      <ul className="list-disc space-y-0.5 pl-5 text-foreground marker:text-subtle-foreground">
        {threads.map((thread) => (
          <li key={thread.id}>
            <span className="block truncate">
              {getThreadDisplayTitle(thread)}
            </span>
          </li>
        ))}
      </ul>
      {hiddenCount > 0 ? (
        <p>{fillTemplate(t("and {count} more"), { count: hiddenCount })}</p>
      ) : null}
    </div>
  );
}

export function MachineRemoveDialog({
  target,
  onOpenChange,
  onRemoved,
}: {
  target: Host | null;
  onOpenChange: (open: boolean) => void;
  onRemoved?: (host: Host) => void;
}) {
  const t = useTranslate();
  const removeHost = useRemoveHost();
  const force = target !== null && canForceRemoveMachine(target);

  return (
    <ConfirmDeleteDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open && !removeHost.isPending) {
          removeHost.reset();
          onOpenChange(false);
        }
      }}
    >
      {target === null ? null : (
        <>
          <DialogHeader>
            <DialogTitle>
              {fillTemplate(t("Remove {name}?"), { name: target.name })}
            </DialogTitle>
            <DialogDescription>
              {force ? (
                fillTemplate(
                  t(
                    "Cleanup failed and {name} is not connected. Removing it now skips environment cleanup on the machine: files and worktrees left on its disk are not deleted, and its environments become read-only history. The machine provider's removal still runs. Use this only if the machine is gone or will not come back.",
                  ),
                  { name: target.name },
                )
              ) : (
                <>
                  {fillTemplate(
                    t("This revokes {name}'s access to this server."),
                    { name: target.name },
                  )}{" "}
                  {t(machineRemovalConsequences(target))}
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <MachineThreadPreviewList hostId={target.id} />
          {removeHost.isError ? (
            <p className="text-sm text-destructive-text" role="alert">
              {getMutationErrorMessage({
                error: removeHost.error,
                fallbackMessage: fillTemplate(t("Couldn't remove {name}."), {
                  name: target.name,
                }),
              })}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="destructive"
              disabled={removeHost.isPending}
              onClick={() =>
                removeHost.mutate(
                  { hostId: target.id, force },
                  {
                    onSuccess: () => {
                      onOpenChange(false);
                      onRemoved?.(target);
                    },
                  },
                )
              }
            >
              {t(force ? "Remove anyway" : "Remove machine")}
            </Button>
          </DialogFooter>
        </>
      )}
    </ConfirmDeleteDialog>
  );
}
