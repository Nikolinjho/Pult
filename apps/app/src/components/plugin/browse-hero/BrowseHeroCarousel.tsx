import type { IconName } from "@pult/shared-ui/icon";
import { PLUGINS_BROWSE_DESCRIPTION } from "@/components/plugin/plugins-collection-copy";
import { CREATE_PLUGIN_PROMPT } from "@pult/client-core";
import {
  ShowcaseHeroCarousel,
  type ShowcaseHeroComposerConfig,
  type ShowcaseHeroCopy,
} from "@/components/showcase-hero/ShowcaseHeroCarousel";
import { useLanguage } from "@/lib/i18n";
import {
  BROWSE_ARCHETYPES,
  BROWSE_ARCHETYPES_RU,
} from "./browse-hero-archetypes";
import { MINI_APP_SCENES } from "./MiniAppScenes";

const PLUGIN_RAIL: readonly IconName[] = [
  "MessageSquare",
  "Folder",
  "ListTodo",
];

const PLUGIN_HERO_COPY: ShowcaseHeroCopy = {
  ariaLabel: "What you can build with Pult plugins",
  roleDescription: "carousel",
  pauseLabel: "Pause slideshow",
  resumeLabel: "Resume slideshow",
  headlineLead: "Turn Pult into",
  composingNoun: "whatever you need",
  description: PLUGINS_BROWSE_DESCRIPTION,
  tablistLabel: "Plugin examples",
  frameTitlePrefix: "Pult — ",
  frameBadge: "Plugin",
};

const PLUGIN_HERO_COPY_RU: ShowcaseHeroCopy = {
  ariaLabel: "Что можно создать с помощью плагинов Pult",
  roleDescription: "карусель",
  pauseLabel: "Приостановить показ слайдов",
  resumeLabel: "Продолжить показ слайдов",
  headlineLead: "Преврати Pult в",
  composingNoun: "свой инструмент",
  description:
    "Выбери плагин для Pult и установи его или опиши идею, чтобы создать свой.",
  tablistLabel: "Примеры плагинов",
  frameTitlePrefix: "Pult – ",
  frameBadge: "Плагин",
};

const PLUGIN_HERO_COMPOSER: ShowcaseHeroComposerConfig = {
  promptPrefix: CREATE_PLUGIN_PROMPT,
  placeholder: "Describe the plugin you want to build…",
  draftKey: "plugins-browse-hero",
};

interface BrowseHeroCarouselProps {
  initialIndex?: number;
  autoplay?: boolean;
  composerDisabled?: boolean;
  openRequest?: React.ComponentProps<
    typeof ShowcaseHeroCarousel
  >["openRequest"];
  onComposingChange?: (composing: boolean) => void;
}

export function BrowseHeroCarousel({
  initialIndex = 0,
  autoplay = true,
  composerDisabled = false,
  openRequest = null,
  onComposingChange,
}: BrowseHeroCarouselProps) {
  const ru = useLanguage() === "ru";
  return (
    <ShowcaseHeroCarousel
      archetypes={ru ? BROWSE_ARCHETYPES_RU : BROWSE_ARCHETYPES}
      scenes={MINI_APP_SCENES}
      copy={ru ? PLUGIN_HERO_COPY_RU : PLUGIN_HERO_COPY}
      composer={
        ru
          ? {
              ...PLUGIN_HERO_COMPOSER,
              placeholder: "Опиши плагин, который хочешь создать…",
            }
          : PLUGIN_HERO_COMPOSER
      }
      rail={PLUGIN_RAIL}
      initialIndex={initialIndex}
      autoplay={autoplay}
      composerDisabled={composerDisabled}
      openRequest={openRequest}
      onComposingChange={onComposingChange}
    />
  );
}
