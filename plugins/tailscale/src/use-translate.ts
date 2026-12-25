import { experimental_useUiPreference } from "@pult/plugin-sdk/app";

const RUSSIAN: Record<string, string> = {
  "Connect phone": "Подключить телефон",
  "Connect another phone": "Подключить ещё один",
  "Creating the code…": "Создаём код…",
  "QR code that signs in your phone": "QR-код для входа с телефона",
  "Point the phone camera at the code to open Pult already signed in. The code works once and renews every 2 minutes. Don't show it to anyone: it gives full access to Pult.":
    "Наведи камеру телефона на код, и Pult откроется без пароля. Код действует один раз и обновляется каждые 2 минуты. Никому его не показывай: он даёт полный доступ к Pult.",
  "QR code to open Pult on your phone":
    "QR-код, чтобы открыть Pult на телефоне",
  "Connect your iPhone to the same tailnet before scanning.":
    "Перед сканированием подключи iPhone к тому же tailnet.",
  "Show the QR code": "Показать QR-код",
  "Show the tree": "Показать дерево",
  "Click the tree to show the QR code. Drag to turn it.":
    "Нажми на дерево, чтобы увидеть QR-код. Потяни, чтобы повернуть.",
  "Click the code to bring back the tree.":
    "Нажми на код, чтобы вернуть дерево.",
  "Tree season": "Сезон дерева",
  Spring: "Весна",
  Summer: "Лето",
  Autumn: "Осень",
  Winter: "Зима",
  Hide: "Скрыть",
  "Try again": "Повторить",
  "Couldn't create the code": "Не удалось создать код",
  "Phone connected": "Телефон подключён",
  "Remove access in Settings → Remote access.":
    "Отозвать доступ можно в разделе «Настройки → Удалённый доступ».",
  "Open Pult from any network, for a phone that can't join your tailnet. Every device must sign in: with a one-time QR code, or with a password and your approval on this machine.":
    "Открывай Pult из любой сети, даже если телефон не может войти в tailnet. Каждое устройство должно войти: по одноразовому QR-коду или по паролю с подтверждением на этом компьютере.",
};

export function useTranslate(): (text: string) => string {
  const russian = experimental_useUiPreference("appearance.language") === "ru";
  return (text) => (russian ? (RUSSIAN[text] ?? text) : text);
}
