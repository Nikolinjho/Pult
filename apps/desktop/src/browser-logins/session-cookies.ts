import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { KeychainError, type KeychainStore } from "./keychain.js";

const KEYCHAIN_SERVICE = "Pult Browser Sessions";
const KEYCHAIN_ACCOUNT = "session-key";
const CIPHER = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const SNAPSHOT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const WRITE_DELAY_MS = 2_000;

const snapshotFileSchema = z.object({
  version: z.literal(1),
  iv: z.string(),
  tag: z.string(),
  data: z.string(),
});

const savedCookieSchema = z.object({
  name: z.string(),
  value: z.string(),
  domain: z.string().min(1),
  hostOnly: z.boolean(),
  path: z.string(),
  secure: z.boolean(),
  httpOnly: z.boolean(),
  sameSite: z.enum(["unspecified", "no_restriction", "lax", "strict"]),
  partitionKey: z.unknown().optional(),
});

const snapshotSchema = z.object({
  savedAt: z.number(),
  cookies: z.array(savedCookieSchema),
});

type Snapshot = z.infer<typeof snapshotSchema>;
type SavedCookie = z.infer<typeof savedCookieSchema>;

export interface SessionCookieStore {
  restore(): Promise<{ restored: number; skipped: number }>;
  start(): void;
  flush(): Promise<void>;
  setEnabled(enabled: boolean): Promise<void>;
  dispose(): void;
}

function encryptSnapshot(key: Buffer, content: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(CIPHER, key, iv);
  const data = Buffer.concat([cipher.update(content, "utf8"), cipher.final()]);
  return JSON.stringify({
    version: 1,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  });
}

function decryptSnapshot(key: Buffer, text: string): Snapshot | null {
  try {
    const saved = snapshotFileSchema.parse(JSON.parse(text));
    const decipher = createDecipheriv(
      CIPHER,
      key,
      Buffer.from(saved.iv, "base64"),
      { authTagLength: TAG_BYTES },
    );
    decipher.setAuthTag(Buffer.from(saved.tag, "base64"));
    const content = Buffer.concat([
      decipher.update(Buffer.from(saved.data, "base64")),
      decipher.final(),
    ]);
    return snapshotSchema.parse(JSON.parse(content.toString("utf8")));
  } catch {
    return null;
  }
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function describeError(error: unknown): string {
  if (error instanceof KeychainError) return error.message;
  if (!(error instanceof Error)) return "unknown error";
  return "code" in error && typeof error.code === "string"
    ? error.code
    : error.name;
}

function cookieId(
  cookie: Pick<Electron.Cookie, "domain" | "path" | "name">,
): string {
  return JSON.stringify([cookie.domain, cookie.path, cookie.name]);
}

function cookieDetails(cookie: SavedCookie): Electron.CookiesSetDetails {
  const host = cookie.domain.replace(/^\./, "");
  return {
    url: `${cookie.secure ? "https" : "http"}://${host}/`,
    name: cookie.name,
    value: cookie.value,
    ...(cookie.hostOnly ? {} : { domain: cookie.domain }),
    path: cookie.path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite,
  };
}

export async function settleWithin(
  work: Promise<void>,
  timeoutMs: number,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      work,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function createSessionCookieStore(options: {
  cookies: Pick<Electron.Cookies, "get" | "set" | "on" | "off">;
  file: string;
  keychain: KeychainStore;
  enabled: boolean;
  now: () => number;
  log: (message: string) => void;
}): SessionCookieStore {
  const { cookies, file, keychain, now, log } = options;
  const temporaryFile = `${file}.tmp`;
  let enabled = options.enabled;
  let started = false;
  let savingBlocked = false;
  let cachedKey: Buffer | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  }

  async function readKey(): Promise<Buffer | null> {
    if (cachedKey) return cachedKey;
    const secret = await keychain.read(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT);
    if (secret === null) return null;
    const key = Buffer.from(secret, "base64");
    if (key.length !== KEY_BYTES)
      throw new KeychainError("The Keychain holds a damaged session key");
    cachedKey = key;
    return key;
  }

  async function createKey(): Promise<Buffer> {
    const key = randomBytes(KEY_BYTES);
    await keychain.write(
      KEYCHAIN_SERVICE,
      KEYCHAIN_ACCOUNT,
      key.toString("base64"),
    );
    cachedKey = key;
    return key;
  }

  async function readSnapshot(): Promise<Snapshot | null> {
    let text: string;
    try {
      text = await readFile(file, "utf8");
    } catch (error) {
      if (isMissingFile(error)) return null;
      throw error;
    }
    const key = await readKey();
    if (!key) {
      log("Saved browser sessions were ignored: their key is missing");
      return null;
    }
    const snapshot = decryptSnapshot(key, text);
    if (!snapshot) {
      log("Saved browser sessions were ignored: the snapshot is unreadable");
      return null;
    }
    if (now() - snapshot.savedAt > SNAPSHOT_MAX_AGE_MS) {
      log("Saved browser sessions were ignored: the snapshot is too old");
      return null;
    }
    return snapshot;
  }

  async function applySnapshot(
    snapshot: Snapshot,
  ): Promise<{ restored: number; skipped: number }> {
    let restored = 0;
    let skipped = 0;
    const known = new Set<string>();
    const noteChange = (_event: Electron.Event, cookie: Electron.Cookie) => {
      known.add(cookieId(cookie));
    };
    cookies.on("changed", noteChange);
    try {
      for (const cookie of await cookies.get({})) known.add(cookieId(cookie));
      for (const cookie of snapshot.cookies) {
        if (cookie.partitionKey !== undefined) {
          skipped += 1;
          continue;
        }
        if (known.has(cookieId(cookie))) continue;
        try {
          await cookies.set(cookieDetails(cookie));
          restored += 1;
        } catch {
          skipped += 1;
        }
      }
    } finally {
      cookies.off("changed", noteChange);
    }
    if (skipped > 0) log(`Browser session cookies not restored: ${skipped}`);
    return { restored, skipped };
  }

  async function removeSnapshot(): Promise<void> {
    await rm(temporaryFile, { force: true });
    await rm(file, { force: true });
  }

  async function save(): Promise<void> {
    if (!enabled || savingBlocked) return;
    try {
      const sessionCookies = await cookies.get({ session: true });
      if (sessionCookies.length === 0) {
        await removeSnapshot();
        return;
      }
      const key = (await readKey()) ?? (await createKey());
      const content = JSON.stringify({
        savedAt: now(),
        cookies: sessionCookies,
      });
      await mkdir(dirname(file), { recursive: true });
      await writeFile(temporaryFile, encryptSnapshot(key, content), {
        mode: 0o600,
      });
      await rename(temporaryFile, file);
    } catch (error) {
      if (error instanceof KeychainError) savingBlocked = true;
      log(`Browser sessions were not saved: ${describeError(error)}`);
    }
  }

  function cancelTimer(): void {
    if (timer) clearTimeout(timer);
    timer = null;
  }

  function scheduleSave(): void {
    if (!enabled || savingBlocked || timer) return;
    timer = setTimeout(() => {
      timer = null;
      void enqueue(save);
    }, WRITE_DELAY_MS);
  }

  function handleChange(_event: Electron.Event, cookie: Electron.Cookie): void {
    if (cookie.session !== false) scheduleSave();
  }

  return {
    restore: () =>
      enqueue(async () => {
        const nothing = { restored: 0, skipped: 0 };
        if (!enabled) return nothing;
        try {
          const snapshot = await readSnapshot();
          return snapshot ? await applySnapshot(snapshot) : nothing;
        } catch (error) {
          savingBlocked = true;
          log(`Browser sessions were not restored: ${describeError(error)}`);
          return nothing;
        }
      }),
    start() {
      if (started) return;
      started = true;
      cookies.on("changed", handleChange);
      scheduleSave();
    },
    async flush() {
      if (!started) return;
      cancelTimer();
      await enqueue(save);
    },
    async setEnabled(next) {
      if (enabled === next) return;
      enabled = next;
      if (next) {
        if (started) await enqueue(save);
        return;
      }
      cancelTimer();
      await enqueue(async () => {
        await removeSnapshot();
        savingBlocked = false;
      });
    },
    dispose() {
      cancelTimer();
      if (started) cookies.off("changed", handleChange);
      started = false;
    },
  };
}
