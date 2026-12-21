import { useId, useRef, useState, type FocusEvent } from "react";
import { Button } from "@pult/shared-ui/button";
import { useSettingsTranslate } from "./settings-i18n";

interface Save {
  text: string;
  status: "pending" | "saved" | "failed";
}

export interface TextSettingProps {
  value: string;
  disabled: boolean;
  onChange: (text: string) => Promise<void> | void;
}

export function useTextSettingDraft({
  value,
  disabled,
  onChange,
}: TextSettingProps) {
  const t = useSettingsTranslate();
  const id = useId();
  const retry = useRef<HTMLButtonElement>(null);
  const [edit, setEdit] = useState<string | null>(null);
  const [save, setSave] = useState<Save | null>(null);
  const draft = edit ?? value;

  if (save?.status === "saved" && save.text === value) {
    setSave(null);
    if (edit === value) setEdit(null);
  }

  function reset() {
    setEdit(null);
    setSave(null);
  }

  function setDraft(text: string) {
    setEdit(text);
    if (save?.status === "failed") setSave(null);
  }

  async function commit() {
    if (disabled || edit === null) return;
    if (save === null && draft === value) {
      reset();
      return;
    }
    if (save?.text === draft && save.status !== "failed") return;

    const request: Save = { text: draft, status: "pending" };
    setSave(request);
    let status: Save["status"];
    try {
      await onChange(draft);
      status = "saved";
    } catch {
      status = "failed";
    }
    setSave((current) =>
      current === request ? { text: draft, status } : current,
    );
  }

  function onBlur(event: FocusEvent) {
    if (event.relatedTarget && event.relatedTarget === retry.current) return;
    void commit();
  }

  const failed = save?.status === "failed";
  const error = failed ? (
    <div className="flex items-center gap-2 text-xs">
      <span id={id} role="alert" className="text-destructive-text">
        {t("Could not save this setting.")}
      </span>
      <Button
        ref={retry}
        type="button"
        variant="link"
        size="sm"
        className="px-0"
        disabled={disabled}
        onClick={() => void commit()}
      >
        {t("Retry")}
      </Button>
    </div>
  ) : null;

  return {
    draft,
    setDraft,
    reset,
    commit,
    onBlur,
    error,
    errorId: failed ? id : undefined,
  };
}
