import { Fragment, useRef } from "react";
import type { TurnFilesSkippedPath } from "@pult/domain";
import { Button } from "@pult/shared-ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@pult/shared-ui/popover";
import {
  fillTemplate,
  pluralLabel,
  useLanguage,
  useTranslate,
} from "@/lib/i18n";
import { PROSE_COLUMN_INSET_CLASS } from "../MessageActionBar.js";
import { cn } from "@pult/shared-ui/lib/utils";

export type RestoreFilesMode = "apply" | "undo";

export type RestoreFilesFailure =
  | "background-work"
  | "folder-busy"
  | "not-git"
  | "snapshot-unavailable"
  | "undo-unavailable"
  | "unknown";

export type RestoreFilesRowState =
  | { kind: "available"; changedFiles: number }
  | { kind: "running"; mode: RestoreFilesMode }
  | {
      kind: "restored";
      canUndo: boolean;
      restoredFiles: number;
      skipped: readonly TurnFilesSkippedPath[];
    }
  | {
      kind: "notice";
      mode: RestoreFilesMode;
      restoredFiles: number;
      skipped: readonly TurnFilesSkippedPath[];
    }
  | { kind: "failed"; mode: RestoreFilesMode; failure: RestoreFilesFailure };

export interface RestoreFilesRowProps {
  disabled: boolean;
  onClose: () => void;
  onRestore: () => void;
  onRetry: () => void;
  onStop: () => void;
  onUndo: () => void;
  state: RestoreFilesRowState;
}

interface RowAction {
  disabled?: boolean;
  label: string;
  onSelect: () => void;
}

const ACTION_CLASS =
  "h-auto rounded-sm p-0 align-baseline text-xs text-foreground pointer-coarse:py-2";

const SKIP_REASONS = [
  "contested",
  "conversion",
  "blocked",
  "too_large",
] as const satisfies readonly TurnFilesSkippedPath["reason"][];

const SKIP_REASON_FORMS = {
  contested: {
    en: [
      "Skipped {count} file: more than this thread changed it",
      "Skipped {count} files: more than this thread changed them",
    ],
    ru: [
      "Пропущен {count} файл: его менял не только этот тред",
      "Пропущено {count} файла: их менял не только этот тред",
      "Пропущено {count} файлов: их менял не только этот тред",
    ],
  },
  conversion: {
    en: [
      "Skipped {count} file: Git converts its contents",
      "Skipped {count} files: Git converts their contents",
    ],
    ru: [
      "Пропущен {count} файл: Git меняет его содержимое при записи",
      "Пропущено {count} файла: Git меняет их содержимое при записи",
      "Пропущено {count} файлов: Git меняет их содержимое при записи",
    ],
  },
  blocked: {
    en: [
      "Skipped {count} file: a folder or a link is in its place",
      "Skipped {count} files: a folder or a link is in their place",
    ],
    ru: [
      "Пропущен {count} файл: на его месте папка или ссылка",
      "Пропущено {count} файла: на их месте папка или ссылка",
      "Пропущено {count} файлов: на их месте папка или ссылка",
    ],
  },
  too_large: {
    en: [
      "Skipped {count} file: it is larger than 10 MB",
      "Skipped {count} files: they are larger than 10 MB",
    ],
    ru: [
      "Пропущен {count} файл: он больше 10 МБ",
      "Пропущено {count} файла: они больше 10 МБ",
      "Пропущено {count} файлов: они больше 10 МБ",
    ],
  },
} as const satisfies Record<
  TurnFilesSkippedPath["reason"],
  Parameters<typeof pluralLabel>[2]
>;

function SkippedFiles({
  skipped,
}: {
  skipped: readonly TurnFilesSkippedPath[];
}) {
  const language = useLanguage();
  const groups = SKIP_REASONS.map((reason) => ({
    reason,
    paths: skipped
      .filter((entry) => entry.reason === reason)
      .map((entry) => entry.path),
  })).filter((group) => group.paths.length > 0);
  return groups.map(({ paths, reason }, index) => {
    const label = pluralLabel(
      language,
      paths.length,
      SKIP_REASON_FORMS[reason],
    );
    return (
      <Fragment key={reason}>
        {index === 0 ? " " : ". "}
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="cursor-pointer rounded-sm text-left underline decoration-dotted underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {label}
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            aria-label={label}
            className="max-h-64 w-80 max-w-full overflow-y-auto p-3"
          >
            <ul className="flex flex-col gap-1 font-mono text-xs text-foreground">
              {paths.map((path) => (
                <li key={path} className="wrap-anywhere">
                  {path}
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      </Fragment>
    );
  });
}

function useFailureText(
  state: RestoreFilesRowState,
  t: ReturnType<typeof useTranslate>,
): string | null {
  if (state.kind !== "failed") return null;
  const undo = state.mode === "undo";
  switch (state.failure) {
    case "background-work":
      return undo
        ? t("Not undone: a background command is still running in this folder")
        : t(
            "Not restored: a background command is still running in this folder",
          );
    case "folder-busy":
      return undo
        ? t("Not undone: another thread is working in this folder now")
        : t("Not restored: another thread is working in this folder now");
    case "not-git":
      return t("Not restored: this folder is no longer a Git repository");
    case "snapshot-unavailable":
      return t("Not restored: Pult no longer has a snapshot of these files");
    case "undo-unavailable":
      return t("Not undone: the thread has moved on since the restore");
    case "unknown":
      return undo
        ? t("Could not undo the restore")
        : t("Could not restore the files");
  }
}

function RowText({ state }: { state: RestoreFilesRowState }) {
  const t = useTranslate();
  const language = useLanguage();
  const failureText = useFailureText(state, t);
  switch (state.kind) {
    case "available":
      return fillTemplate(t("Files changed: {count}"), {
        count: state.changedFiles.toLocaleString(language),
      });
    case "running":
      return (
        <span className="animate-shine">
          {state.mode === "undo"
            ? t("Undoing the restore…")
            : t("Restoring files…")}
        </span>
      );
    case "restored":
      return state.skipped.length === 0 ? (
        t("Files restored")
      ) : (
        <>
          {fillTemplate(t("Files restored: {count}."), {
            count: state.restoredFiles.toLocaleString(language),
          })}
          <SkippedFiles skipped={state.skipped} />
        </>
      );
    case "notice": {
      const undo = state.mode === "undo";
      if (state.skipped.length === 0) {
        return undo
          ? t("Nothing to undo: the files are already back")
          : t("Nothing to restore: the files already match");
      }
      return (
        <>
          {state.restoredFiles === 0
            ? undo
              ? t("The restore was not undone.")
              : t("No files restored.")
            : t("The restore was undone.")}
          <SkippedFiles skipped={state.skipped} />
        </>
      );
    }
    case "failed":
      return failureText;
  }
}

function ActionSeparator() {
  return (
    <span aria-hidden className="text-subtle-foreground">
      {" · "}
    </span>
  );
}

export function RestoreFilesRow({
  disabled,
  onClose,
  onRestore,
  onRetry,
  onStop,
  onUndo,
  state,
}: RestoreFilesRowProps) {
  const t = useTranslate();
  const primaryRef = useRef<HTMLButtonElement>(null);
  const primary: RowAction | null =
    state.kind === "available"
      ? { disabled, label: t("Restore files"), onSelect: onRestore }
      : state.kind === "running"
        ? { label: t("Stop"), onSelect: onStop }
        : state.kind === "failed"
          ? { disabled, label: t("Retry"), onSelect: onRetry }
          : state.kind === "notice"
            ? { label: t("Close"), onSelect: onClose }
            : state.canUndo
              ? { disabled, label: t("Undo"), onSelect: onUndo }
              : null;
  return (
    <div
      className={cn(
        "min-w-0 pb-3 text-xs text-muted-foreground",
        PROSE_COLUMN_INSET_CLASS,
      )}
      data-restore-files={state.kind}
    >
      <span role="status" className="wrap-anywhere">
        <RowText state={state} />
      </span>
      {primary === null ? null : (
        <>
          <ActionSeparator />
          <Button
            ref={primaryRef}
            type="button"
            variant="link"
            className={ACTION_CLASS}
            disabled={primary.disabled}
            onClick={(event) => {
              if (event.detail > 1) return;
              primary.onSelect();
            }}
          >
            {primary.label}
          </Button>
        </>
      )}
      {state.kind === "failed" ? (
        <>
          <ActionSeparator />
          <Button
            type="button"
            variant="link"
            className={cn(ACTION_CLASS, "text-muted-foreground")}
            onClick={() => {
              primaryRef.current?.focus();
              onClose();
            }}
          >
            {t("Close")}
          </Button>
        </>
      ) : null}
    </div>
  );
}
