import { useLanguage } from "@/lib/i18n";
import { TooltipProvider } from "@pult/shared-ui/tooltip";
import { ShowcaseExampleCard } from "@/components/showcase-hero/ShowcaseArchetypeCards";
import {
  BROWSE_ARCHETYPES,
  BROWSE_ARCHETYPES_RU,
  UTILITY_EXAMPLES,
  briefPrompt,
} from "./browse-hero-archetypes";

export function BrowseArchetypeCards({
  onCreate,
}: {
  onCreate: (prompt: string) => void;
}) {
  const ru = useLanguage() === "ru";
  const archetypes = ru ? BROWSE_ARCHETYPES_RU : BROWSE_ARCHETYPES;
  return (
    <TooltipProvider delayDuration={250}>
      <section>
        <h3 className="text-xs font-medium text-subtle-foreground">
          {ru ? "Начни с примера" : "Start from an example"}
        </h3>
        <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-2">
          {archetypes.map((archetype) => (
            <ShowcaseExampleCard
              key={archetype.id}
              icon={archetype.icon}
              title={archetype.title}
              description={archetype.hook}
              accentToken={archetype.accentToken}
              onClick={() => onCreate(briefPrompt(archetype))}
            />
          ))}
        </div>
        <h3 className="mt-5 text-xs font-medium text-subtle-foreground">
          {ru ? "Возможности плагинов" : "Explore plugin capabilities"}
        </h3>
        <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-2">
          {UTILITY_EXAMPLES.map((example) => (
            <ShowcaseExampleCard
              key={example.id}
              icon={example.icon}
              title={ru ? example.ru.label : example.label}
              description={ru ? example.ru.description : example.brief}
              tooltip={briefPrompt(example)}
              onClick={() => onCreate(briefPrompt(example))}
            />
          ))}
        </div>
      </section>
    </TooltipProvider>
  );
}
