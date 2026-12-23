import { createContext, startTransition, useContext } from "react";
import { useAppCommandRunner } from "@/components/commands/AppCommandProvider";
import { Button } from "@pult/shared-ui/button";
import { useLanguage } from "@/lib/i18n";
import type { TourKind } from "./interface-tour-targets";

export const StartInterfaceTour = createContext<
  ((tour: TourKind) => void) | null
>(null);

const labels = {
  basics: { en: "Take the interface tour", ru: "Тур по интерфейсу" },
  features: { en: "See new features", ru: "Новые возможности" },
};

export function InterfaceTourButton({ tour = "basics" }: { tour?: TourKind }) {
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
          start(tour);
        });
      }}
    >
      {labels[tour][language === "ru" ? "ru" : "en"]}
    </Button>
  );
}
