import type { IconName } from "@pult/shared-ui/icon";
import type { ShowcaseArchetype } from "@/components/showcase-hero/showcase-archetype";
import { CREATE_PLUGIN_PROMPT } from "@pult/client-core";

type BrowseArchetype = Omit<ShowcaseArchetype, "id"> & {
  ru: Pick<ShowcaseArchetype, "title" | "noun" | "hook">;
};

const ARCHETYPE_SOURCE: readonly BrowseArchetype[] = [
  {
    noun: "a kanban board",
    ru: {
      noun: "канбан-доску",
      title: "Канбан-доска",
      hook: "Агенты перемещают карточки по доске по мере работы.",
    },
    title: "Kanban board",
    hook: "Ship a board your agents move cards across while they work.",
    capability: "navPanel",
    icon: "Columns2",
    accentToken: "--file-accent",
    brief:
      "adds a kanban board panel where each card is a thread, and agents move cards between columns as work progresses",
  },
  {
    noun: "a live dashboard",
    ru: {
      noun: "панель метрик",
      title: "Панель метрик",
      hook: "Следи за обновлениями и результатами CI на главной странице Pult.",
    },
    title: "Live dashboard",
    hook: "Put the numbers your team actually checks on the Pult homepage.",
    capability: "homepageSection",
    icon: "ChartColumn",
    accentToken: "--success",
    brief:
      "adds a homepage dashboard with deploy frequency, open PR count, and CI pass rate, refreshed on an interval",
  },
  {
    noun: "a chief of staff",
    ru: {
      noun: "помощника",
      title: "Помощник",
      hook: "Поручи задачи агентам и получай сводку по вопросам, где нужно твоё решение.",
    },
    title: "Chief of staff",
    hook: "Delegate your backlog and get briefed on only what needs you.",
    capability: "navPanel + service + experimental_threadList",
    icon: "UserRound",
    accentToken: "--pr-merged",
    brief:
      "adds a chief-of-staff panel that takes in my backlog, opens an agent thread for each item, keeps them moving by answering routine questions itself, and briefs me on progress and the few decisions only I can make",
  },
  {
    noun: "a video editor",
    ru: {
      noun: "видеоредактор",
      title: "Видеоредактор",
      hook: "Загрузи исходники, и агенты соберут черновой монтаж.",
    },
    title: "Video editor",
    hook: "Drop in raw clips and let agents assemble a polished first cut.",
    capability: "fileOpener + navPanel + service",
    icon: "Play",
    accentToken: "--warning",
    brief:
      "adds a video editor where I drop raw clips onto a timeline, agents assemble a first cut with trims, captions, and music, and I review the result and request changes in plain words",
  },
  {
    noun: "a prototyping lab",
    ru: {
      noun: "студию прототипов",
      title: "Прототипы",
      hook: "Опиши сценарий и сравни несколько рабочих прототипов на одном экране.",
    },
    title: "Prototyping lab",
    hook: "Describe a product flow and compare working prototypes side by side.",
    capability: "navPanel + experimental_threadList + service",
    icon: "Beaker",
    accentToken: "--attention",
    brief:
      "adds a prototyping lab where I describe a product flow in plain words, agents build several working prototypes in parallel, and I compare them side by side before choosing one to refine",
  },
  {
    noun: "a support inbox",
    ru: {
      noun: "службу поддержки",
      title: "Поддержка",
      hook: "Разбирай обращения и открывай треды для исправления ошибок в Pult.",
    },
    title: "Support inbox",
    hook: "Triage user reports into fixes without leaving Pult.",
    capability: "navPanel + service + messageAction",
    icon: "Mail",
    accentToken: "--destructive-text",
    brief:
      "adds a support inbox that pulls in bug reports, clusters duplicates, drafts replies for my review, and opens a fix thread for each confirmed bug",
  },
];

function browseArchetypes(russian: boolean): readonly ShowcaseArchetype[] {
  return ARCHETYPE_SOURCE.map(({ ru, ...archetype }) => ({
    ...archetype,
    ...(russian ? ru : {}),
    id: archetype.title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  }));
}

export const BROWSE_ARCHETYPES = browseArchetypes(false);
export const BROWSE_ARCHETYPES_RU = browseArchetypes(true);

export function briefPrompt({ brief }: { brief: string }): string {
  return `${CREATE_PLUGIN_PROMPT}${brief}.`;
}

interface UtilityExample {
  ru: { label: string; description: string };
  id: string;
  label: string;
  icon: IconName;
  brief: string;
}

export const UTILITY_EXAMPLES: readonly UtilityExample[] = [
  {
    id: "panel",
    label: "Panel",
    ru: {
      label: "Панель",
      description:
        "Сохраняй запросы на боковой панели и вставляй их в поле ввода.",
    },
    icon: "PanelLeft",
    brief:
      "adds a nav panel that lists my saved prompts and inserts one into the composer on click",
  },
  {
    id: "homepage-section",
    label: "Homepage section",
    ru: {
      label: "Раздел на главной",
      description:
        "Проверяй вчерашние слияния и очередь на ревью на главной странице.",
    },
    icon: "SectionAdd",
    brief:
      "adds a homepage section showing yesterday's merged PRs and my review queue",
  },
  {
    id: "file-opener",
    label: "File opener",
    ru: {
      label: "Просмотр файлов",
      description: "Открывай CSV в таблице с сортировкой и фильтрами.",
    },
    icon: "FileText",
    brief:
      "adds a file opener that renders CSV files as sortable, filterable tables",
  },
  {
    id: "cli-command",
    label: "CLI command",
    ru: {
      label: "Команда CLI",
      description:
        "Разворачивай текущую ветку на тестовом сервере и проверяй результат.",
    },
    icon: "Terminal",
    brief:
      "adds a Pult CLI command that deploys the current branch to staging and reports status",
  },
  {
    id: "background-service",
    label: "Background service",
    ru: {
      label: "Фоновая служба",
      description: "Получай сообщения о сбоях в тредах через webhook Slack.",
    },
    icon: "Zap",
    brief:
      "adds a background service that posts thread failures to a Slack webhook",
  },
  {
    id: "prompt-mentions",
    label: "Prompt mentions",
    ru: {
      label: "Упоминания в запросах",
      description: "Ищи задачи Linear через @ в поле ввода.",
    },
    icon: "MessageCirclePlus",
    brief: "connects Linear issues to the prompt box as searchable @-mentions",
  },
];

const COMPOSER_REQUEST_NONCE_KEY = "__pultBrowseComposerRequestNonce";
export function nextComposerRequestNonce(): number {
  const holder = globalThis as typeof globalThis & {
    [COMPOSER_REQUEST_NONCE_KEY]?: number;
  };
  const next = (holder[COMPOSER_REQUEST_NONCE_KEY] ?? 0) + 1;
  holder[COMPOSER_REQUEST_NONCE_KEY] = next;
  return next;
}
