import type {
  PultBrowserLoginInput,
  PultBrowserLoginSaveResult,
  PultBrowserLoginsState,
} from "@pult/desktop-contract";
import { KeychainError } from "./keychain.js";
import type { LoginService, SignInResult } from "./login-service.js";
import type { LoginStore, NeedsUserReason } from "./login-store.js";

export interface LoginStop {
  id: string;
  origin: string;
  reason: NeedsUserReason;
}

export interface LoginSettings {
  get(): PultBrowserLoginsState;
  save(input: PultBrowserLoginInput): Promise<PultBrowserLoginSaveResult>;
  setEnabled(id: string, enabled: boolean): Promise<void>;
  remove(id: string): Promise<void>;
  retry(id: string): Promise<SignInResult>;
  signInManually(id: string): void;
  setPersistSessions(enabled: boolean): Promise<void>;
  dispose(): void;
}

export function createLoginSettings(options: {
  store: LoginStore;
  service: Pick<
    LoginService,
    "retry" | "beginManualSignIn" | "isSigningIn" | "subscribe"
  >;
  setSessionsEnabled: (enabled: boolean) => Promise<void>;
  onChanged: (state: PultBrowserLoginsState) => void;
  onStopped: (stop: LoginStop) => void;
  onSettled: (id: string) => void;
}): LoginSettings {
  const { store, service } = options;
  const usernames = new Map<
    string,
    { revision: number; username: string | null }
  >();
  let usernamesNeeded = false;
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
      if (login.status.state === "needs-user" && !previous.has(login.id))
        options.onStopped({
          id: login.id,
          origin: login.origin,
          reason: login.status.reason,
        });
  }

  const unsubscribeStore = store.subscribe(() => {
    reportStops();
    publish();
  });
  const unsubscribeService = service.subscribe(publish);

  return {
    get() {
      usernamesNeeded = true;
      loadUsernames();
      return snapshot();
    },
    async save(input) {
      const url = URL.parse(input.loginUrl);
      if (
        !url ||
        url.username ||
        url.password ||
        !["http:", "https:"].includes(url.protocol)
      )
        return { ok: false, reason: "invalid-url" };
      if (url.protocol === "http:" && !input.allowHttp)
        return { ok: false, reason: "http-not-allowed" };
      try {
        await store.save(input);
        return { ok: true };
      } catch (error) {
        if (error instanceof KeychainError)
          return { ok: false, reason: "keychain" };
        throw new Error("Could not save the sign-in");
      }
    },
    setEnabled: (id, enabled) => store.setEnabled(id, enabled),
    remove: (id) => store.remove(id),
    retry: (id) => service.retry(id),
    signInManually: (id) => service.beginManualSignIn(id),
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
