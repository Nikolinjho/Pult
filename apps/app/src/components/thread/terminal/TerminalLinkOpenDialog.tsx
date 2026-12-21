import { useLanguage } from "@/lib/i18n";
import { Button } from "@pult/shared-ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@pult/shared-ui/dialog";
import type { TerminalLinkTarget } from "./terminal-links";

interface TerminalLinkOpenDialogProps {
  onConfirm: (target: TerminalLinkTarget) => void;
  onOpenChange: (open: boolean) => void;
  target: TerminalLinkTarget | null;
}

export function TerminalLinkOpenDialog({
  onConfirm,
  onOpenChange,
  target,
}: TerminalLinkOpenDialogProps) {
  const ru = useLanguage() === "ru";
  return (
    <Dialog open={target !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        {target ? (
          <>
            <DialogHeader>
              <DialogTitle>
                {ru ? "Открыть ссылку из терминала?" : "Open terminal link?"}
              </DialogTitle>
              <DialogDescription>
                {ru
                  ? "Текст в терминале может скрывать настоящий адрес. Проверь его перед переходом."
                  : "Terminal output can disguise a link destination. Check the address before opening it."}
              </DialogDescription>
            </DialogHeader>
            <div
              role="region"
              tabIndex={0}
              aria-label={ru ? "Адрес ссылки" : "Link target"}
              className="max-h-40 overflow-y-auto overscroll-contain break-all rounded-md bg-surface-recessed p-3 font-mono text-xs text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              {target.uri}
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                {ru ? "Отмена" : "Cancel"}
              </Button>
              <Button type="button" onClick={() => onConfirm(target)}>
                {ru ? "Открыть" : "Open"}
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
