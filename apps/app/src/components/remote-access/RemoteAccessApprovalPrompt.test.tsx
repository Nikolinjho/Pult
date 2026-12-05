// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import { RemoteAccessApprovalPrompt } from "./RemoteAccessApprovalPrompt";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, "pultDesktop");
});

const status = {
  enabled: true,
  listening: true,
  ingressUrl: "http://127.0.0.1:45000",
  passwordSet: true,
  passkeyCount: 0,
  signInConfigured: true,
  gateActive: true,
  gateId: "gate-one",
  publicOrigins: [],
  lockedUntil: null,
  pendingCount: 1,
};

function stubServer(calls: string[], remote = false) {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      String(input instanceof Request ? input.url : input),
      "http://localhost",
    );
    const method = (
      init?.method ?? (input instanceof Request ? input.method : "GET")
    ).toUpperCase();
    calls.push(`${method} ${url.pathname}`);
    if (remote) {
      return Response.json({ code: "not_found", message: "Not found" }, { status: 404 });
    }
    if (url.pathname === "/api/v1/remote-access/devices") {
      return Response.json({
        devices: [
          {
            id: "rdev_one",
            label: "iPhone (Safari)",
            userAgent: "",
            status: "pending",
            approvalCode: "654321",
            createdAt: Date.now(),
            decidedAt: null,
            lastSeenAt: null,
            lastIp: null,
            passkeyCount: 0,
          },
        ],
      });
    }
    if (url.pathname.endsWith("/approve")) return Response.json({});
    return Response.json(status);
  });
}

it("спрашивает на Mac системным уведомлением и одобряет по кнопке Allow", async () => {
  const calls: string[] = [];
  stubServer(calls);
  const showActionableNotification = vi.fn(async () => ({
    kind: "action",
    index: 0,
  }));
  Object.defineProperty(window, "pultDesktop", {
    configurable: true,
    value: { platform: "macos", showActionableNotification },
  });
  const { wrapper } = createQueryClientTestHarness();
  render(<RemoteAccessApprovalPrompt />, { wrapper });
  await waitFor(() => expect(showActionableNotification).toHaveBeenCalled());
  expect(showActionableNotification.mock.calls[0]).toEqual([
    expect.objectContaining({
      title: "Allow iPhone (Safari) to access Pult?",
      actions: ["Allow", "Deny"],
    }),
  ]);
  await waitFor(() =>
    expect(calls).toContain(
      "POST /api/v1/remote-access/devices/rdev_one/approve",
    ),
  );
});

it("молчит в удалённом клиенте, которому управление недоступно", async () => {
  const calls: string[] = [];
  stubServer(calls, true);
  const { wrapper } = createQueryClientTestHarness();
  render(<RemoteAccessApprovalPrompt />, { wrapper });
  await waitFor(() => expect(calls).toContain("GET /api/v1/remote-access"));
  expect(calls).not.toContain("GET /api/v1/remote-access/devices");
});
