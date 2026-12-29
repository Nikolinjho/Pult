import { app, Notification } from "electron";
import type { LoginStop } from "./login-settings.js";
import type { NeedsUserReason } from "./login-store.js";

type Language = "en" | "ru";

const REASONS: Record<Language, Record<NeedsUserReason, string>> = {
  en: {
    rejected: "The password was rejected.",
    "no-form": "The sign-in form was not found.",
    "extra-step": "The site asks for a code.",
    timeout: "Could not confirm the sign-in.",
    repeated: "The site asked to sign in again.",
    keychain: "Could not read the password from Keychain.",
  },
  ru: {
    rejected: "Пароль не подошёл.",
    "no-form": "Форма входа не найдена.",
    "extra-step": "Сайт просит код.",
    timeout: "Не удалось подтвердить вход.",
    repeated: "Сайт снова попросил войти.",
    keychain: "Не удалось прочитать пароль из Keychain.",
  },
};

export interface LoginNotifications {
  show(stop: LoginStop): Promise<void>;
  showCodeRequest(request: { id: string; loginUrl: string }): Promise<void>;
  close(id: string): void;
}

function systemLanguage(): Language {
  return app.getLocale().startsWith("ru") ? "ru" : "en";
}

export function createLoginNotifications(options: {
  language: () => Promise<Language>;
  openSection: () => void;
  openWindow: () => void;
}): LoginNotifications {
  const active = new Map<string, { notification: Notification | null }>();

  async function notify(
    id: string,
    text: (language: Language) => { title: string; body: string },
    onClick: () => void,
  ): Promise<void> {
    if (!Notification.isSupported()) return;
    const entry: { notification: Notification | null } = {
      notification: null,
    };
    active.set(id, entry);
    const language = await options.language().catch(systemLanguage);
    if (active.get(id) !== entry) return;
    const notification = new Notification(text(language));
    entry.notification = notification;
    const forget = () => {
      if (active.get(id) === entry) active.delete(id);
    };
    notification.once("click", () => {
      forget();
      onClick();
    });
    notification.once("close", forget);
    notification.once("failed", forget);
    notification.show();
  }

  return {
    show(stop) {
      const site = new URL(stop.origin).host;
      return notify(
        stop.id,
        (language) => {
          const reason = REASONS[language][stop.reason];
          return language === "ru"
            ? {
                title: `${site}: нужен ты`,
                body: `${reason} Автовход для сайта остановлен.`,
              }
            : {
                title: `${site} needs you`,
                body: `${reason} Automatic sign-in is stopped for this site.`,
              };
        },
        options.openSection,
      );
    },
    showCodeRequest(request) {
      const site = new URL(request.loginUrl).host;
      return notify(
        request.id,
        (language) =>
          language === "ru"
            ? {
                title: `${site}: нужен код`,
                body: "Введи код в окне Pult, и вход продолжится.",
              }
            : {
                title: `${site} asks for a code`,
                body: "Enter the code in the Pult window to finish signing in.",
              },
        options.openWindow,
      );
    },
    close(id) {
      const entry = active.get(id);
      active.delete(id);
      entry?.notification?.close();
    },
  };
}
