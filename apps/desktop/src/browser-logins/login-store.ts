import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { KeychainStore } from "./keychain.js";

const KEYCHAIN_SERVICE = "Pult Browser Login";

const loginStatusSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("never") }),
  z.object({ state: z.literal("signed-in"), at: z.number() }),
  z.object({
    state: z.literal("needs-user"),
    at: z.number(),
    reason: z.enum([
      "rejected",
      "no-form",
      "extra-step",
      "timeout",
      "repeated",
      "keychain",
    ]),
  }),
]);

const browserLoginSchema = z.object({
  id: z.string().min(1),
  origin: z.string().min(1),
  loginUrl: z.string().min(1),
  allowHttp: z.boolean(),
  enabled: z.boolean(),
  status: loginStatusSchema,
});

const loginFileSchema = z.object({
  version: z.literal(1),
  persistSessions: z.boolean().default(true),
  logins: z.array(browserLoginSchema),
  notOffered: z.array(z.string()).default([]),
});

const credentialsSchema = z.object({
  username: z.string(),
  password: z.string(),
});

type LoginFile = z.infer<typeof loginFileSchema>;
export type LoginStatus = z.infer<typeof loginStatusSchema>;
export type NeedsUserReason = Extract<
  LoginStatus,
  { state: "needs-user" }
>["reason"];
export type BrowserLogin = z.infer<typeof browserLoginSchema>;

export interface SaveLoginInput {
  loginUrl: string;
  allowHttp: boolean;
  username: string;
  password: string;
}

export interface ExpectedLogin {
  revision: number;
  status?: LoginStatus;
}

export interface LoginStore {
  list(): BrowserLogin[];
  findByOrigin(origin: string): BrowserLogin | null;
  save(input: SaveLoginInput): Promise<BrowserLogin>;
  credentials(
    id: string,
  ): Promise<{ username: string; password: string } | null>;
  setEnabled(id: string, enabled: boolean): Promise<void>;
  revision(id: string): number | null;
  setStatus(
    id: string,
    status: LoginStatus,
    expected?: ExpectedLogin,
  ): Promise<void>;
  remove(id: string): Promise<void>;
  persistSessions(): boolean;
  setPersistSessions(enabled: boolean): Promise<void>;
  isOffered(origin: string): boolean;
  stopOffering(origin: string): Promise<void>;
  subscribe(listener: () => void): () => void;
}

function parseLoginUrl(loginUrl: string, allowHttp: boolean): URL {
  const url = URL.parse(loginUrl);
  if (!url) throw new Error("Invalid sign-in address");
  if (url.username || url.password)
    throw new Error("The sign-in address must not contain credentials");
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:"))
    throw new Error("The sign-in address must use HTTPS");
  return url;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function readLoginFile(
  file: string,
  log: (message: string) => void,
): Promise<LoginFile> {
  const empty: LoginFile = {
    version: 1,
    persistSessions: true,
    logins: [],
    notOffered: [],
  };
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return empty;
    throw error;
  }
  const parsed = loginFileSchema.safeParse(parseJson(text));
  if (parsed.success) return parsed.data;
  await rename(file, `${file}.broken`);
  log("Saved sign-in list was damaged and has been set aside");
  return empty;
}

async function writeLoginFile(file: string, data: LoginFile): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temporaryFile = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryFile, `${JSON.stringify(data, null, 2)}\n`, {
      mode: 0o600,
    });
    await rename(temporaryFile, file);
  } finally {
    await rm(temporaryFile, { force: true });
  }
}

export async function createLoginStore(options: {
  file: string;
  keychain: KeychainStore;
  log: (message: string) => void;
}): Promise<LoginStore> {
  const { file, keychain, log } = options;
  let state = await readLoginFile(file, log);
  const listeners = new Set<() => void>();
  const revisions = new Map<string, number>();
  let queue: Promise<unknown> = Promise.resolve();

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  }

  function publish(next: LoginFile): void {
    state = next;
    for (const listener of listeners) listener();
  }

  async function commit(next: LoginFile): Promise<void> {
    await writeLoginFile(file, next);
    publish(next);
  }

  async function commitStop(next: LoginFile): Promise<void> {
    try {
      publish(next);
    } finally {
      await writeLoginFile(file, next);
    }
  }

  function revision(id: string): number | null {
    if (!state.logins.some((login) => login.id === id)) return null;
    return revisions.get(id) ?? 0;
  }

  function update(
    id: string,
    change: Partial<Pick<BrowserLogin, "enabled" | "status">>,
    expected?: ExpectedLogin,
  ): Promise<void> {
    return enqueue(async () => {
      const current = state.logins.find((login) => login.id === id);
      if (!current) return;
      if (expected && expected.revision !== revision(id)) return;
      if (
        expected?.status &&
        !isDeepStrictEqual(expected.status, current.status)
      )
        return;
      const next = {
        ...state,
        logins: state.logins.map((login) =>
          login.id === id ? { ...login, ...change } : login,
        ),
      };
      if (change.status?.state === "needs-user") await commitStop(next);
      else await commit(next);
    });
  }

  return {
    list: () => structuredClone(state.logins),
    findByOrigin: (origin) =>
      structuredClone(
        state.logins.find((login) => login.origin === origin) ?? null,
      ),
    async save(input) {
      const url = parseLoginUrl(input.loginUrl, input.allowHttp);
      const secret = JSON.stringify({
        username: input.username,
        password: input.password,
      });
      return enqueue(async () => {
        const existing = state.logins.find(
          (login) => login.origin === url.origin,
        );
        const login: BrowserLogin = {
          id: existing?.id ?? randomUUID(),
          origin: url.origin,
          loginUrl: url.href,
          allowHttp: input.allowHttp,
          enabled: existing?.enabled ?? true,
          status: { state: "never" },
        };
        const next = {
          ...state,
          logins: existing
            ? state.logins.map((entry) => (entry === existing ? login : entry))
            : [...state.logins, login],
          notOffered: state.notOffered.filter((site) => site !== url.origin),
        };
        try {
          await keychain.write(KEYCHAIN_SERVICE, login.id, secret);
          await writeLoginFile(file, next);
        } catch (error) {
          if (!existing)
            await keychain
              .remove(KEYCHAIN_SERVICE, login.id)
              .catch(() => log("Could not remove an unused Keychain item"));
          throw error;
        }
        revisions.set(login.id, (revisions.get(login.id) ?? 0) + 1);
        publish(next);
        return structuredClone(login);
      });
    },
    async credentials(id) {
      if (!state.logins.some((login) => login.id === id)) return null;
      const secret = await keychain.read(KEYCHAIN_SERVICE, id);
      if (secret === null) return null;
      const parsed = credentialsSchema.safeParse(parseJson(secret));
      if (parsed.success) return parsed.data;
      log("Saved sign-in credentials are damaged");
      return null;
    },
    setEnabled: (id, enabled) => update(id, { enabled }),
    revision,
    setStatus: (id, status, expected) => update(id, { status }, expected),
    remove: (id) =>
      enqueue(async () => {
        if (!state.logins.some((login) => login.id === id)) return;
        await keychain.remove(KEYCHAIN_SERVICE, id);
        await commit({
          ...state,
          logins: state.logins.filter((login) => login.id !== id),
        });
      }),
    persistSessions: () => state.persistSessions,
    setPersistSessions: (enabled) =>
      enqueue(() => commit({ ...state, persistSessions: enabled })),
    isOffered: (origin) => !state.notOffered.includes(origin),
    stopOffering: (origin) =>
      enqueue(async () => {
        if (state.notOffered.includes(origin)) return;
        await commit({ ...state, notOffered: [...state.notOffered, origin] });
      }),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
