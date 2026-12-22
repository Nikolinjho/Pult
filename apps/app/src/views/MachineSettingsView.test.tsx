// @vitest-environment jsdom

import { LanguageContext } from "@/lib/i18n";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  makeHost as makeHostFixture,
  makeThreadListEntry,
} from "@pult/test-helpers/domain-fixtures";
import type { SystemConfigResponse } from "@pult/server-contract";
import type {
  ProviderCliKey,
  ProviderCliStatus,
  ProviderCliStatusResponse,
} from "@pult/host-daemon-contract";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { defaultExperiments, type Host } from "@pult/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sdk } from "@/lib/sdk";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import { makeSystemConfig } from "@/test/fixtures/system-config";
import { makeProviderInfo } from "@pult/test-helpers/domain-fixtures";
import { MachineSettingsView } from "./MachineSettingsView";

vi.mock("@/lib/sdk", () => ({
  sdk: {
    hosts: {
      delete: vi.fn(),
      list: vi.fn(),
      experimental_listProviders: vi.fn(),
      providerCliStatus: vi.fn(),
      experimental_resume: vi.fn(),
      experimental_retryCleanup: vi.fn(),
      retryUpdate: vi.fn(),
      experimental_suspend: vi.fn(),
      update: vi.fn(),
    },
    providers: { list: vi.fn() },
    system: { config: vi.fn(), version: vi.fn() },
    threads: { count: vi.fn(), list: vi.fn() },
  },
}));

vi.mock("@/lib/ws", () => ({
  wsManager: { subscribe: vi.fn(), unsubscribe: vi.fn() },
}));

const hostDaemon = vi.hoisted(() => ({
  localDaemonHostId: null as string | null,
  platform: null as "darwin" | "linux" | "wsl" | "unknown" | null,
}));

vi.mock("@/hooks/useHostDaemon", () => ({
  useHostDaemon: () => ({
    localDaemonHostId: hostDaemon.localDaemonHostId,
    platform: hostDaemon.platform,
  }),
}));

const HOST_ID = "host_remote";

function host(overrides: Partial<Host> = {}): Host {
  return makeHostFixture({
    id: HOST_ID,
    name: "dev-vm",
    lastSeenAt: Date.now(),
    createdAt: Date.now() - 86_400_000,
    updatedAt: Date.now(),
    ...overrides,
  });
}

function systemConfig(): SystemConfigResponse {
  return makeSystemConfig({
    primaryHostId: "host_primary",
    primaryHostPlatform: "darwin",
    experiments: defaultExperiments,
  });
}

function providerCliStatus(
  provider: ProviderCliKey,
  currentVersion: string,
): ProviderCliStatus {
  const identity =
    provider === "codex"
      ? { displayName: "Codex", executableName: "codex" }
      : provider === "claude-code"
        ? { displayName: "Claude Code", executableName: "claude" }
        : { displayName: "Cursor", executableName: "agent" };
  return {
    ...identity,
    executablePath: `/usr/local/bin/${identity.executableName}`,
    installed: true,
    installSource: "npmGlobal",
    currentVersion,
    latestVersion: currentVersion,
    minimumSupportedVersion: null,
    npmPackageName: null,
    npmGlobalPackageVersion: null,
    installAction: null,
    needsUpdate: false,
    versionUnsupported: false,
  };
}

function providerCliStatusResponse(): ProviderCliStatusResponse {
  return {
    codex: providerCliStatus("codex", "0.148.0"),
    "claude-code": providerCliStatus("claude-code", "2.1.235"),
    "acp-cursor": providerCliStatus("acp-cursor", "1.4.6"),
  };
}

function renderView() {
  const { wrapper } = createQueryClientTestHarness();
  return render(
    <MemoryRouter initialEntries={[`/settings/machines/${HOST_ID}`]}>
      <Routes>
        <Route
          path="/settings/machines/:hostId"
          element={<MachineSettingsView />}
        />
      </Routes>
    </MemoryRouter>,
    { wrapper },
  );
}

function stubSupportingFetches(): void {
  vi.mocked(sdk.hosts.experimental_listProviders).mockResolvedValue([]);
  vi.mocked(sdk.hosts.providerCliStatus).mockResolvedValue(
    providerCliStatusResponse(),
  );
  vi.mocked(sdk.providers.list).mockResolvedValue([
    makeProviderInfo({ id: "codex", displayName: "Codex" }),
    makeProviderInfo({ id: "claude-code", displayName: "Claude Code" }),
    makeProviderInfo({ id: "acp-cursor", displayName: "Cursor" }),
  ]);
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(JSON.stringify({ projects: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    ),
  );
}

beforeEach(() => {
  hostDaemon.localDaemonHostId = null;
  hostDaemon.platform = null;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("MachineSettingsView", () => {
  it("показывает установленный CLI без ссылки на обновления", async () => {
    vi.mocked(sdk.system.config).mockResolvedValue(systemConfig());
    vi.mocked(sdk.hosts.list).mockResolvedValue([host()]);
    stubSupportingFetches();
    const statuses = providerCliStatusResponse();
    vi.mocked(sdk.hosts.providerCliStatus).mockResolvedValue({
      ...statuses,
      codex: {
        ...statuses.codex,
        latestVersion: "0.149.0",
        needsUpdate: true,
        installAction: {
          kind: "update",
          label: "Update",
          command: "codex update",
        },
      },
    });

    renderView();

    expect(await screen.findByText("0.148.0")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "1 to fix" })).toBeNull();
  });

  it("writes the selected limit to the owner-only route", async () => {
    vi.mocked(sdk.system.config).mockResolvedValue(systemConfig());
    vi.mocked(sdk.hosts.list).mockResolvedValue([host()]);
    const requests: { url: string; body: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/permission-ceiling")) {
          requests.push({ url, body: String(init?.body ?? "") });
          return new Response(
            JSON.stringify(host({ maxPermissionMode: "accept-edits" })),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ projects: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );

    renderView();

    fireEvent.click(
      await screen.findByRole("radio", { name: /Accept Edits/u }),
    );

    await waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    expect(requests[0]?.url).toContain(
      `/api/v1/hosts/${HOST_ID}/permission-ceiling`,
    );
    expect(JSON.parse(requests[0]?.body ?? "{}")).toEqual({
      maxPermissionMode: "accept-edits",
    });
  });

  it("refuses to remove the server machine", async () => {
    vi.mocked(sdk.system.config).mockResolvedValue({
      ...systemConfig(),
      primaryHostId: HOST_ID,
    });
    vi.mocked(sdk.hosts.list).mockResolvedValue([host()]);
    stubSupportingFetches();

    renderView();

    const remove = await screen.findByRole("button", {
      name: "Remove machine",
    });
    expect(remove.hasAttribute("disabled")).toBe(true);
    expect(remove.className).toContain("bg-destructive");
    expect(remove.parentElement?.className).not.toContain("justify-end");
    expect(screen.queryByText("This machine")).toBeNull();
    expect(screen.getByText("Server")).toBeDefined();
    expect(
      screen.getByText("The server machine can't be removed."),
    ).toBeDefined();
  });

  it("lists a few of the machine's unarchived threads in the removal dialog", async () => {
    vi.mocked(sdk.system.config).mockResolvedValue(systemConfig());
    vi.mocked(sdk.hosts.list).mockResolvedValue([host()]);
    stubSupportingFetches();
    vi.mocked(sdk.threads.list).mockResolvedValue(
      [
        "Fix login",
        "Refactor auth",
        "Add retries",
        "Tune cache",
        "Ship docs",
      ].map((title, index) =>
        makeThreadListEntry({ id: `thr_${index}`, title }),
      ),
    );
    vi.mocked(sdk.threads.count).mockResolvedValue({ total: 7 });
    renderView();

    fireEvent.click(
      await screen.findByRole("button", { name: "Remove machine" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      await within(dialog).findByText("7 unarchived threads on this machine:"),
    ).toBeDefined();
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(5);
    expect(within(dialog).getByText("Refactor auth")).toBeDefined();
    expect(within(dialog).getByText("and 2 more")).toBeDefined();
    expect(sdk.threads.list).toHaveBeenCalledWith(
      expect.objectContaining({ archived: false, hostId: HOST_ID, limit: 5 }),
    );
    expect(sdk.threads.count).toHaveBeenCalledWith(
      expect.objectContaining({ hostId: HOST_ID }),
    );
  });

  it("offers removal without cleanup from the danger zone for a stranded machine", async () => {
    const stranded = host({ status: "disconnected" });
    vi.mocked(sdk.system.config).mockResolvedValue(systemConfig());
    vi.mocked(sdk.hosts.list).mockResolvedValue([
      {
        ...stranded,
        lifecycle: {
          ...stranded.lifecycle,
          phase: "removing",
          message: "Host is not connected",
          teardown: {
            status: "failed",
            attempt: 0,
            needsRecovery: false,
            blockedByEnvironmentId: null,
          },
        },
      },
    ]);
    vi.mocked(sdk.hosts.delete).mockResolvedValue({
      ok: true,
      progress: "complete",
      warnings: [],
    });
    stubSupportingFetches();
    renderView();

    fireEvent.click(
      await screen.findByRole("button", { name: "Remove machine" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(/The machine provider's removal still runs/),
    ).toBeDefined();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Remove anyway" }),
    );
    await waitFor(() =>
      expect(sdk.hosts.delete).toHaveBeenCalledWith({
        hostId: HOST_ID,
        force: true,
      }),
    );
  });

  it("shows client-local identity only when several machines need disambiguation", async () => {
    hostDaemon.localDaemonHostId = HOST_ID;
    hostDaemon.platform = "linux";
    vi.mocked(sdk.system.config).mockResolvedValue(systemConfig());
    vi.mocked(sdk.hosts.list).mockResolvedValue([
      host(),
      host({ id: "host_primary", name: "workstation" }),
    ]);
    stubSupportingFetches();

    renderView();

    expect(await screen.findByText("This machine")).toBeDefined();
    expect(screen.queryByText("Server")).toBeNull();
    expect(screen.getByText(/Linux/u)).toBeDefined();
  });

  it("suppresses the client-local badge when there is only one machine", async () => {
    hostDaemon.localDaemonHostId = HOST_ID;
    vi.mocked(sdk.system.config).mockResolvedValue(systemConfig());
    vi.mocked(sdk.hosts.list).mockResolvedValue([host()]);
    stubSupportingFetches();

    renderView();

    await screen.findByRole("heading", { name: /dev-vm/u });
    expect(screen.queryByText("This machine")).toBeNull();
  });

  it("badges a lone server machine but does not count sandboxes toward the client-local badge", async () => {
    hostDaemon.localDaemonHostId = HOST_ID;
    vi.mocked(sdk.system.config).mockResolvedValue({
      ...systemConfig(),
      primaryHostId: HOST_ID,
    });
    vi.mocked(sdk.hosts.list).mockResolvedValue([
      host(),
      host({
        id: "host_sandbox",
        name: "Modal sandbox 3f9a",
        type: "ephemeral",
        machineProviderId: "modal-sandbox",
      }),
    ]);
    stubSupportingFetches();

    renderView();

    await screen.findByText("The server machine can't be removed.");
    expect(screen.getByText("Server")).toBeDefined();
    expect(screen.queryByText("This machine")).toBeNull();
  });
});

describe("Страница компьютера на русском", () => {
  it("переводит заголовки, ограничение разрешений и удаление", async () => {
    vi.mocked(sdk.system.config).mockResolvedValue(systemConfig());
    vi.mocked(sdk.hosts.list).mockResolvedValue([host()]);
    stubSupportingFetches();
    const { wrapper } = createQueryClientTestHarness();
    render(
      <LanguageContext.Provider value="ru">
        <MemoryRouter initialEntries={[`/settings/machines/${HOST_ID}`]}>
          <Routes>
            <Route
              path="/settings/machines/:hostId"
              element={<MachineSettingsView />}
            />
          </Routes>
        </MemoryRouter>
      </LanguageContext.Provider>,
      { wrapper },
    );

    expect(
      await screen.findByRole("radiogroup", { name: "Ограничение разрешений" }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Компьютеры" })).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "CLI провайдеров" }),
    ).toBeTruthy();
    expect(screen.getByText(/подключён вчера/iu)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Удалить компьютер" }),
    ).toBeTruthy();
    expect(screen.getByText(/потеряет доступ к этому серверу/u)).toBeTruthy();
  });
});
