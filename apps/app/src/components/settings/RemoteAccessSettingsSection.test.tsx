// @vitest-environment jsdom
import { MemoryRouter } from "react-router-dom";
import { LanguageContext } from "@/lib/i18n";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type {
  RemoteAccessDevice,
  RemoteAccessStatus,
} from "@pult/server-contract";
import { afterEach, expect, it, vi } from "vitest";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import {
  RemoteAccessSettingsSection,
  remoteAccessGateSummary,
} from "./RemoteAccessSettingsSection";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const baseStatus: RemoteAccessStatus = {
  enabled: true,
  listening: true,
  ingressUrl: "http://127.0.0.1:45000",
  passwordSet: true,
  passkeyCount: 0,
  signInConfigured: true,
  gateActive: true,
  gateId: "gate-one",
  publicOrigins: [
    { providerId: "tailscale", origin: "https://box.example-tailnet.ts.net" },
  ],
  lockedUntil: null,
  pendingCount: 1,
};

const pendingDevice: RemoteAccessDevice = {
  id: "rdev_one",
  label: "iPhone (Safari)",
  userAgent: "Mozilla/5.0 (iPhone)",
  status: "pending",
  approvalCode: "123456",
  createdAt: Date.now(),
  decidedAt: null,
  lastSeenAt: null,
  lastIp: "203.0.113.7",
  passkeyCount: 0,
};

function serve(status: RemoteAccessStatus, calls: string[]) {
  vi.stubGlobal(
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(
        String(input instanceof Request ? input.url : input),
        "http://localhost",
      );
      const method = (
        init?.method ?? (input instanceof Request ? input.method : "GET")
      ).toUpperCase();
      calls.push(`${method} ${url.pathname}`);
      if (url.pathname === "/api/v1/remote-access/devices") {
        return Response.json({ devices: [pendingDevice] });
      }
      if (url.pathname === "/api/v1/remote-access/passkeys") {
        return Response.json({ passkeys: [] });
      }
      if (url.pathname === "/api/v1/remote-access/audit") {
        return Response.json({ entries: [] });
      }
      if (url.pathname.endsWith("/approve")) {
        return Response.json({
          ...pendingDevice,
          status: "approved",
          approvalCode: null,
        });
      }
      return Response.json(status);
    },
  );
}

it("показывает ожидающее устройство с кодом и одобряет его", async () => {
  const calls: string[] = [];
  serve(baseStatus, calls);
  const { wrapper } = createQueryClientTestHarness();
  render(
    <MemoryRouter>
      <RemoteAccessSettingsSection />
    </MemoryRouter>,
    { wrapper },
  );
  expect(await screen.findByText("iPhone (Safari)")).toBeTruthy();
  expect(screen.getByText(/Code 123 456/u)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Allow" }));
  await waitFor(() =>
    expect(calls).toContain(
      "POST /api/v1/remote-access/devices/rdev_one/approve",
    ),
  );
});

it("не даёт сохранить несовпадающие пароли", async () => {
  const calls: string[] = [];
  serve(baseStatus, calls);
  const { wrapper } = createQueryClientTestHarness();
  render(
    <MemoryRouter>
      <RemoteAccessSettingsSection />
    </MemoryRouter>,
    { wrapper },
  );
  fireEvent.click(await screen.findByRole("button", { name: "Change" }));
  fireEvent.change(screen.getByLabelText("New password"), {
    target: { value: "first long passphrase" },
  });
  fireEvent.change(screen.getByLabelText("Repeat password"), {
    target: { value: "second long passphrase" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save password" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(calls).not.toContain("PUT /api/v1/remote-access/password");
});

it("описывает состояние шлюза", () => {
  expect(remoteAccessGateSummary({ ...baseStatus, enabled: false })).toContain(
    "Only this machine",
  );
  expect(
    remoteAccessGateSummary({
      ...baseStatus,
      passwordSet: false,
      signInConfigured: false,
    }),
  ).toContain("https://box.example-tailnet.ts.net");
  expect(remoteAccessGateSummary(baseStatus)).toContain(
    "https://box.example-tailnet.ts.net",
  );
});

it("переводит раздел удалённого доступа на русский", async () => {
  serve({ ...baseStatus, lockedUntil: Date.now() + 60_000 }, []);
  const { wrapper } = createQueryClientTestHarness();
  render(
    <MemoryRouter>
      <LanguageContext.Provider value="ru">
        <RemoteAccessSettingsSection />
      </LanguageContext.Provider>
    </MemoryRouter>,
    { wrapper },
  );
  expect(await screen.findByText(/Код 123 456/u)).toBeTruthy();
  expect(
    screen.getByRole("heading", { name: "Удалённый доступ" }),
  ).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Способы входа" })).toBeTruthy();
  expect(screen.getByText("Ждёт подтверждения")).toBeTruthy();
  expect(
    screen
      .getByRole("link", { name: "Открыть раздел iPhone" })
      .getAttribute("href"),
  ).toBe("/settings/mobile");
  expect(screen.getByRole("button", { name: "Разрешить" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Отклонить" })).toBeTruthy();
  expect(screen.getByRole("alert").className).toContain(
    "text-destructive-text",
  );
  expect(
    screen.getByRole("switch", { name: "Разрешить вход с других устройств" }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Изменить" }));
  expect(screen.getByLabelText("Новый пароль")).toBeTruthy();
});
