import type { Thread } from "@pult/domain";
import { Button } from "@pult/shared-ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useDialogActionFocus,
} from "@pult/shared-ui/dialog";
import { formatChildThreadCount } from "@/lib/child-thread-copy";

export interface ThreadArchiveDialogTarget {
  threads: readonly Thread[];
  childThreadCount: number;
  stopsRunningWork: boolean;
}

export interface ThreadArchiveDialogProps<
  Target extends ThreadArchiveDialogTarget,
> {
  target: Target | null;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onArchive: (target: Target) => void;
}

export function ThreadArchiveDialog<Target extends ThreadArchiveDialogTarget>({
  target,
  pending,
  onOpenChange,
  onArchive,
}: ThreadArchiveDialogProps<Target>) {
  return (
    <Dialog open={target !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        {target ? (
          <ThreadArchiveDialogContent
            target={target}
            pending={pending}
            onOpenChange={onOpenChange}
            onArchive={onArchive}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

interface ThreadArchiveDialogContentProps<
  Target extends ThreadArchiveDialogTarget,
> {
  target: Target;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onArchive: (target: Target) => void;
}

export function ThreadArchiveDialogContent<
  Target extends ThreadArchiveDialogTarget,
>({
  target,
  pending,
  onOpenChange,
  onArchive,
}: ThreadArchiveDialogContentProps<Target>) {
  const { childThreadCount, threads, stopsRunningWork } = target;
  const single = threads.length === 1;
  const archiveRef = useDialogActionFocus();

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) {
          onArchive(target);
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>
          {single ? "Archive thread?" : `Archive ${threads.length} threads?`}
        </DialogTitle>
        <DialogDescription>
          {stopsRunningWork ? "This will stop current work. " : null}
          {single ? "Its" : "Their"}{" "}
          <span className="font-semibold">
            {formatChildThreadCount(childThreadCount)}
          </span>{" "}
          will be archived too. Archived threads stay available and can be
          unarchived.
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => onOpenChange(false)}
        >
          Cancel
        </Button>
        <Button type="submit" ref={archiveRef} disabled={pending}>
          Archive
        </Button>
      </DialogFooter>
    </form>
  );
}
