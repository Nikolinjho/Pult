import type {
  PultBrowserCodeRequest,
  PultBrowserLoginInput,
  PultBrowserLoginKeychainItem,
  PultBrowserLoginSaveResult,
  PultBrowserLoginsState,
  PultBrowserSignInOnceResult,
} from "@pult/desktop-contract";
import { KeychainError } from "./keychain.js";
import type { KeychainItems } from "./keychain-items.js";
import type { LoginService, SignInResult } from "./login-service.js";
import type {
  LoginStore,
  NeedsUserReason,
  SaveLoginInput,
} from "./login-store.js";

export interface LoginStop {
  id: string;
  origin: string;
  reason: NeedsUserReason;
}

export interface LoginSettings {
  get(): PultBrowserLoginsState;
  findInKeychain(
    loginUrl: string,
  ): Promise<PultBrowserLoginKeychainItem | null>;
  save(input: PultBrowserLoginInput): Promise<PultBrowserLoginSaveResult>;
  signInOnce(
    input: PultBrowserLoginInput,
  ): Promise<PultBrowserSignInOnceResult>;
  stopOffering(loginUrl: string): Promise<void>;
  setEnabled(id: string, enabled: boolean): Promise<void>;
  remove(id: string): Promise<void>;
  retry(id: string): Promise<SignInResult>;
  signInManually(id: string): void;
  enterCode(requestId: string, code: string): void;
  cancelCode(requestId: string): Promise<void>;
  setPersistSessions(enabled: boolean): Promise<void>;
  dispose(): void;
}

function parseSiteUrl(loginUrl: string): URL | null {
  const url = URL.parse(loginUrl);
  return url &&
    !url.username &&
    !url.password &&
    ["http:", "https:"].includes(url.protocol)
    ? url
    : null;
}

export function createLoginSettings(options: {
  store: LoginStore;
  keychainItems: KeychainItems;
  service: Pick<
    LoginService,
    | "retry"
    | "signInOnce"
    | "beginManualSignIn"
    | "codeRequests"
    | "enterCode"
    | "cancelCode"
    | "isSigningIn"
    | "subscribe"
  >;
  setSessionsEnabled: (enabled: boolean) => Promise<void>;
  onChanged: (state: PultBrowserLoginsState) => void;
  onStopped: (stop: LoginStop) => void;
  onSettled: (id: string) => void;
  onCodeRequest: (request: PultBrowserCodeRequest) => void;
  onCodeSettled: (requestId: string) => void;
}): LoginSettings {
  const { store, service, keychainItems } = options;
  const usernames = new Map<
    string,
    { revision: number; username: string | null }
  >();
  let usernamesNeeded = false;
  const cancelledLoginIds = new Set<string>();
  let codeRequestIds = new Set<string>();
  let disposed = false;

  function stoppedIds(): Set<string> {
    return new Set(
      store
        .list()
        .filter((login) => login.status.state === "needs-user")
        .map((login) => login.id),
    );
  }

  let stopped = stoppedIds();

  function snapshot(): PultBrowserLoginsState {
    return {
      persistSessions: store.persistSessions(),
      logins: store.list().map((login) => ({
        ...login,
        username: usernames.get(login.id)?.username ?? null,
        signingIn: service.isSigningIn(login.id),
      })),
      codeRequests: service.codeRequests(),
    };
  }

  function publish(): void {
    if (disposed) return;
    loadUsernames();
    options.onChanged(snapshot());
  }

  async function loadUsername(id: string, revision: number): Promise<void> {
    const credentials = await store.credentials(id).catch(() => undefined);
    if (disposed || usernames.get(id)?.revision !== revision) return;
    if (credentials === undefined) {
      usernames.delete(id);
      return;
    }
    usernames.set(id, { revision, username: credentials?.username ?? null });
    options.onChanged(snapshot());
  }

  function loadUsernames(): void {
    if (!usernamesNeeded) return;
    for (const { id } of store.list()) {
      const revision = store.revision(id);
      const known = usernames.get(id);
      if (revision === null || known?.revision === revision) continue;
      usernames.set(id, { revision, username: known?.username ?? null });
      void loadUsername(id, revision);
    }
  }

  function reportStops(): void {
    const previous = stopped;
    stopped = stoppedIds();
    for (const id of previous) if (!stopped.has(id)) options.onSettled(id);
    for (const login of store.list())
      if (
        login.status.state === "needs-user" &&
        !previous.has(login.id) &&
        !cancelledLoginIds.has(login.id)
      )
        options.onStopped({
          id: login.id,
          origin: login.origin,
          reason: login.status.reason,
        });
  }

  function reportCodeRequests(): void {
    const previous = codeRequestIds;
    const requests = service.codeRequests();
    codeRequestIds = new Set(requests.map((request) => request.id));
    for (const id of previous)
      if (!codeRequestIds.has(id)) options.onCodeSettled(id);
    for (const request of requests)
      if (!previous.has(request.id)) options.onCodeRequest(request);
  }

  async function passwordFromKeychain(
    url: URL,
    username: string,
  ): Promise<string | null> {
    const item = await keychainItems.find(url);
    if (!item || (item.username !== "" && item.username !== username))
      return null;
    return keychainItems.readPassword(item).catch((error: unknown) => {
      if (error instanceof KeychainError) return null;
      throw new Error("Could not save the sign-in");
    });
  }

  async function resolveInput(input: PultBrowserLoginInput): Promise<
    | { ok: true; input: SaveLoginInput }
    | {
        ok: false;
        reason: "invalid-url" | "http-not-allowed" | "keychain-item";
      }
  > {
    const url = parseSiteUrl(input.loginUrl);
    if (!url) return { ok: false, reason: "invalid-url" };
    if (url.protocol === "http:" && !input.allowHttp)
      return { ok: false, reason: "http-not-allowed" };
    const password =
      input.password ?? (await passwordFromKeychain(url, input.username));
    return password === null
      ? { ok: false, reason: "keychain-item" }
      : { ok: true, input: { ...input, password } };
  }

  const unsubscribeStore = store.subscribe(() => {
    reportStops();
    publish();
  });
  const unsubscribeService = service.subscribe(() => {
    reportCodeRequests();
    publish();
  });

  return {
    get() {
      usernamesNeeded = true;
      loadUsernames();
      return snapshot();
    },
    async findInKeychain(loginUrl) {
      const url = parseSiteUrl(loginUrl);
      const item = url && (await keychainItems.find(url));
      return item && { name: item.name, username: item.username };
    },
    async save(input) {
      const resolved = await resolveInput(input);
      if (!resolved.ok) return resolved;
      try {
        await store.save(resolved.input);
        return { ok: true };
      } catch (error) {
        if (error instanceof KeychainError)
          return { ok: false, reason: "keychain" };
        throw new Error("Could not save the sign-in");
      }
    },
    async signInOnce(input) {
      const resolved = await resolveInput(input);
      return resolved.ok ? service.signInOnce(resolved.input) : resolved;
    },
    async stopOffering(loginUrl) {
      const url = parseSiteUrl(loginUrl);
      if (url) await store.stopOffering(url.origin);
    },
    setEnabled: (id, enabled) => store.setEnabled(id, enabled),
    remove: (id) => store.remove(id),
    retry: (id) => service.retry(id),
    signInManually: (id) => service.beginManualSignIn(id),
    enterCode: (requestId, code) => service.enterCode(requestId, code),
    async cancelCode(requestId) {
      const loginId = service
        .codeRequests()
        .find((request) => request.id === requestId)?.loginId;
      if (loginId) cancelledLoginIds.add(loginId);
      try {
        await service.cancelCode(requestId);
      } finally {
        if (loginId) cancelledLoginIds.delete(loginId);
      }
    },
    async setPersistSessions(enabled) {
      await store.setPersistSessions(enabled);
      await options.setSessionsEnabled(enabled);
    },
    dispose() {
      disposed = true;
      unsubscribeStore();
      unsubscribeService();
    },
  };
}
