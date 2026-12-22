import { useMemo } from "react";
import type { InterfaceLanguage } from "@pult/domain";
import {
  formatTimelineDecorationText,
  matchTimelineTitleLabel,
  renderTimelineTitlePhrase,
  TIMELINE_TITLE_COUNTS,
  type TimelineTitle,
  type TimelineTitleAction,
  type TimelineTitleCountId,
  type TimelineTitleDecoration,
  type TimelineTitleLabelOwner,
  type TimelineTitleLabelScope,
  type TimelineTitleLanguage,
  type TimelineTitleSegment,
} from "@pult/thread-view";
import { durationText } from "@/lib/duration-text";
import {
  fillTemplate,
  pluralLabel,
  translateRussian,
  useLanguage,
} from "@/lib/i18n";

type RussianForms = readonly [one: string, few: string, many: string];

export const RUSSIAN_TITLE_COUNTS: Readonly<
  Record<TimelineTitleCountId, RussianForms>
> = {
  commandsRan: [
    "Выполнена {count} команда",
    "Выполнено {count} команды",
    "Выполнено {count} команд",
  ],
  commandsRunning: [
    "Выполняется {count} команда",
    "Выполняются {count} команды",
    "Выполняется {count} команд",
  ],
  toolsRan: [
    "Вызван {count} инструмент",
    "Вызвано {count} инструмента",
    "Вызвано {count} инструментов",
  ],
  toolsRunning: [
    "Вызывается {count} инструмент",
    "Вызываются {count} инструмента",
    "Вызывается {count} инструментов",
  ],
  subagentsRan: [
    "Отработал {count} subagent",
    "Отработали {count} subagent",
    "Отработало {count} subagent",
  ],
  subagentsRunning: [
    "Работает {count} subagent",
    "Работают {count} subagent",
    "Работает {count} subagent",
  ],
  pluginStepsRan: [
    "Выполнен {count} шаг плагина",
    "Выполнено {count} шага плагина",
    "Выполнено {count} шагов плагина",
  ],
  pluginStepsRunning: [
    "Выполняется {count} шаг плагина",
    "Выполняются {count} шага плагина",
    "Выполняется {count} шагов плагина",
  ],
  planUpdated: [
    "Обновлён план {count} раз",
    "Обновлён план {count} раза",
    "Обновлён план {count} раз",
  ],
  planUpdating: ["Обновляется план", "Обновляется план", "Обновляется план"],
  filesExplored: [
    "Изучен {count} файл",
    "Изучено {count} файла",
    "Изучено {count} файлов",
  ],
  filesExploring: [
    "Изучается {count} файл",
    "Изучаются {count} файла",
    "Изучается {count} файлов",
  ],
  searchesExplored: [
    "Выполнен {count} поиск",
    "Выполнено {count} поиска",
    "Выполнено {count} поисков",
  ],
  searchesExploring: [
    "Выполняется {count} поиск",
    "Выполняются {count} поиска",
    "Выполняется {count} поисков",
  ],
  listsExplored: [
    "Получен {count} список файлов",
    "Получено {count} списка файлов",
    "Получено {count} списков файлов",
  ],
  listsExploring: [
    "Читается {count} список файлов",
    "Читаются {count} списка файлов",
    "Читается {count} списков файлов",
  ],
  searchQueriesResearched: [
    "Выполнен {count} поисковый запрос",
    "Выполнено {count} поисковых запроса",
    "Выполнено {count} поисковых запросов",
  ],
  searchQueriesResearching: [
    "Выполняется {count} поисковый запрос",
    "Выполняются {count} поисковых запроса",
    "Выполняется {count} поисковых запросов",
  ],
  webPagesResearched: [
    "Изучена {count} веб-страница",
    "Изучено {count} веб-страницы",
    "Изучено {count} веб-страниц",
  ],
  webPagesResearching: [
    "Изучается {count} веб-страница",
    "Изучаются {count} веб-страницы",
    "Изучается {count} веб-страниц",
  ],
  imagesViewed: [
    "Просмотрено {count} изображение",
    "Просмотрено {count} изображения",
    "Просмотрено {count} изображений",
  ],
  imagesViewing: [
    "Открывается {count} изображение",
    "Открываются {count} изображения",
    "Открывается {count} изображений",
  ],
  imagesGenerated: [
    "Создано {count} изображение",
    "Создано {count} изображения",
    "Создано {count} изображений",
  ],
  imagesGenerating: [
    "Создаётся {count} изображение",
    "Создаются {count} изображения",
    "Создаётся {count} изображений",
  ],
  filesCreated: [
    "Создан {count} файл",
    "Создано {count} файла",
    "Создано {count} файлов",
  ],
  filesCreating: [
    "Создаётся {count} файл",
    "Создаются {count} файла",
    "Создаётся {count} файлов",
  ],
  filesDeleted: [
    "Удалён {count} файл",
    "Удалено {count} файла",
    "Удалено {count} файлов",
  ],
  filesDeleting: [
    "Удаляется {count} файл",
    "Удаляются {count} файла",
    "Удаляется {count} файлов",
  ],
  filesEdited: [
    "Изменён {count} файл",
    "Изменено {count} файла",
    "Изменено {count} файлов",
  ],
  filesEditing: [
    "Изменяется {count} файл",
    "Изменяются {count} файла",
    "Изменяется {count} файлов",
  ],
  filesRenamed: [
    "Переименован {count} файл",
    "Переименовано {count} файла",
    "Переименовано {count} файлов",
  ],
  filesRenaming: [
    "Переименовывается {count} файл",
    "Переименовываются {count} файла",
    "Переименовывается {count} файлов",
  ],
  commandsDenied: [
    "Отклонена {count} команда",
    "Отклонено {count} команды",
    "Отклонено {count} команд",
  ],
  fileChangesDenied: [
    "Отклонена {count} правка",
    "Отклонено {count} правки",
    "Отклонено {count} правок",
  ],
  toolsDenied: [
    "Отклонён {count} инструмент",
    "Отклонено {count} инструмента",
    "Отклонено {count} инструментов",
  ],
  commandsWaiting: [
    "Ждёт подтверждения {count} команда",
    "Ждут подтверждения {count} команды",
    "Ждут подтверждения {count} команд",
  ],
  fileChangesWaiting: [
    "Ждёт подтверждения {count} правка",
    "Ждут подтверждения {count} правки",
    "Ждут подтверждения {count} правок",
  ],
  toolsWaiting: [
    "Ждёт подтверждения {count} инструмент",
    "Ждут подтверждения {count} инструмента",
    "Ждут подтверждения {count} инструментов",
  ],
  worked: ["Работа завершена", "Работа завершена", "Работа завершена"],
  working: ["Работает", "Работает", "Работает"],
  hidden: [
    "Скрыт {count} вызов",
    "Скрыто {count} вызова",
    "Скрыто {count} вызовов",
  ],
  questions: ["{count} вопрос", "{count} вопроса", "{count} вопросов"],
};

export const RUSSIAN_TIMELINE_TITLE_LANGUAGE: TimelineTitleLanguage = {
  template: translateRussian,
  label: translateRussian,
  count: ({ id, count }) =>
    pluralLabel("ru", count, {
      en: TIMELINE_TITLE_COUNTS[id],
      ru: RUSSIAN_TITLE_COUNTS[id],
    }),
};

export function localizeTitleLabel(
  text: string,
  scope: TimelineTitleLabelScope,
  language: InterfaceLanguage,
  owner?: TimelineTitleLabelOwner,
): string {
  const match =
    language === "ru" ? matchTimelineTitleLabel(text, scope, owner) : null;
  return match === null
    ? text
    : fillTemplate(translateRussian(match.template), match.values);
}

const RUSSIAN_STATUS_LABELS = {
  error: "ошибка",
  interrupted: "прервано",
  denied: "отказано",
} as const;

type StatusDecoration = Extract<TimelineTitleDecoration, { kind: "status" }>;

export function titleStatusLabel(
  status: StatusDecoration["status"],
  language: InterfaceLanguage,
): string {
  return language === "ru" ? RUSSIAN_STATUS_LABELS[status] : status;
}

export function interruptedCountLabel(
  count: number,
  language: InterfaceLanguage,
): string {
  return language === "ru" ? `Прервано ${count}` : `${count} interrupted`;
}

function decorationText(decoration: TimelineTitleDecoration): string {
  switch (decoration.kind) {
    case "duration":
      return decoration.completedAt === null
        ? ""
        : `(${durationText(decoration.completedAt - decoration.startedAt, "ru")})`;
    case "status": {
      const status = titleStatusLabel(decoration.status, "ru");
      return decoration.durationMs === null
        ? `(${status})`
        : `(${durationText(decoration.durationMs, "ru")}, ${status})`;
    }
    case "summary-status": {
      const parts = [
        ...(decoration.errorCount > 0
          ? [
              pluralLabel("ru", decoration.errorCount, {
                en: ["{count} error", "{count} errors"],
                ru: ["{count} ошибка", "{count} ошибки", "{count} ошибок"],
              }),
            ]
          : []),
        ...(decoration.interruptedCount > 0
          ? [`прервано ${decoration.interruptedCount}`]
          : []),
      ];
      return parts.length === 0 ? "" : `(${parts.join(", ")})`;
    }
    case "diff-stats":
    case "badge":
      return formatTimelineDecorationText(decoration);
  }
}

export function localizeTimelineTitle(
  title: TimelineTitle,
  language: InterfaceLanguage,
): TimelineTitle {
  if (language !== "ru") return title;
  const segments = renderTimelineTitlePhrase(
    title.phrase,
    RUSSIAN_TIMELINE_TITLE_LANGUAGE,
  );
  return {
    ...title,
    segments,
    plain: [
      ...segments.map((segment) => segment.plainText ?? segment.text),
      ...title.decorations.map(decorationText),
    ]
      .filter((text) => text.length > 0)
      .join(" "),
  };
}

export function segmentsTimelineTitle(
  segments: TimelineTitleSegment[],
  action: TimelineTitleAction | null = null,
): TimelineTitle {
  return {
    action,
    decorations: [],
    phrase: { kind: "segments", segments },
    plain: segments
      .map((segment) => segment.plainText ?? segment.text)
      .join(" "),
    segments,
    tone: "default",
  };
}

export function useLocalizedTimelineTitle(title: TimelineTitle): TimelineTitle {
  const language = useLanguage();
  return useMemo(
    () => localizeTimelineTitle(title, language),
    [title, language],
  );
}
