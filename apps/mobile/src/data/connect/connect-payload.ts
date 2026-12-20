import {
  deriveConnectBaseUrl,
  parseMobilePairingPayload,
  serverUrlForHandle,
} from "@pult/connect-client";
import type { InterfaceLanguage } from "@pult/domain";

export const CONNECT_APEX_URL_PLACEHOLDER = "https://relay.example.com";

export interface ConnectPairingInput {
  code: string;
  serverUrl: string | null;
  apexUrl: string | null;
  expiresAt: number | null;
}

const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{3,63}$/u;

function normalizeConnectCode(raw: string): string {
  return raw.trim().toUpperCase();
}

function isValidConnectCode(code: string): boolean {
  return CODE_PATTERN.test(code);
}

export function httpOrigin(value: unknown): string | null {
  if (typeof value !== "string" || !/^https?:\/\//iu.test(value.trim()))
    return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

function epochMs(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function fromRecord(
  record: Record<string, unknown>,
): ConnectPairingInput | null {
  if (typeof record.code !== "string") return null;
  const code = normalizeConnectCode(record.code);
  if (!isValidConnectCode(code)) return null;
  const serverUrl = httpOrigin(record.serverUrl);
  const apex = record.apex ?? record.apexUrl;
  const apexUrl = httpOrigin(apex);
  if (record.serverUrl != null && !serverUrl) return null;
  if (apex != null && !apexUrl) return null;
  return { code, serverUrl, apexUrl, expiresAt: epochMs(record.expiresAt) };
}

export function parseConnectPairingPayload(
  raw: string,
): ConnectPairingInput | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.startsWith("{")) {
    const shared = parseMobilePairingPayload(trimmed);
    if (shared) return fromRecord({ ...shared });
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed !== "object" || parsed === null) return null;
      return fromRecord(parsed as Record<string, unknown>);
    } catch {
      return null;
    }
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return null;
    }
    const params = url.searchParams;
    const code = params.get("code");
    if (code === null) return null;
    return fromRecord({
      code,
      serverUrl: params.get("serverUrl") ?? params.get("server") ?? undefined,
      apex: params.get("apex") ?? params.get("apexUrl") ?? undefined,
      expiresAt: params.get("expiresAt") ?? undefined,
    });
  }
  const code = normalizeConnectCode(trimmed);
  return isValidConnectCode(code)
    ? { code, serverUrl: null, apexUrl: null, expiresAt: null }
    : null;
}

export function scannedEnrollmentInput(
  scan: ConnectPairingInput,
  form: Pick<EnrollmentTargetInput, "server" | "apexUrl">,
): EnrollmentTargetInput {
  return {
    code: scan.code,
    server: scan.serverUrl ?? form.server,
    apexUrl: scan.apexUrl ?? (scan.serverUrl ? "" : form.apexUrl),
  };
}

export interface EnrollmentTargetInput {
  code: string;
  server: string;
  apexUrl: string;
}

export type EnrollmentTarget =
  | {
      ok: true;
      code: string;
      apexUrl: string;
      serverUrl: string | null;
    }
  | { ok: false; field: "code" | "server" | "apexUrl"; message: string };

export function resolveEnrollmentTarget(
  input: EnrollmentTargetInput,
  language: InterfaceLanguage = "en",
): EnrollmentTarget {
  const ru = language === "ru";
  const code = normalizeConnectCode(input.code);
  if (code.length === 0) {
    return {
      ok: false,
      field: "code",
      message: ru ? "Введите код привязки." : "Enter the pairing code.",
    };
  }
  if (!isValidConnectCode(code)) {
    return {
      ok: false,
      field: "code",
      message: ru
        ? "Код состоит из латинских букв, цифр и дефисов."
        : "That does not look like a pairing code (letters, digits, dashes).",
    };
  }
  const explicitApex = input.apexUrl.trim();
  let apexUrl: string | null = null;
  if (explicitApex.length > 0) {
    apexUrl = httpOrigin(explicitApex);
    if (apexUrl === null) {
      return {
        ok: false,
        field: "apexUrl",
        message: ru
          ? "Адрес ретранслятора должен начинаться с http:// или https://."
          : "The relay address must be an http(s) URL.",
      };
    }
  }
  const server = input.server.trim();
  let serverUrl: string | null = null;
  if (server.length > 0) {
    if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(server)) {
      serverUrl = httpOrigin(server);
      if (serverUrl === null) {
        return {
          ok: false,
          field: "server",
          message: ru
            ? "Укажите имя сервера или адрес с http:// или https://."
            : "The server must be a handle or an http(s) URL.",
        };
      }
      apexUrl ??= deriveConnectBaseUrl(serverUrl);
    } else if (/^[a-z0-9-]+$/iu.test(server)) {
      if (apexUrl === null) {
        return {
          ok: false,
          field: "apexUrl",
          message: ru
            ? "Для привязки по имени сервера укажите адрес ретранслятора."
            : "Enter the relay address to pair by handle.",
        };
      }
      serverUrl = serverUrlForHandle(apexUrl, server.toLowerCase());
    } else {
      return {
        ok: false,
        field: "server",
        message: ru
          ? "Укажите имя или адрес сервера."
          : "Enter the server's handle (like bee) or its URL.",
      };
    }
  }
  if (apexUrl === null) {
    return {
      ok: false,
      field: "apexUrl",
      message: ru ? "Введите адрес ретранслятора." : "Enter the relay address.",
    };
  }
  return {
    ok: true,
    code,
    apexUrl,
    serverUrl,
  };
}
