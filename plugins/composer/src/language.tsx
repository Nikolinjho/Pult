import { createContext, useContext, type ReactNode } from "react";
import { experimental_useUiPreference } from "@pult/plugin-sdk/app";

const russian: Readonly<Record<string, string>> = {
  "While the agent works": "Пока агент работает",
  Queue: "В очередь",
  Steer: "Уточнить",
  Interrupt: "Прервать",
  "Send after the current turn ends.":
    "Отправить, когда агент закончит текущий шаг.",
  "Add to the current turn now.": "Передать уточнение агенту прямо сейчас.",
  "Stop the current turn and send this next.":
    "Остановить текущий шаг и отправить сообщение.",
  Default: "По умолчанию",
  Send: "Отправить",
  "Send options": "Варианты отправки",
  Skills: "Навыки",
  Plan: "План",
  Goal: "Цель",
  "Prompt actions": "Действия с сообщением",
  "Attach files": "Прикрепить файлы",
  "Start voice input": "Голосовой ввод",
  "The copied image could not be attached":
    "Не удалось прикрепить скопированное изображение",
  "Finish voice input first.": "Сначала заверши голосовой ввод.",
  "Submitting...": "Отправка…",
  "This composer can't submit right now.": "Сейчас нельзя отправить сообщение.",
  "Type a message first.": "Сначала введи сообщение.",
  "Ask anything. @ to mention files, folders, or sections":
    "Опиши задачу. Через @ можно добавить файл, папку или раздел",
  "Submit (Enter)": "Отправить (Enter)",
  "Uploading attachments...": "Загрузка вложений…",
  "Collapse prompt box": "Свернуть поле сообщения",
  Suggestions: "Подсказки",
  "Stop run": "Остановить выполнение",
  "Uploading {file}": "Загружается {file}",
  "Remove {file}": "Удалить {file}",
  "Mention {file}": "Упомянуть {file}",
  "Position {n} of {total}": "Позиция {n} из {total}",
  "Drag into the text or use the arrow keys. Enter inserts the mention. Esc cancels.":
    "Перетащи файл в текст или выбери место стрелками. Enter вставит упоминание. Esc отменит вставку.",
  Retry: "Повторить",
  Replace: "Заменить",
  "{file} uploaded": "Файл {file} загружен",
  "{file} removed from draft": "Файл {file} убран из черновика",
  Remove: "Убрать",
  of: "из",
  B: "Б",
  KB: "КБ",
  MB: "МБ",
  GB: "ГБ",
  Uploading: "Загрузка",
  "Attached image": "Прикреплённое изображение",
  "Attached media preview": "Просмотр вложения",
  parent: "родительский тред",
  "child thread": "дочерний тред",
  "same parent": "общий родитель",
  "same environment": "то же окружение",
  "same env": "то же окружение",
  "Thread storage": "Хранилище треда",
  Workspace: "Рабочая область",
  Project: "Проект",
  Section: "Раздел",
  Attachment: "Вложение",
  Attachments: "Вложения",
  "Untitled thread": "Тред без названия",
  "Close suggestions": "Закрыть подсказки",
  "Updating results": "Обновление результатов",
  "No matching mentions": "Совпадений нет",
  "Type to search mentions": "Начни вводить текст для поиска упоминаний",
  "Searching commands…": "Поиск команд…",
  "Searching mentions…": "Поиск упоминаний…",
  "Failed to load commands": "Не удалось загрузить команды",
  "Failed to load suggestions": "Не удалось загрузить подсказки",
};

const english = (text: string) => text;
const translateRussian = (text: string) =>
  Object.hasOwn(russian, text) ? russian[text] : text;
const LanguageContext = createContext<"en" | "ru">("en");

export function ComposerLanguage({ children }: { children: ReactNode }) {
  const language = experimental_useUiPreference("appearance.language");
  return (
    <LanguageContext.Provider value={language}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useComposerLanguage() {
  return useContext(LanguageContext);
}

export function useTranslate() {
  return useComposerLanguage() === "ru" ? translateRussian : english;
}
