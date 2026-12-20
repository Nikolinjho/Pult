import type { InterfaceLanguage } from "@pult/domain";
import type { AddressChange } from "@/data/connect";

const messages = {
  ru: {
    server: "В QR-коде указан другой сервер для этого профиля.",
    relay: "В QR-коде указан другой ретранслятор для этого профиля.",
    both: "В QR-коде указаны другой сервер и другой ретранслятор для этого профиля.",
    form: "Проверьте адреса перед повторным подключением.",
    response:
      "Ретранслятор вернул другой адрес сервера. Код уже использован. Сохранить новый адрес в этом профиле?",
  },
  en: {
    server: "The QR code lists a different server for this profile.",
    relay: "The QR code lists a different relay for this profile.",
    both: "The QR code lists a different server and relay for this profile.",
    form: "Check the addresses before pairing again.",
    response:
      "The relay returned a different server. The code has been used. Save the new address for this profile?",
  },
};

export function describeAddressChange(
  { saved, proposed, source }: AddressChange,
  language: InterfaceLanguage,
) {
  const ru = language === "ru";
  const serverChanged = saved.serverUrl !== proposed.serverUrl;
  const relayChanged = saved.apexUrl !== proposed.apexUrl;
  const both = serverChanged && relayChanged;
  const qr = source === "qr";
  const changed = both ? "both" : serverChanged ? "server" : "relay";
  const message =
    messages[language][qr ? changed : source === "form" ? "form" : "response"];
  const rows: { label: string; value: string }[] = [];
  if (serverChanged) {
    rows.push(
      {
        label: ru ? "Сохранённый сервер" : "Saved server",
        value: saved.serverUrl,
      },
      {
        label: qr
          ? ru
            ? "Сервер из QR-кода"
            : "Server from QR code"
          : ru
            ? "Новый сервер"
            : "New server",
        value: proposed.serverUrl,
      },
    );
  }
  if (relayChanged) {
    rows.push(
      {
        label: ru ? "Сохранённый ретранслятор" : "Saved relay",
        value: saved.apexUrl,
      },
      {
        label: qr
          ? ru
            ? "Ретранслятор из QR-кода"
            : "Relay from QR code"
          : ru
            ? "Новый ретранслятор"
            : "New relay",
        value: proposed.apexUrl,
      },
    );
  }
  return {
    rows,
    message,
    title: both
      ? ru
        ? "Адреса изменились"
        : "Addresses changed"
      : ru
        ? "Адрес изменился"
        : "Address changed",
    unchanged: both
      ? null
      : serverChanged
        ? ru
          ? "Ретранслятор тот же"
          : "Same relay"
        : ru
          ? "Сервер тот же"
          : "Same server",
    confirm: both
      ? ru
        ? "Подтвердить новые адреса"
        : "Confirm new addresses"
      : ru
        ? "Подтвердить новый адрес"
        : "Confirm new address",
    cancel: both
      ? ru
        ? "Оставить прежние"
        : "Keep current addresses"
      : ru
        ? "Оставить прежний"
        : "Keep current address",
  };
}
