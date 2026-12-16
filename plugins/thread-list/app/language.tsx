import { createContext, useContext, type ReactNode } from "react";
import { experimental_useUiPreference } from "@pult/plugin-sdk/app";

const russian: Readonly<Record<string, string>> = {
  "Fix flaky login test": "Исправить нестабильный тест входа",
  "Add dark mode toggle": "Добавить переключатель темы",
  "Explain the billing service": "Как устроена оплата",
  Threads: "Треды",
  Pinned: "Закреплённые",
  Projects: "Проекты",
  Machines: "Компьютеры",
  "No machine": "Без компьютера",
  Archived: "Архив",
  Snoozed: "Отложенные",
  "Needs you": "Нужен ответ",
  Working: "В работе",
  "No threads": "Нет тредов",
  "Threads unavailable": "Треды недоступны",
  "Remove section?": "Удалить раздел?",
  "Threads in this section will move back to Threads.":
    "Треды из раздела вернутся в общий список.",
  "Remove section": "Удалить раздел",
  "Archived threads unavailable": "Архив тредов недоступен",
  "Loading archived threads…": "Загрузка архива…",
  "Load more archived threads": "Загрузить ещё треды из архива",
  "Retry loading": "Повторить загрузку",
  "Show more": "Показать ещё",
  "Loading…": "Загрузка…",
  "Provider icon": "Значок провайдера",
  "The agent's icon before the title.": "Значок агента перед названием.",
  Branch: "Ветка",
  "The thread's git branch.": "Ветка Git, в которой работает агент.",
  "Updated time": "Время обновления",
  "How long ago the thread changed.":
    "Сколько времени прошло с последнего изменения.",
  "Diff size": "Размер изменений",
  "Lines added and removed in the workspace, from the Git plugin.":
    "Количество добавленных и удалённых строк по данным плагина Git.",
  "Pull request": "Пул-реквест",
  "Pull request number and checks, plus other plugins' row details.":
    "Номер пул-реквеста, статусы проверок и данные других плагинов.",
  "Metadata position": "Положение сведений",
  "Below the title": "Под названием",
  "Inline, at the right": "В строке справа",
  Organize: "Группировка",
  "Sort by": "Сортировка",
  Filter: "Фильтр",
  Active: "Активные",
  "Empty projects": "Пустые проекты",
  "Keep at least one filter selected": "Оставь хотя бы один фильтр",
  Sections: "Разделы",
  Groups: "Группы",
  Rows: "Строки",
  "By environment": "По окружению",
  "By read status": "По статусу прочтения",
  "Provider icons": "Значки провайдеров",
  Metadata: "Сведения",
  "New section": "Новый раздел",
  "Select threads": "Выбрать треды",
  Rename: "Переименовать",
  Remove: "Удалить",
  "By project": "По проектам",
  "By machine": "По компьютерам",
  Custom: "Вручную",
  "Updated at": "По обновлению",
  "Created at": "По созданию",
  Alphabetical: "По алфавиту",
};

function translateRussian(text: string) {
  return Object.hasOwn(russian, text) ? russian[text] : text;
}

const english = (text: string) => text;
const LanguageContext = createContext(english);

export function ThreadListLanguage({ children }: { children: ReactNode }) {
  const language = experimental_useUiPreference("appearance.language");
  return (
    <LanguageContext.Provider
      value={language === "ru" ? translateRussian : english}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useTranslate() {
  return useContext(LanguageContext);
}
