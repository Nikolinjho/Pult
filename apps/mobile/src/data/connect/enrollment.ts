import {
  ConnectListError,
  ConnectMachineRedeemError,
  redeemMachineCredential,
  type ConnectCredential,
} from "@pult/connect-client";
import type { InterfaceLanguage } from "@pult/domain";
import {
  PROFILE_LABEL_MAX_LENGTH,
  type NewServerProfile,
} from "@/lib/profiles";
import { mapAuthError } from "@/lib/session";
import { httpOrigin } from "./connect-payload";

export interface EnrollmentFailure {
  code:
    | "invalid_code"
    | "expired"
    | "already_used"
    | "machine_limit"
    | "network"
    | "invalid_response"
    | "unauthorized"
    | "unknown";
  title: string;
  message: string;
}

function failureCode(error: unknown): EnrollmentFailure["code"] {
  if (error instanceof ConnectMachineRedeemError) return error.code;
  if (error instanceof ConnectListError) {
    return error.code === "not_paired" ? "unauthorized" : error.code;
  }
  return mapAuthError(error) === "network" ? "network" : "unknown";
}

export function describeEnrollmentError(
  error: unknown,
  language: InterfaceLanguage = "en",
): EnrollmentFailure {
  const code = failureCode(error);
  const ru = language === "ru";
  switch (code) {
    case "invalid_code":
      return {
        code,
        title: ru ? "Неверный код" : "Code not recognized",
        message: ru
          ? "Проверьте код привязки и адрес ретранслятора."
          : "Check the pairing code and the cloud relay address. Codes come from the cloud relay plugin on your Pult server.",
      };
    case "expired":
      return {
        code,
        title: ru ? "Срок действия кода истёк" : "Code expired",
        message: ru
          ? "Код действует десять минут. Создайте новый код на сервере и повторите попытку."
          : "Pairing codes last ten minutes. Generate a new one on the server and try again.",
      };
    case "already_used":
      return {
        code,
        title: ru ? "Код уже использован" : "Code already used",
        message: ru
          ? "Код действует один раз. Создайте новый код на сервере и повторите попытку."
          : "Each pairing code works once. Generate a new one on the server and try again.",
      };
    case "machine_limit":
      return {
        code,
        title: ru ? "Достигнут лимит устройств" : "Device limit reached",
        message: ru
          ? "Отключите ненужное устройство в панели ретранслятора и повторите попытку."
          : "This account already has the maximum number of paired devices. Revoke one you no longer use in the relay dashboard, then pair again.",
      };
    case "network":
      return {
        code,
        title: ru ? "Ретранслятор недоступен" : "Could not reach cloud relay",
        message: ru
          ? "Проверьте подключение к сети и повторите попытку."
          : "Check your connection and try again.",
      };
    case "invalid_response":
      return {
        code,
        title: ru
          ? "Некорректный ответ ретранслятора"
          : "Unexpected answer from cloud relay",
        message: ru
          ? "Проверьте адрес ретранслятора и повторите попытку."
          : "Check the relay address and try again.",
      };
    case "unauthorized":
      return {
        code,
        title: ru ? "Нет доступа" : "Device not authorized",
        message: ru
          ? "Создайте новый код на сервере и привяжите телефон заново."
          : "Cloud relay rejected this device's credential. Pair again with a fresh code.",
      };
    case "unknown":
      return {
        code,
        title: ru ? "Не удалось привязать телефон" : "Pairing failed",
        message: ru
          ? "Повторите попытку с новым кодом."
          : "Try again with a new pairing code.",
      };
  }
}

export interface RedeemedEnrollment {
  credential: ConnectCredential;
  profile: Extract<NewServerProfile, { mode: "connect" }>;
}

export async function redeemEnrollment(
  args: { apexUrl: string; code: string; deviceName: string; label?: string },
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<RedeemedEnrollment> {
  const redeemed = await redeemMachineCredential(
    {
      apexUrl: args.apexUrl,
      code: args.code,
      deviceName: args.deviceName,
      kind: "mobile",
    },
    fetchImpl,
  );
  const serverUrl = httpOrigin(redeemed.serverUrl);
  if (!serverUrl) {
    throw new ConnectMachineRedeemError(
      "invalid_response",
      "Invalid server URL",
    );
  }
  const credential = { ...redeemed, serverUrl };
  const label = (args.label?.trim() || credential.handle).slice(
    0,
    PROFILE_LABEL_MAX_LENGTH,
  );
  return {
    credential,
    profile: {
      mode: "connect",
      serverUrl: credential.serverUrl,
      handle: credential.handle,
      credential: credential.credential,
      label,
    },
  };
}

export function accountServerProfile(
  credential: ConnectCredential,
  server: { handle: string; name: string; url: string },
): Extract<NewServerProfile, { mode: "connect" }> {
  return {
    mode: "connect",
    serverUrl: server.url,
    handle: server.handle,
    credential: credential.credential,
    label: (server.name.trim() || server.handle).slice(
      0,
      PROFILE_LABEL_MAX_LENGTH,
    ),
  };
}
