import { useEffect, useRef, useState } from "react";
import type {
  ComposerAttachment,
  ExperimentalComposerFailedUpload,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useComposerLanguage, useTranslate } from "./language";

interface FailedAttachmentUploadsProps {
  uploads: readonly ExperimentalComposerFailedUpload[];
  attached: number;
  pending: number;
  disabled: boolean;
  onRecover: (
    upload: ExperimentalComposerFailedUpload,
    replacement?: File,
  ) => Promise<readonly ComposerAttachment[]>;
}

function FailedAttachment({
  upload,
  disabled,
  onRecover,
  onRemove,
}: {
  upload: ExperimentalComposerFailedUpload;
  disabled: boolean;
  onRecover: (replacement?: File) => void;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const t = useTranslate();
  const { file, reason, recovery } = upload;
  const replace = recovery.kind === "replace";
  const action = replace ? t("Replace") : t("Retry");
  const language = useComposerLanguage();
  const units = ["B", "KB", "MB", "GB"];
  let size = file.size;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
  }
  const amount = (Math.ceil(size * 10) / 10).toLocaleString(language);
  const formattedSize = amount + " " + t(units[unit]!);

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-surface-recessed px-2.5 py-2">
      <div
        role="alert"
        className="flex min-w-0 flex-1 basis-40 items-center gap-2"
      >
        <Icon
          name="AlertTriangle"
          className="size-4 shrink-0 text-warning-text"
        />
        <div className="min-w-0 text-xs">
          <div
            className="truncate font-medium text-foreground"
            title={file.name}
          >
            {file.name}
          </div>
          <div className="break-words text-muted-foreground">
            {reason} ·{" "}
            <span className="whitespace-nowrap">{formattedSize}</span>
          </div>
        </div>
      </div>
      <div className="ml-auto flex flex-wrap gap-1.5">
        {replace ? (
          <input
            ref={input}
            hidden
            type="file"
            disabled={disabled}
            onChange={(event) => {
              const replacement = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (replacement) onRecover(replacement);
            }}
          />
        ) : null}
        <Button
          type="button"
          size="sm"
          disabled={disabled}
          aria-label={`${action} ${file.name}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (replace) input.current?.click();
            else onRecover();
          }}
        >
          {action}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          aria-label={`${t("Remove")} ${file.name}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onRemove}
        >
          {t("Remove")}
        </Button>
      </div>
    </div>
  );
}

export function FailedAttachmentUploads({
  uploads,
  attached,
  pending,
  disabled,
  onRecover,
}: FailedAttachmentUploadsProps) {
  const t = useTranslate();
  const [notice, setNotice] = useState<{
    kind: "uploaded" | "removed";
    name: string;
  } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  if (uploads.length === 0 && !notice) return null;
  const total = attached + pending + uploads.length;
  return (
    <div className="mx-3 my-1 flex max-h-52 flex-col gap-1.5 overflow-y-auto">
      {total > 0 ? (
        <div className="flex justify-between gap-2 text-xs text-muted-foreground">
          <span>{t("Attachments")}</span>
          <span role="status">
            {attached} {t("of")} {total}
          </span>
        </div>
      ) : null}
      {uploads.map((upload) => (
        <FailedAttachment
          key={upload.id}
          upload={upload}
          disabled={disabled}
          onRecover={(replacement) => {
            setNotice(null);
            void onRecover(upload, replacement).then(([added]) => {
              if (added) setNotice({ kind: "uploaded", name: added.name });
            });
          }}
          onRemove={() => {
            upload.remove();
            setNotice({ kind: "removed", name: upload.file.name });
          }}
        />
      ))}
      {notice ? (
        <div
          role="status"
          className="break-words text-xs text-muted-foreground"
        >
          {t(
            notice.kind === "uploaded"
              ? "{file} uploaded"
              : "{file} removed from draft",
          ).replace("{file}", () => notice.name)}
        </div>
      ) : null}
    </div>
  );
}
