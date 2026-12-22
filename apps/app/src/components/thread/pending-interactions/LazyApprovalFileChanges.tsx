import { useDiffRendererLoad } from "@/components/code/useCodeRendererLoad";
import { getDetailScrollMaxHeightClass } from "@/components/ui/detail-scroll-size.js";
import { defineSplit } from "@/lib/define-split";
import { useLanguage } from "@/lib/i18n";
import { cn } from "@pult/shared-ui/lib/utils";
import type { ApprovalFileChangesProps } from "./ApprovalFileChanges";
import {
  APPROVAL_FILE_CHANGES_CLASS,
  ApprovalFileChangeRow,
  ApprovalFileChangesTotal,
} from "./ApprovalFileChangeSummary";

function ApprovalFileRows({ changes }: ApprovalFileChangesProps) {
  return (
    <div className={APPROVAL_FILE_CHANGES_CLASS}>
      <ApprovalFileChangesTotal changes={changes} />
      <div
        className={cn(
          getDetailScrollMaxHeightClass("base"),
          "overflow-y-auto overscroll-contain",
          changes.length === 1 && "[&>*]:border-t-0",
        )}
      >
        {changes.map((change, index) => (
          <ApprovalFileChangeRow
            key={`${change.path}:${index}`}
            change={change}
          />
        ))}
      </div>
    </div>
  );
}

function ApprovalFileChangesFailure({
  changes,
  retry,
}: ApprovalFileChangesProps & { retry: () => void }) {
  const ru = useLanguage() === "ru";
  return (
    <>
      <ApprovalFileRows changes={changes} />
      <p role="alert" className="mt-2 text-xs text-destructive-text">
        {ru ? "Не удалось показать изменения." : "Could not show the diff."}{" "}
        <button
          type="button"
          className="rounded-sm underline underline-offset-4 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          onClick={retry}
        >
          {ru ? "Повторить" : "Try again"}
        </button>
      </p>
    </>
  );
}

const ApprovalFileChangesSplit = defineSplit<ApprovalFileChangesProps>({
  id: "approval-file-changes",
  load: () =>
    import("./ApprovalFileChanges").then(
      (module) => module.ApprovalFileChanges,
    ),
  loading: ApprovalFileRows,
  error: ApprovalFileChangesFailure,
  tier: "intent",
});

export const LazyApprovalFileChanges = Object.assign(
  function LazyApprovalFileChanges(props: ApprovalFileChangesProps) {
    useDiffRendererLoad();
    return <ApprovalFileChangesSplit {...props} />;
  },
  ApprovalFileChangesSplit,
);
