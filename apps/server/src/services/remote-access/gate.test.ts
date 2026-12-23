import { createMigratedConnection } from "@pult/db/testing";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { FakeAuthenticator } from "./fake-authenticator.test-helper.js";
import { createRemoteAccessGate, GATE_HEADER } from "./gate.js";
import {
  RemoteAccessService,
  SESSION_ABSOLUTE_MS,
  SESSION_IDLE_MS,
  SIGN_IN_LINK_MS,
} from "./service.js";

const HOST = "box.example-tailnet.ts.net";
const ORIGIN = `https://${HOST}`;
const INGRESS_PORT = 45_551;
const MAIN_PORT = 38_886;
const PASSWORD = "correct horse battery staple";
const PHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

interface Harness {
  service: RemoteAccessService;
  advance(ms: number): void;
  remote(path: string, init?: RequestInit & { cookies?: string[] }): Promise<Response>;
  local(path: string, init?: RequestInit): Promise<Response>;
}

async function createHarness(): Promise<Harness> {
  const db = createMigratedConnection();
  let now = 1_800_000_000_000;
  const service = new RemoteAccessService({
    db,
    now: () => now,
    limits: {
      perClientFailures: 3,
      perClientWindowMs: 60_000,
      globalFailures: 6,
      globalWindowMs: 600_000,
      lockoutMs: 600_000,
    },
  });
  await service.attachIngress({
    start: async () => INGRESS_PORT,
    stop: async () => undefined,
  });
  await service.setEnabled(true);
  await service.setPassword(PASSWORD);
  service.setPublicOrigin("tailscale", ORIGIN);
  const app = new Hono();
  app.use("*", createRemoteAccessGate(service));
  app.get("/api/v1/ping", (context) => context.json({ ok: true }));
  app.post("/api/v1/ping", (context) => context.json({ ok: true }));
  app.get("/internal/hosts", (context) => context.json({ ok: true }));
  return {
    service,
    advance(ms) {
      now += ms;
    },
    remote(path, init = {}) {
      const { cookies, ...rest } = init;
      const headers = new Headers(rest.headers);
      if (!headers.has("host")) headers.set("host", HOST);
      if (!headers.has("user-agent")) headers.set("user-agent", PHONE_UA);
      if (!headers.has("x-forwarded-for")) {
        headers.set("x-forwarded-for", "203.0.113.7");
      }
      if (cookies !== undefined && cookies.length > 0) {
        headers.set("cookie", cookies.join("; "));
      }
      return Promise.resolve(
        app.request(
          `http://${HOST}${path}`,
          { ...rest, headers },
          {
            incoming: {
              socket: { localPort: INGRESS_PORT, remoteAddress: "127.0.0.1" },
            },
          },
        ),
      );
    },
    local(path, init = {}) {
      return Promise.resolve(
        app.request(`http://127.0.0.1:${MAIN_PORT}${path}`, init, {
          incoming: {
            socket: { localPort: MAIN_PORT, remoteAddress: "127.0.0.1" },
          },
        }),
      );
    },
  };
}

function cookiesFrom(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0] as string)
    .filter((value) => !value.endsWith("="));
}

function post(body: unknown, extra: Record<string, string> = {}): RequestInit {
  return {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      "sec-fetch-site": "same-origin",
      ...extra,
    },
    body: JSON.stringify(body),
  };
}

async function signInWithApproval(h: Harness): Promise<string[]> {
  const request = await h.remote(
    "/remote-auth/password",
    post({ password: PASSWORD }),
  );
  expect(request.status).toBe(200);
  const deviceCookies = cookiesFrom(request);
  const pending = h.service.devices().find((d) => d.status === "pending");
  if (pending === undefined) throw new Error("no pending device");
  h.service.decide(pending.id, "approve");
  const approval = await h.remote("/remote-auth/approval", {
    cookies: deviceCookies,
  });
  expect(await approval.json()).toEqual({ status: "approved" });
  return [...deviceCookies, ...cookiesFrom(approval)];
}

describe("шлюз удалённого входа", () => {
  let h: Harness;

  beforeEach(async () => {
    h = await createHarness();
  });

  it("пропускает локальные запросы без сессии", async () => {
    const response = await h.local("/api/v1/ping");
    expect(response.status).toBe(200);
  });

  it("не отдаёт страницы входа на локальном порту", async () => {
    const response = await h.local("/remote-auth/sign-in");
    expect(response.status).toBe(404);
  });

  it("требует сессию у запроса через удалённый порт", async () => {
    const response = await h.remote("/api/v1/ping");
    expect(response.status).toBe(401);
    expect(response.headers.get(GATE_HEADER)).toBe(h.service.gateId);
    expect(await response.json()).toMatchObject({
      code: "remote_sign_in_required",
    });
  });

  it("показывает страницу входа вместо HTML без сессии", async () => {
    const response = await h.remote("/threads/thr_one", {
      headers: { accept: "text/html" },
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
    expect(await response.text()).toContain("Sign in to Pult");
  });

  it("отклоняет запрос с заголовком Funnel на основном порту", async () => {
    const response = await h.local("/api/v1/ping", {
      headers: { "tailscale-funnel-request": "?1" },
    });
    expect(response.status).toBe(403);
  });

  it("отклоняет незарегистрированный адрес", async () => {
    const response = await h.remote("/api/v1/ping", {
      headers: { host: "attacker.example" },
    });
    expect(response.status).toBe(421);
  });

  it("закрывает служебные маршруты даже с сессией", async () => {
    const cookies = await signInWithApproval(h);
    for (const path of [
      "/internal/hosts",
      "/install.sh",
      "/api/v1/remote-access",
      "/api/v1/remote-access/devices",
    ]) {
      const response = await h.remote(path, { cookies });
      expect(response.status, path).toBe(404);
    }
  });

  it("отказывает, когда удалённый доступ выключен", async () => {
    await h.service.setEnabled(false);
    const response = await h.remote("/api/v1/ping");
    expect(response.status).toBe(403);
  });

  it("не принимает поддельную сессионную куку", async () => {
    const response = await h.remote("/api/v1/ping", {
      cookies: ["__Host-pult_session=forged-token-value"],
    });
    expect(response.status).toBe(401);
  });

  it("отклоняет неверный пароль", async () => {
    const response = await h.remote(
      "/remote-auth/password",
      post({ password: "not the password at all" }),
    );
    expect(response.status).toBe(401);
    expect(h.service.devices()).toEqual([]);
  });

  it("пускает новое устройство только после одобрения на Mac", async () => {
    const request = await h.remote(
      "/remote-auth/password",
      post({ password: PASSWORD }),
    );
    const body = (await request.json()) as {
      status: string;
      approvalCode: string;
    };
    expect(body.status).toBe("pending");
    expect(body.approvalCode).toMatch(/^\d{6}$/u);
    const deviceCookies = cookiesFrom(request);
    const [device] = h.service.devices();
    expect(device).toMatchObject({
      label: "iPhone (Safari)",
      status: "pending",
      approvalCode: body.approvalCode,
    });

    const waiting = await h.remote("/remote-auth/approval", {
      cookies: deviceCookies,
    });
    expect(await waiting.json()).toEqual({
      status: "pending",
      approvalCode: body.approvalCode,
    });
    const blocked = await h.remote("/api/v1/ping", { cookies: deviceCookies });
    expect(blocked.status).toBe(401);

    h.service.decide(device!.id, "approve");
    const approved = await h.remote("/remote-auth/approval", {
      cookies: deviceCookies,
    });
    const sessionCookies = cookiesFrom(approved);
    expect(sessionCookies[0]).toMatch(/^__Host-pult_session=/u);
    expect(approved.headers.getSetCookie()[0]).toContain("HttpOnly");
    expect(approved.headers.getSetCookie()[0]).toContain("SameSite=Strict");
    expect(approved.headers.getSetCookie()[0]).toContain("Secure");

    const allowed = await h.remote("/api/v1/ping", { cookies: sessionCookies });
    expect(allowed.status).toBe(200);

    const replay = await h.remote("/remote-auth/approval", {
      cookies: deviceCookies,
    });
    expect(cookiesFrom(replay)).toEqual([]);
  });

  it("не пускает отклонённое устройство", async () => {
    const request = await h.remote(
      "/remote-auth/password",
      post({ password: PASSWORD }),
    );
    const deviceCookies = cookiesFrom(request);
    h.service.decide(h.service.devices()[0]!.id, "deny");
    const result = await h.remote("/remote-auth/approval", {
      cookies: deviceCookies,
    });
    expect(await result.json()).toEqual({ status: "denied" });
  });

  it("повторный вход по паролю с одобренного устройства не требует одобрения", async () => {
    const cookies = await signInWithApproval(h);
    const deviceCookie = cookies.filter((c) => c.startsWith("__Host-pult_device"));
    const again = await h.remote("/remote-auth/password", {
      ...post({ password: PASSWORD }),
      cookies: deviceCookie,
    });
    expect(await again.json()).toEqual({ status: "signed-in" });
  });

  it("обрывает сессию отозванного устройства", async () => {
    const cookies = await signInWithApproval(h);
    h.service.revoke(h.service.devices()[0]!.id);
    const response = await h.remote("/api/v1/ping", { cookies });
    expect(response.status).toBe(401);
    const again = await h.remote("/remote-auth/password", {
      ...post({ password: PASSWORD }),
      cookies,
    });
    expect(await again.json()).toMatchObject({ status: "pending" });
  });

  it("завершает сессию по абсолютному сроку", async () => {
    const cookies = await signInWithApproval(h);
    for (let day = 0; day < 31; day += 1) {
      h.advance(24 * 60 * 60_000);
      await h.remote("/api/v1/ping", { cookies });
    }
    expect(SESSION_ABSOLUTE_MS).toBeLessThan(31 * 24 * 60 * 60_000);
    const response = await h.remote("/api/v1/ping", { cookies });
    expect(response.status).toBe(401);
  });

  it("завершает сессию после простоя", async () => {
    const cookies = await signInWithApproval(h);
    h.advance(SESSION_IDLE_MS + 1);
    const response = await h.remote("/api/v1/ping", { cookies });
    expect(response.status).toBe(401);
  });

  it("ограничивает попытки входа с одного адреса", async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await h.remote(
        "/remote-auth/password",
        post({ password: "wrong password number x" }),
      );
      expect(response.status).toBe(401);
    }
    const limited = await h.remote(
      "/remote-auth/password",
      post({ password: PASSWORD }),
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("блокирует вход целиком после множества неудач и разблокируется с Mac", async () => {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await h.remote("/remote-auth/password", {
        ...post({ password: "wrong password number x" }),
        headers: {
          "content-type": "application/json",
          origin: ORIGIN,
          "x-forwarded-for": `198.51.100.${attempt}`,
        },
      });
    }
    expect(h.service.status().lockedUntil).not.toBeNull();
    const locked = await h.remote(
      "/remote-auth/password",
      post({ password: PASSWORD }),
    );
    expect(locked.status).toBe(429);
    expect(await locked.json()).toMatchObject({ code: "sign_in_locked" });
    h.service.unlock();
    const unlocked = await h.remote(
      "/remote-auth/password",
      post({ password: PASSWORD }),
    );
    expect(unlocked.status).toBe(200);
  });

  it("ограничивает число устройств в ожидании одобрения", async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await h.remote(
        "/remote-auth/password",
        post({ password: PASSWORD }),
      );
      expect(response.status).toBe(200);
    }
    const fourth = await h.remote(
      "/remote-auth/password",
      post({ password: PASSWORD }),
    );
    expect(fourth.status).toBe(429);
  });

  describe("защита от CSRF", () => {
    it("отклоняет изменяющий запрос без Origin", async () => {
      const cookies = await signInWithApproval(h);
      const response = await h.remote("/api/v1/ping", {
        method: "POST",
        cookies,
      });
      expect(response.status).toBe(403);
    });

    it("отклоняет чужой Origin даже для чтения", async () => {
      const cookies = await signInWithApproval(h);
      const response = await h.remote("/api/v1/ping", {
        headers: { origin: "https://evil.example" },
        cookies,
      });
      expect(response.status).toBe(403);
    });

    it("отклоняет межсайтовый запрос по Sec-Fetch-Site", async () => {
      const cookies = await signInWithApproval(h);
      const response = await h.remote("/api/v1/ping", {
        ...post({}, { "sec-fetch-site": "cross-site" }),
        cookies,
      });
      expect(response.status).toBe(403);
    });

    it("отклоняет WebSocket с чужого Origin", async () => {
      const cookies = await signInWithApproval(h);
      const response = await h.remote("/api/v1/ping", {
        headers: { upgrade: "websocket", origin: "https://evil.example" },
        cookies,
      });
      expect(response.status).toBe(403);
    });

    it("требует сессию у WebSocket", async () => {
      const response = await h.remote("/api/v1/ping", {
        headers: { upgrade: "websocket", origin: ORIGIN },
      });
      expect(response.status).toBe(401);
    });

    it("пропускает запрос со своего Origin", async () => {
      const cookies = await signInWithApproval(h);
      const response = await h.remote("/api/v1/ping", {
        ...post({}),
        cookies,
      });
      expect(response.status).toBe(200);
    });

    it("отклоняет вход по паролю с чужого Origin", async () => {
      const response = await h.remote(
        "/remote-auth/password",
        post({ password: PASSWORD }, { origin: "https://evil.example" }),
      );
      expect(response.status).toBe(403);
    });
  });

  describe("passkey", () => {
    async function registerPasskey(
      cookies: string[],
      authenticator: FakeAuthenticator,
    ): Promise<Response> {
      const options = (await (
        await h.remote("/remote-auth/passkey/register/options", {
          ...post({}),
          cookies,
        })
      ).json()) as { challengeId: string; challenge: string; rpId: string };
      expect(options.rpId).toBe(HOST);
      return h.remote("/remote-auth/passkey/register/verify", {
        ...post({
          challengeId: options.challengeId,
          ...authenticator.register({
            challenge: options.challenge,
            origin: ORIGIN,
            rpId: options.rpId,
          }),
        }),
        cookies,
      });
    }

    async function passkeySignIn(
      authenticator: FakeAuthenticator,
      origin = ORIGIN,
    ): Promise<Response> {
      const options = (await (
        await h.remote("/remote-auth/passkey/options", post({}))
      ).json()) as { challengeId: string; challenge: string; rpId: string };
      return h.remote(
        "/remote-auth/passkey/verify",
        post({
          challengeId: options.challengeId,
          ...authenticator.assert({
            challenge: options.challenge,
            origin,
            rpId: options.rpId,
          }),
        }),
      );
    }

    it("регистрирует passkey и входит им без одобрения", async () => {
      const cookies = await signInWithApproval(h);
      const authenticator = new FakeAuthenticator();
      const registered = await registerPasskey(cookies, authenticator);
      expect(registered.status).toBe(200);
      expect(h.service.status().passkeyCount).toBe(1);

      const signedIn = await passkeySignIn(authenticator);
      expect(signedIn.status).toBe(200);
      const response = await h.remote("/api/v1/ping", {
        cookies: cookiesFrom(signedIn),
      });
      expect(response.status).toBe(200);
    });

    it("не регистрирует passkey без сессии", async () => {
      const response = await h.remote(
        "/remote-auth/passkey/register/options",
        post({}),
      );
      expect(response.status).toBe(401);
    });

    it("отклоняет passkey без проверки пользователя", async () => {
      const cookies = await signInWithApproval(h);
      const response = await registerPasskey(
        cookies,
        new FakeAuthenticator({ userVerified: false }),
      );
      expect(response.status).toBe(400);
    });

    it("отклоняет подпись для другого origin", async () => {
      const cookies = await signInWithApproval(h);
      const authenticator = new FakeAuthenticator();
      await registerPasskey(cookies, authenticator);
      const response = await passkeySignIn(
        authenticator,
        "https://evil.example",
      );
      expect(response.status).toBe(401);
    });

    it("отклоняет незарегистрированный passkey", async () => {
      const response = await passkeySignIn(new FakeAuthenticator());
      expect(response.status).toBe(401);
    });

    it("не принимает повтор использованного вызова", async () => {
      const cookies = await signInWithApproval(h);
      const authenticator = new FakeAuthenticator();
      await registerPasskey(cookies, authenticator);
      const options = (await (
        await h.remote("/remote-auth/passkey/options", post({}))
      ).json()) as { challengeId: string; challenge: string; rpId: string };
      const assertion = {
        challengeId: options.challengeId,
        ...authenticator.assert({
          challenge: options.challenge,
          origin: ORIGIN,
          rpId: options.rpId,
        }),
      };
      const first = await h.remote("/remote-auth/passkey/verify", post(assertion));
      expect(first.status).toBe(200);
      const second = await h.remote(
        "/remote-auth/passkey/verify",
        post(assertion),
      );
      expect(second.status).toBe(401);
    });

    it("не пускает passkey отозванного устройства", async () => {
      const cookies = await signInWithApproval(h);
      const authenticator = new FakeAuthenticator();
      await registerPasskey(cookies, authenticator);
      h.service.revoke(h.service.devices()[0]!.id);
      const response = await passkeySignIn(authenticator);
      expect(response.status).toBe(401);
    });
  });

  it("записывает входы и отказы в журнал", async () => {
    await signInWithApproval(h);
    await h.remote("/api/v1/ping");
    const events = h.service.auditLog(50).map((entry) => entry.event);
    expect(events).toEqual(
      expect.arrayContaining([
        "access-requested",
        "approved",
        "request-denied",
      ]),
    );
    expect(JSON.stringify(h.service.auditLog(50))).not.toContain(PASSWORD);
  });
});

describe("вход по одноразовому QR-коду", () => {
  let h: Harness;

  beforeEach(async () => {
    h = await createHarness();
    h.service.clearPassword();
  });

  function tokenOf(url: string): string {
    const parsed = new URL(url);
    expect(parsed.origin).toBe(ORIGIN);
    expect(parsed.search).toBe("");
    return parsed.hash.replace("#link=", "");
  }

  function scan(token: string, cookies: string[] = []) {
    return h.remote("/remote-auth/link", { ...post({ token }), cookies });
  }

  it("держит шлюз активным без пароля и всё равно не пускает без входа", async () => {
    expect(h.service.status()).toMatchObject({
      gateActive: true,
      signInConfigured: false,
    });
    expect((await h.remote("/api/v1/ping")).status).toBe(401);
  });

  it("сразу пускает телефон без пароля и подтверждения", async () => {
    const link = h.service.createSignInLink("tailscale");
    expect(h.service.signInLinkState(link.id).status).toBe("waiting");
    const response = await scan(tokenOf(link.url));
    expect(response.status).toBe(200);
    const ping = await h.remote("/api/v1/ping", {
      cookies: cookiesFrom(response),
    });
    expect(ping.status).toBe(200);
    expect(h.service.devices()).toMatchObject([
      { label: "iPhone (Safari)", status: "approved" },
    ]);
    expect(h.service.signInLinkState(link.id)).toEqual({
      status: "used",
      deviceLabel: "iPhone (Safari)",
    });
  });

  it("не принимает код второй раз", async () => {
    const token = tokenOf(h.service.createSignInLink(null).url);
    expect((await scan(token)).status).toBe(200);
    const again = await scan(token);
    expect(again.status).toBe(401);
    expect(cookiesFrom(again)).toEqual([]);
    expect(h.service.devices()).toHaveLength(1);
  });

  it("не принимает просроченный код", async () => {
    const link = h.service.createSignInLink(null);
    h.advance(SIGN_IN_LINK_MS);
    expect((await scan(tokenOf(link.url))).status).toBe(401);
    expect(h.service.signInLinkState(link.id).status).toBe("expired");
    expect(h.service.devices()).toEqual([]);
  });

  it("гасит выданные коды при выключении удалённого доступа", async () => {
    const token = tokenOf(h.service.createSignInLink(null).url);
    await h.service.setEnabled(false);
    expect(() => h.service.createSignInLink(null)).toThrow(
      /Turn on remote access/u,
    );
    await h.service.setEnabled(true);
    expect((await scan(token)).status).toBe(401);
  });

  it("не принимает код с чужого сайта", async () => {
    const token = tokenOf(h.service.createSignInLink(null).url);
    const response = await h.remote(
      "/remote-auth/link",
      post({ token }, { origin: "https://attacker.example" }),
    );
    expect(response.status).toBe(403);
    expect((await scan(token)).status).toBe(200);
  });

  it("не заводит второе устройство при повторном входе и заводит новое после отзыва", async () => {
    const first = await scan(tokenOf(h.service.createSignInLink(null).url));
    const cookies = cookiesFrom(first);
    await scan(tokenOf(h.service.createSignInLink(null).url), cookies);
    const [device] = h.service.devices();
    expect(h.service.devices()).toHaveLength(1);
    h.service.revoke(device!.id);
    expect((await h.remote("/api/v1/ping", { cookies })).status).toBe(401);
    const renewed = await scan(
      tokenOf(h.service.createSignInLink(null).url),
      cookies,
    );
    const ping = await h.remote("/api/v1/ping", {
      cookies: cookiesFrom(renewed),
    });
    expect(ping.status).toBe(200);
  });

  it("не выдаёт код без публичного адреса", () => {
    h.service.setPublicOrigin("tailscale", null);
    expect(() => h.service.createSignInLink("tailscale")).toThrow(
      /no public address/u,
    );
  });

  it("работает во время блокировки входа по паролю", async () => {
    await h.service.setPassword(PASSWORD);
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await h.remote("/remote-auth/password", {
        ...post(
          { password: "wrong password here" },
          { "x-forwarded-for": `203.0.113.${attempt}` },
        ),
      });
    }
    expect(h.service.status().lockedUntil).not.toBeNull();
    const response = await scan(tokenOf(h.service.createSignInLink(null).url));
    expect(response.status).toBe(200);
  });
});
