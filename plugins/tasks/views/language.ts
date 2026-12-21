import { experimental_useUiPreference } from "@pult/plugin-sdk/app";
import type { Task } from "../shared/contract.js";
import {
  DUE_DATE_PRESETS,
  formatDueDate,
  PRIORITY_LABELS,
  SORT_LABELS,
  STATUS_LABELS,
} from "./list/lib.js";

const english = {
  russian: false,
  statuses: STATUS_LABELS,
  priorities: PRIORITY_LABELS,
  sorts: SORT_LABELS,
  dates: DUE_DATE_PRESETS,
  formatDate: (date: string) => formatDueDate(date),
  openTask: (task: Task) => `Open ${task.key}: ${task.title}`,
  title: "Task title",
  description: "Task description",
  newTask: "New task",
  labels: "Labels",
  project: "Project",
  status: "Status",
  priority: "Priority",
  dueDate: "Due date",
  retry: "Retry",
};

const russian: typeof english = {
  russian: true,
  statuses: {
    backlog: "Бэклог",
    todo: "К выполнению",
    in_progress: "В работе",
    in_review: "На проверке",
    done: "Готово",
    canceled: "Отменено",
  },
  priorities: {
    urgent: "Срочный",
    high: "Высокий",
    medium: "Средний",
    low: "Низкий",
    none: "Без приоритета",
  },
  sorts: { manual: "Вручную", priority: "Приоритет", due: "Срок" },
  formatDate: (date) => formatDueDate(date, undefined, "ru-RU"),
  dates: [
    ["Сегодня", 0],
    ["Завтра", 1],
    ["Через неделю", 7],
  ],
  openTask: (task) => `Открыть ${task.key}: ${task.title}`,
  title: "Название задачи",
  description: "Описание задачи",
  newTask: "Новая задача",
  labels: "Метки",
  project: "Проект",
  status: "Статус",
  priority: "Приоритет",
  dueDate: "Срок",
  retry: "Повторить",
};

export function useTaskLanguage() {
  return experimental_useUiPreference("appearance.language") === "ru"
    ? russian
    : english;
}
