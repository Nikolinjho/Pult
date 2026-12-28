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
  close(id: string): void;
}

function systemLanguage(): Language {
  return app.getLocale().startsWith("ru") ? "ru" : "en";
}

export function createLoginNotifications(options: {
  language: () => Promise<Language>;
  openSection: () => void;
}): LoginNotifications {
  const active = new Map<string, { notification: Notification | null }>();

  return {
    async show(stop) {
      if (!Notification.isSupported()) return;
      const entry: { notification: Notification | null } = {
        notification: null,
      };
      active.set(stop.id, entry);
      const language = await options.language().catch(systemLanguage);
      if (active.get(stop.id) !== entry) return;
      const site = new URL(stop.origin).host;
      const reason = REASONS[language][stop.reason];
      const notification = new Notification({
        title: language === "ru" ? `${site}: нужен ты` : `${site} needs you`,
        body:
          language === "ru"
            ? `${reason} Автовход для сайта остановлен.`
            : `${reason} Automatic sign-in is stopped for this site.`,
      });
      entry.notification = notification;
      const forget = () => {
        if (active.get(stop.id) === entry) active.delete(stop.id);
      };
      notification.once("click", () => {
        forget();
        options.openSection();
      });
      notification.once("close", forget);
      notification.once("failed", forget);
      notification.show();
    },
    close(id) {
      const entry = active.get(id);
      active.delete(id);
      entry?.notification?.close();
    },
  };
}
