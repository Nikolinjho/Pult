import type { TimelineFileChange } from "@pult/server-contract";
import type { InterfaceLanguage } from "@pult/domain";
import { DiffStatsTally } from "@pult/shared-ui/diff-stats-tally";
import { TruncateStart } from "@pult/shared-ui/truncate-start";
import { pluralLabel, useLanguage } from "@/lib/i18n";

export const APPROVAL_FILE_CHANGES_CLASS =
  "min-w-0 max-w-full overflow-hidden rounded-md bg-card";

function fileChangeKindLabel(
  change: TimelineFileChange,
  language: InterfaceLanguage,
): string | null {
  switch (change.kind) {
    case "add":
      return language === "ru" ? "Запись файла" : "Write file";
    case "delete":
      return language === "ru" ? "Удаление" : "Deletion";
    default:
      return null;
  }
}

export function ApprovalFileChangeKind({
  change,
}: {
  change: TimelineFileChange;
}) {
  const label = fileChangeKindLabel(change, useLanguage());
  return label === null ? null : (
    <span className="shrink-0 whitespace-nowrap text-xs font-normal text-muted-foreground">
      {label}
    </span>
  );
}

export function ApprovalFileChangeRow({
  change,
}: {
  change: TimelineFileChange;
}) {
  const path =
    change.movePath === null
      ? change.path
      : `${change.path} → ${change.movePath}`;
  return (
    <div
      data-testid="approval-file-row"
      className="flex min-w-0 items-center justify-between gap-2 border-t border-border px-3 py-1.5 text-xs"
    >
      <TruncateStart
        title={path}
        className="min-w-0 font-mono font-medium text-foreground"
      >
        {path}
      </TruncateStart>
      <span className="flex shrink-0 items-center gap-2">
        {change.diff === null ? null : (
          <DiffStatsTally
            insertions={change.diffStats.added}
            deletions={change.diffStats.removed}
          />
        )}
        <ApprovalFileChangeKind change={change} />
      </span>
    </div>
  );
}

export function ApprovalFileChangesTotal({
  changes,
}: {
  changes: readonly TimelineFileChange[];
}) {
  const language = useLanguage();
  if (changes.length < 2) return null;
  const hasStats = changes.every((change) => change.diff !== null);
  return (
    <p className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-muted-foreground">
      <span>
        {pluralLabel(language, changes.length, {
          en: ["{count} file", "{count} files"],
          ru: ["{count} файл", "{count} файла", "{count} файлов"],
        })}
      </span>
      {hasStats ? (
        <DiffStatsTally
          insertions={changes.reduce(
            (total, change) => total + change.diffStats.added,
            0,
          )}
          deletions={changes.reduce(
            (total, change) => total + change.diffStats.removed,
            0,
          )}
        />
      ) : null}
    </p>
  );
}
