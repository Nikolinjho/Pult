import { createContext, startTransition, useContext } from "react";
import { useAppCommandRunner } from "@/components/commands/AppCommandProvider";
import { Button } from "@pult/shared-ui/button";
import { useLanguage } from "@/lib/i18n";

export const StartInterfaceTour = createContext<(() => void) | null>(null);
export const DismissFirstPromptSuggestions = createContext<(() => void) | null>(
  null,
);

export function InterfaceTourButton() {
  const language = useLanguage();
  const start = useContext(StartInterfaceTour);
  const commands = useAppCommandRunner();
  if (!start) return null;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={(event) => {
        startTransition(() => {
          commands.dispatch("app.back", event.currentTarget);
          start();
        });
      }}
    >
      {language === "ru" ? "Тур по интерфейсу" : "Take the interface tour"}
    </Button>
  );
}
