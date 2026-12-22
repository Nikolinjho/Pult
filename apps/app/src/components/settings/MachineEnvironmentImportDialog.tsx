import { useState } from "react";
import { Button } from "@pult/shared-ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@pult/shared-ui/dialog";
import { Textarea } from "@pult/shared-ui/textarea";
import { parseEnvFile, type ParsedEnvEntry } from "@/lib/parse-env-file";
import {
  fillTemplate,
  pluralLabel,
  useLanguage,
  useTranslate,
} from "@/lib/i18n";

export function MachineEnvironmentImportDialog({
  open,
  onOpenChange,
  onImport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (entries: readonly ParsedEnvEntry[]) => void;
}) {
  const t = useTranslate();
  const language = useLanguage();
  const [text, setText] = useState("");
  const parsed = parseEnvFile(text);
  const close = () => {
    setText("");
    onOpenChange(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("Import from .env")}</DialogTitle>
          <DialogDescription>
            {t(
              "Paste the contents of a .env file. Existing variables with the same name are replaced; nothing is saved until you save the section.",
            )}
          </DialogDescription>
        </DialogHeader>
        <Textarea
          className="min-h-48 font-mono text-xs"
          aria-label={t("Environment file contents")}
          placeholder={"DATABASE_URL=postgres://…\nSENTRY_DSN=https://…"}
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <p className="text-xs text-subtle-foreground" role="status">
          {text.trim() === ""
            ? t("Comments and blank lines are ignored.")
            : pluralLabel(language, parsed.entries.length, {
                en: ["{count} variable found.", "{count} variables found."],
                ru: [
                  "Найдена {count} переменная.",
                  "Найдены {count} переменные.",
                  "Найдено {count} переменных.",
                ],
              })}
        </p>
        {parsed.errors.length > 0 && (
          <ul role="alert" className="space-y-1 text-xs text-destructive-text">
            {parsed.errors.slice(0, 5).map(({ template, line, quote }) => (
              <li key={line}>{fillTemplate(t(template), { line, quote })}</li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button size="sm" variant="ghost" onClick={close}>
            {t("Cancel")}
          </Button>
          <Button
            size="sm"
            disabled={parsed.entries.length === 0 || parsed.errors.length > 0}
            onClick={() => {
              onImport(parsed.entries);
              close();
            }}
          >
            {t("Import")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
