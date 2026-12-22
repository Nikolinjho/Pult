import { createContext, useContext, type ReactNode } from "react";
import { experimental_useUiPreference } from "@pult/plugin-sdk/app";

const russian: Readonly<Record<string, string>> = {
  "Fix flaky login test": "Исправить сбой теста входа",
  "Add dark mode toggle": "Добавить переключатель темы",
  "Explain the billing service": "Как устроена оплата",
  Threads: "Треды",
  Pinned: "Закреплённые",
  "Detach and pin": "Отделить и закрепить",
  "Enter to detach and pin": "Enter – отделить и закрепить",
  "Failed to detach the thread.": "Не удалось отделить тред.",
  "Thread detached, but pinning failed.":
    "Тред отделён от родителя. Закрепить его не удалось.",
  Projects: "Проекты",
  Machines: "Компьютеры",
  "No machine": "Без компьютера",
  Archived: "Архив",
  Snoozed: "Отложенные",
  "Needs you": "Нужен ответ",
  Working: "В работе",
  Idle: "В простое",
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
  "Thread row preview": "Предпросмотр строк тредов",
  "Provider icon": "Значок provider",
  "The agent's icon before the title.": "Значок агента перед названием.",
  Branch: "Ветка",
  "The thread's git branch.": "Ветка Git, в которой работает агент.",
  "Updated time": "Время обновления",
  "How long ago the thread changed.":
    "Сколько времени прошло с последнего изменения.",
  "Diff size": "Размер изменений",
  "Lines added and removed in the workspace, from the Git plugin.":
    "Количество добавленных и удалённых строк по данным плагина Git.",
  "Pull request": "Pull request",
  "Pull request number and checks, plus other plugins' row details.":
    "Номер pull request, статусы проверок и данные других плагинов.",
  "Metadata position": "Положение сведений",
  "Below the title": "Под названием",
  "Inline, at the right": "В строке справа",
  Organize: "Группировка",
  "Sort by": "Сортировка",
  Filter: "Фильтр",
  "Send status": "Статус отправки",
  All: "Все",
  Queued: "В очереди",
  "Send failed": "Ошибка отправки",
  "Clear filter": "Сбросить фильтр",
  "No matching threads": "Нет подходящих тредов",
  Subthread: "Дочерний тред",
  "Waiting for host": "Ожидание хоста",
  Active: "Активные",
  "Empty projects": "Пустые проекты",
  "Keep at least one filter selected": "Оставь хотя бы один фильтр",
  Sections: "Разделы",
  Groups: "Группы",
  Rows: "Строки",
  "By environment": "По environment",
  "By read status": "По статусу прочтения",
  "Provider icons": "Значки providers",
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
  "New thread in {section}": "Новый тред в разделе «{section}»",
  "Section name cannot be empty.": "Введи название раздела.",
  "Create a section for threads.": "Создай раздел для тредов.",
  "Section name": "Название раздела",
  "Create section": "Создать раздел",
  "Project settings": "Настройки проекта",
  "{project} actions": "Действия с проектом «{project}»",
  "New thread in environment": "Новый тред в environment",
  "Environment actions": "Действия с environment",
  Archive: "В архив",
  "Environment name": "Название environment",
  "Project name": "Название проекта",
  "Failed to remove project.": "Не удалось удалить проект.",
  "The project and its threads are removed from Pult. This cannot be undone.":
    "Проект и его треды будут удалены из Pult. Это действие нельзя отменить.",
  "Remove project": "Удалить проект",
  "Remove {name}?": "Удалить проект «{name}»?",
  "Expand {name} threads": "Развернуть треды «{name}»",
  "Collapse {name} threads": "Свернуть треды «{name}»",
  "Section name already exists.": "Раздел с таким названием уже есть.",
  "Failed to create section.": "Не удалось создать раздел.",
  "Failed to remove section.": "Не удалось удалить раздел.",
  "Loading sidebar navigation": "Загрузка боковой панели",
  "Machine name": "Название компьютера",
  "Failed to reorder pinned thread.":
    "Не удалось переместить закреплённый тред.",
  "{label} — contains a thread open in split":
    "{label} — тред открыт в соседней панели",
  "Move {label}": "Переместить «{label}»",
  "Space to start, arrow keys to move, Enter to drop, Escape to cancel":
    "Пробел — начать, стрелки — переместить, Enter — завершить, Escape — отменить",
  "Expand {label} section": "Развернуть раздел «{label}»",
  "Collapse {label} section": "Свернуть раздел «{label}»",
  "{label} section": "{label}",
  "Hide from sidebar": "Скрыть из боковой панели",
  "Add to sidebar": "Добавить в боковую панель",
  More: "Ещё",
  Back: "Назад",
  "New thread": "Новый тред",
  "Add to list": "Добавить в список",
  "{label} options": "Параметры «{label}»",
  "Customize list": "Настроить список",
  "Hide from list": "Скрыть из списка",
  "More {label}": "Ещё — {label}",
  "Hidden {label}": "Скрытые — {label}",
  "Row actions": "Действия в строке",
  Done: "Готово",
  Hide: "Скрыть",
  Empty: "Пусто",
  "Row action": "Действие в строке",
  "Selected threads": "Выбранные треды",
  "Done selecting": "Завершить выбор",
  "Click threads to select them. Shift-click selects a range.":
    "Нажми на тред для выбора. Удерживай Shift, чтобы выбрать диапазон.",
  "Clear selection": "Снять выделение",
  "Thread actions": "Действия с тредом",
  "In another project": "В другом проекте",
  "Thread name": "Название треда",
  "Customize actions": "Настроить действия",
  Deselect: "Снять выделение с треда",
  Select: "Выбрать тред",
  "Archived thread": "Тред в архиве",
  "Unread thread": "Непрочитанный тред",
  "In project {project}": "В проекте «{project}»",
  "Open {name} (unsubmitted draft)": "Открыть «{name}» (есть черновик)",
  "Open {name}": "Открыть «{name}»",
  "open in split": "открыт в соседней панели",
  "Snoozed until": "Отложен до",
};

export const QUEUE_FILTER_LABELS = {
  all: "All",
  waiting: "Queued",
  failed: "Send failed",
} as const;

function translateRussian(text: string) {
  return Object.hasOwn(russian, text) ? russian[text] : text;
}

const english = (text: string) => text;
const LanguageContext = createContext<"en" | "ru">("en");

export function ThreadListLanguage({ children }: { children: ReactNode }) {
  const language = experimental_useUiPreference("appearance.language");
  return (
    <LanguageContext.Provider value={language}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useThreadListLanguage() {
  return useContext(LanguageContext);
}

export function useTranslate() {
  return useThreadListLanguage() === "ru" ? translateRussian : english;
}
