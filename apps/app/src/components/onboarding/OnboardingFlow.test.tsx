// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { PultRequestTimeoutError } from "@pult/sdk/browser";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@pult/shared-ui/tooltip";
import { makeHost, makeProviderInfo } from "@pult/test-helpers/domain-fixtures";
import { makeTerminalSession } from "@/test/fixtures/terminal-sessions";
import { LanguageContext } from "@/lib/i18n";
import { toast } from "sonner";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { AppToasterView } from "@/components/AppToasterView";
import { appToast } from "@/components/ui/app-toast";
import { APP_OVERLAY_LAYER } from "@/components/ui/app-overlay-layers";
import { hostsQueryOptions } from "@/hooks/queries/host-queries";
import { QuickCreateProjectProvider } from "@/hooks/useQuickCreateProject";
import {
  hostProviderStateQueryKey,
  pluginCatalogSearchQueryKey,
  systemProviderCatalogQueryKey,
  systemProviderStatesQueryKey,
} from "@/hooks/queries/query-keys";
import type {
  SystemProviderCatalogEntry,
  SystemProviderState,
} from "@pult/server-contract";
import type { OnboardingStepId } from "./onboarding-model";
import { recordTelemetryEvent } from "./onboarding-telemetry";
import { OnboardingFlow } from "./OnboardingFlow";

const sdkCalls = vi.hoisted(() => [] as string[]);
const sdkAnswers = vi.hoisted(() => new Map<string, () => Promise<unknown>>());
const providerStateAnswers = vi.hoisted(
  () => new Map<string, () => Promise<unknown>>(),
);
const providerStateCalls = vi.hoisted(() => [] as (string | undefined)[]);

vi.mock("@/lib/sdk", () => ({
  sdk: new Proxy(
    {},
    {
      get: (_sdk, area) =>
        new Proxy(
          {},
          {
            get: (_area, method) => (args?: { providerId?: string }) => {
              const call = `${String(area)}.${String(method)}`;
              sdkCalls.push(call);
              const reply = sdkAnswers.get(call);
              if (reply) return reply();
              if (call === "system.providerStates") {
                providerStateCalls.push(args?.providerId);
                const answer = providerStateAnswers.get(args?.providerId ?? "");
                if (answer !== undefined) return answer();
              }
              return new Promise<never>(() => {});
            },
          },
        ),
    },
  ),
}));
vi.mock("@/hooks/useRealtimeSubscription", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return Object.fromEntries(
    Object.keys(actual).map((name) => [name, () => undefined]),
  );
});
vi.mock("./onboarding-telemetry", () => ({ recordTelemetryEvent: vi.fn() }));

function agentLoadFailures(): unknown[] {
  return vi
    .mocked(recordTelemetryEvent)
    .mock.calls.flatMap(([event]) =>
      event.name === "onboarding_operation" &&
      event.properties.step === "agent" &&
      event.properties.operation === "load"
        ? [event.properties.failure_reason]
        : [],
    );
}

function catalogEntry(id: string): SystemProviderCatalogEntry {
  return {
    id,
    displayName:
      id === "claude-code" ? "Claude Code" : id === "codex" ? "Codex" : id,
    pluginId: `provider-${id}`,
    pluginName: id,
    pluginEnabled: true,
    enabled: true,
    available: true,
    logoUrl: null,
    info: null,
  };
}

function providerState(
  providerId: string,
  overrides: Partial<SystemProviderState> = {},
): SystemProviderState {
  return {
    providerId,
    displayName: catalogEntry(providerId).displayName,
    status: "ready",
    statusMessage: null,
    accountEmail: null,
    planLabel: null,
    installedVersion: "2.1.0",
    minimumSupportedVersion: null,
    canInstall: true,
    canUpdate: true,
    loginCommand: "claude auth login",
    localLoginCommand: null,
    internal_DO_NOT_USE_guidedSignIn: false,
    internal_DO_NOT_USE_setupGuidePlanLabel: null,
    ...overrides,
  };
}

function renderFlow({
  initialStep,
  onClose = vi.fn(),
  catalog,
  cachedStates,
  hostStatus = "connected",
  language = "en",
}: {
  initialStep: OnboardingStepId;
  onClose?: () => void;
  catalog?: string[];
  cachedStates?: SystemProviderState[];
  hostStatus?: "connected" | "disconnected" | null;
  language?: "en" | "ru";
}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(
    hostsQueryOptions(false).queryKey,
    hostStatus === null
      ? []
      : [makeHost({ id: "host_1", name: "bee", status: hostStatus })],
  );
  if (catalog !== undefined) {
    queryClient.setQueryData(
      systemProviderCatalogQueryKey(),
      catalog.map(catalogEntry),
    );
  }
  if (cachedStates !== undefined) {
    queryClient.setQueryData(
      systemProviderStatesQueryKey({ environmentId: null, hostId: "host_1" }),
      { providers: cachedStates },
    );
  }
  const flow = (closing: boolean) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <TooltipProvider>
          <LanguageContext.Provider value={language}>
            <QuickCreateProjectProvider>
              <OnboardingFlow
                initialStep={initialStep}
                entry="first_run"
                closing={closing}
                onClose={onClose}
              />
            </QuickCreateProjectProvider>
          </LanguageContext.Provider>
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(flow(false));
  return {
    queryClient,
    setClosing: (closing: boolean) => view.rerender(flow(closing)),
    unmount: view.unmount,
  };
}

function agentRow(id: string): HTMLElement {
  const row = document.querySelector(`[data-agent-id="${id}"]`);
  if (!(row instanceof HTMLElement)) throw new Error(`No row for ${id}`);
  return row;
}

function button(name: RegExp): HTMLButtonElement {
  const element = screen.getByRole("button", { name });
  if (!(element instanceof HTMLButtonElement)) throw new Error("Not a button");
  return element;
}

type Viewport = "desktop" | "narrow window" | "phone";

function stubViewport(viewport: Viewport): void {
  const spy = vi
    .spyOn(window, "matchMedia")
    .mockImplementation((query: string) => ({
      matches:
        (viewport !== "desktop" && query === "(max-width: 767px)") ||
        (viewport === "phone" &&
          query === "(max-width: 640px) and (pointer: coarse)"),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }));
  onTestFinished(() => spy.mockRestore());
}

async function toasterPlacement(): Promise<string> {
  act(() => {
    appToast.success("Plugin installed", {
      duration: Number.POSITIVE_INFINITY,
    });
  });
  return waitFor(() => {
    const toaster = document.querySelector<HTMLElement>(
      "[data-sonner-toaster]",
    );
    if (toaster === null) throw new Error("No toaster");
    if (!toaster.textContent?.includes("Plugin installed")) {
      throw new Error("Toast not rendered in the toaster");
    }
    expect(Number(toaster.style.zIndex)).toBe(APP_OVERLAY_LAYER.toast);
    return `${toaster.dataset.yPosition}-${toaster.dataset.xPosition}`;
  });
}

function providerStateRequests(): number {
  return sdkCalls.filter((call) => call === "system.providerStates").length;
}

afterEach(() => {
  toast.dismiss();
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
  sdkCalls.length = 0;
  sdkAnswers.clear();
  providerStateAnswers.clear();
  providerStateCalls.length = 0;
});

describe("OnboardingFlow", () => {
  it("предлагает пропустить импорт без компьютера и завершает мастер", () => {
    const onClose = vi.fn();
    renderFlow({
      initialStep: "projects",
      hostStatus: null,
      language: "ru",
      onClose,
    });

    expect(screen.getByText("Компьютер не подключён")).toBeTruthy();
    expect(screen.queryByText(/Ищем недавние/u)).toBeNull();
    expect(screen.queryByRole("button", { name: "Выбрать папку" })).toBeNull();
    expect(button(/^Проверить снова$/u).disabled).toBe(false);
    fireEvent.click(button(/^Пропустить импорт$/u));
    expect(onClose).toHaveBeenCalledExactlyOnceWith("projects");
    expect(sdkCalls).not.toContain("hosts.experimental_discoverRepos");
    expect(recordTelemetryEvent).toHaveBeenCalledWith({
      name: "onboarding_finished",
      properties: {
        entry: "first_run",
        last_step: "projects",
        outcome: "skipped",
      },
    });
  });

  it("при потере связи позволяет пропустить импорт во время повторной проверки", async () => {
    const onClose = vi.fn();
    renderFlow({
      initialStep: "projects",
      hostStatus: "disconnected",
      onClose,
    });
    fireEvent.click(button(/^Check again$/u));
    await waitFor(() => expect(button(/^Checking…$/u).disabled).toBe(true));
    fireEvent.click(button(/^Skip import$/u));
    expect(onClose).toHaveBeenCalledExactlyOnceWith("projects");
    expect(sdkCalls).not.toContain("hosts.experimental_discoverRepos");
  });

  it("повторно запрашивает компьютеры и ищет проекты после подключения", async () => {
    renderFlow({ initialStep: "projects", hostStatus: null });
    expect(screen.getByText("No computer connected")).toBeTruthy();
    expect(button(/^Skip import$/u).disabled).toBe(false);
    sdkAnswers.set("hosts.list", async () => [
      makeHost({ id: "host_1", status: "connected" }),
    ]);
    sdkAnswers.set("hosts.experimental_discoverRepos", async () => ({
      repos: [],
      truncated: false,
      unreadableCount: 0,
    }));
    fireEvent.click(button(/^Check again$/u));
    expect(
      await screen.findByRole("button", { name: "Scan again" }),
    ).toBeTruthy();
    expect(
      sdkCalls.filter((call) => call === "hosts.experimental_discoverRepos"),
    ).toHaveLength(1);
    expect(screen.queryByText("Skip import")).toBeNull();
  });

  it("отличает отсутствие результата от отсутствия установки и принимает результат повторной проверки", async () => {
    const { queryClient } = renderFlow({
      initialStep: "agent",
      cachedStates: [],
      language: "ru",
    });
    const id = "spark";
    await act(async () => {
      queryClient.setQueryData(systemProviderCatalogQueryKey(), [
        {
          ...catalogEntry(id),
          info: makeProviderInfo({
            id,
            strings: {
              signInHint: "Login",
              expiredHint: "Expired",
              installUrl: "https://example.test/guide",
            },
          }),
        },
      ]);
    });
    const row = await waitFor(() => agentRow(id));
    expect(within(row).getByText("Не удалось проверить агента")).toBeTruthy();
    expect(within(row).queryByText("Не установлен")).toBeNull();
    expect(button(/^Настроить позже$/u).disabled).toBe(false);
    providerStateAnswers.set(id, async () => ({
      providers: [
        providerState(id, {
          status: "not_installed",
          installedVersion: null,
          canInstall: false,
        }),
      ],
    }));
    fireEvent.click(within(row).getByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Не установлен")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Установить" })).toBeNull();
    expect(
      screen.getByRole("link", { name: "Как установить" }).getAttribute("href"),
    ).toBe("https://example.test/guide");
    fireEvent.click(button(/^Настроить позже$/u));
    expect(button(/^Агент \(пропущено\)$/u)).toBeTruthy();
    fireEvent.click(button(/^Назад$/u));
    expect(await screen.findByText("Не установлен")).toBeTruthy();
  });

  it("учитывает явный ответ об отсутствии установки, даже если в общем списке агента нет", async () => {
    sdkAnswers.set("hosts.providerCliStatus", async () => ({
      spark: { installed: false, installAction: null },
    }));
    renderFlow({ initialStep: "agent", catalog: ["spark"], cachedStates: [] });

    expect(await screen.findByText("Not installed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
    expect(button(/^Set up later$/u).disabled).toBe(false);
  });

  it("снимает отметку о пропуске, если после возврата агент готов", async () => {
    renderFlow({ initialStep: "agent", catalog: ["spark"], cachedStates: [] });
    fireEvent.click(button(/^Set up later$/u));
    fireEvent.click(button(/^Agent \(skipped\)$/u));
    providerStateAnswers.set("spark", async () => ({
      providers: [providerState("spark")],
    }));
    fireEvent.click(button(/^Retry$/u));
    expect(await screen.findByText("Ready")).toBeTruthy();
    fireEvent.click(button(/^Continue$/u));
    expect(button(/^Agent$/u)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Agent (skipped)" }),
    ).toBeNull();
  });

  it("не считает отключённого агента готовым и разрешает отложить настройку без выбора", async () => {
    const { queryClient } = renderFlow({
      initialStep: "agent",
      cachedStates: [providerState("spark")],
    });
    await act(async () => {
      queryClient.setQueryData(systemProviderCatalogQueryKey(), [
        { ...catalogEntry("spark"), enabled: false },
      ]);
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Set up later" }),
    );
    expect(button(/^Agent \(skipped\)$/u)).toBeTruthy();
  });

  it("оставляет ссылку входа при отказе от перехода и закрывает терминал только после подтверждения", async () => {
    const session = makeTerminalSession({ id: "login" });
    sdkAnswers.set("terminals.list", async () => ({ sessions: [] }));
    sdkAnswers.set("terminals.create", async () => session);
    sdkAnswers.set("terminals.output", async () => ({
      status: "running",
      chunks: [{ dataBase64: btoa("https://example.test/authorize") }],
    }));
    renderFlow({
      initialStep: "agent",
      language: "ru",
      catalog: ["spark"],
      cachedStates: [
        providerState("spark", {
          status: "unauthenticated",
          loginCommand: "spark login",
          internal_DO_NOT_USE_guidedSignIn: true,
        }),
      ],
    });
    fireEvent.click(button(/^Войти$/u));
    const link = await screen.findByRole("link", { name: "example.test" });
    fireEvent.click(button(/^Настроить позже$/u));
    expect(screen.getByRole("dialog", { name: "Отменить вход?" })).toBeTruthy();
    fireEvent.click(button(/^Остаться$/u));
    expect(screen.getByRole("link", { name: "example.test" })).toBe(link);
    expect(sdkCalls).not.toContain("terminals.close");
    fireEvent.click(button(/^Настроить позже$/u));
    fireEvent.click(button(/^Отменить вход и продолжить$/u));
    expect(button(/^Агент \(пропущено\)$/u)).toBeTruthy();
    await waitFor(() =>
      expect(
        sdkCalls.filter((call) => call === "terminals.close"),
      ).toHaveLength(1),
    );
  });

  it("предупреждает о запуске входа даже при наличии другого готового агента", () => {
    renderFlow({
      initialStep: "agent",
      catalog: ["spark", "frost"],
      cachedStates: [
        providerState("spark", {
          status: "unauthenticated",
          loginCommand: "spark login",
        }),
        providerState("frost"),
      ],
    });
    fireEvent.click(button(/^Sign in$/u));
    fireEvent.click(button(/^Continue$/u));
    expect(
      screen.getByRole("dialog", { name: "Cancel sign-in?" }),
    ).toBeTruthy();
    fireEvent.click(button(/^Stay$/u));
    fireEvent.click(button(/^Cancel signing in to spark$/u));
    fireEvent.click(button(/^Continue$/u));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button(/^Agent$/u)).toBeTruthy();
    expect(recordTelemetryEvent).toHaveBeenCalledWith({
      name: "onboarding_step_completed",
      properties: { entry: "first_run", step: "agent" },
    });
  });

  it("не запрашивает каталог плагинов при первом запуске", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<never>(() => {})),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const { queryClient } = renderFlow({ initialStep: "agent" });

    expect(
      queryClient.getQueryState(pluginCatalogSearchQueryKey("")),
    ).toBeUndefined();
  });

  it("предлагает настроить агента позже и повторить проверку после тайм-аута", async () => {
    vi.useFakeTimers();
    renderFlow({ initialStep: "agent" });

    expect(button(/Set up later/u).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(screen.getByText("Couldn't load agents")).toBeTruthy();
    expect(button(/Set up later/u).disabled).toBe(false);
    expect(agentLoadFailures()).toEqual(["timed_out"]);

    const requestsBeforeRetry = providerStateRequests();
    fireEvent.click(button(/^Retry$/u));
    expect(providerStateRequests()).toBe(requestsBeforeRetry + 1);
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(button(/Set up later/u).disabled).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(button(/^Retry$/u)).toBeTruthy();
    expect(button(/Set up later/u).disabled).toBe(false);
    expect(agentLoadFailures()).toEqual(["timed_out"]);
  });

  it("keeps showing agents whose checks answered while slower checks are still running", async () => {
    vi.useFakeTimers();
    const { queryClient } = renderFlow({ initialStep: "agent" });
    await act(async () => {
      queryClient.setQueryData(
        hostProviderStateQueryKey({
          hostId: "host_1",
          providerId: "claude-code",
        }),
        { providers: [providerState("claude-code")] },
      );
      queryClient.setQueryData(systemProviderCatalogQueryKey(), [
        catalogEntry("claude-code"),
        catalogEntry("codex"),
      ]);
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(screen.getByText("Claude Code")).toBeTruthy();
    expect(screen.queryByText("Couldn't load agents")).toBeNull();
    expect(agentLoadFailures()).toEqual([]);
  });

  it("shows one agent whose check failed as its own row and rechecks only that agent", async () => {
    providerStateAnswers.set("claude-code", () =>
      Promise.resolve({ providers: [providerState("claude-code")] }),
    );
    providerStateAnswers.set("codex", () =>
      Promise.reject(new PultRequestTimeoutError(75_000)),
    );
    renderFlow({ initialStep: "agent", catalog: ["claude-code", "codex"] });

    const codexRow = await waitFor(() => agentRow("codex"));
    expect(within(codexRow).getByText("Didn't respond in time.")).toBeTruthy();
    expect(within(agentRow("claude-code")).getByText("Ready")).toBeTruthy();
    expect(screen.queryByText("Couldn't load agents")).toBeNull();

    const callsBeforeRetry = providerStateCalls.length;
    providerStateAnswers.set("codex", () =>
      Promise.resolve({ providers: [providerState("codex")] }),
    );
    fireEvent.click(within(codexRow).getByRole("button", { name: "Retry" }));

    await waitFor(() =>
      expect(within(agentRow("codex")).getByText("Ready")).toBeTruthy(),
    );
    expect(providerStateCalls.slice(callsBeforeRetry)).toEqual(["codex"]);
  });

  it("lets an agent the cached list could not check be retried on its own", async () => {
    renderFlow({
      initialStep: "agent",
      catalog: ["claude-code", "codex"],
      cachedStates: [
        providerState("claude-code"),
        providerState("codex", {
          status: "unknown",
          statusMessage: "Could not determine the codex version.",
        }),
      ],
    });
    providerStateAnswers.set("codex", () =>
      Promise.resolve({ providers: [providerState("codex")] }),
    );

    const codexRow = await waitFor(() => agentRow("codex"));
    expect(within(codexRow).getByText("Couldn't load agent")).toBeTruthy();
    fireEvent.click(
      within(codexRow).getByRole("button", { name: /Show details/u }),
    );
    expect(
      within(codexRow).getByText("Could not determine the codex version."),
    ).toBeTruthy();
    const retry = within(codexRow).getByRole("button", { name: "Retry" });
    expect((retry as HTMLButtonElement).disabled).toBe(false);

    const callsBeforeRetry = providerStateCalls.length;
    fireEvent.click(retry);

    await waitFor(() =>
      expect(within(agentRow("codex")).getByText("Ready")).toBeTruthy(),
    );
    expect(providerStateCalls.slice(callsBeforeRetry)).toEqual(["codex"]);
  });

  it("lets the list be retried when an offline machine's cached agents all failed", async () => {
    renderFlow({
      initialStep: "agent",
      catalog: ["claude-code", "codex"],
      hostStatus: "disconnected",
      cachedStates: [
        providerState("claude-code", { status: "unknown" }),
        providerState("codex", { status: "unknown" }),
      ],
    });

    expect(
      await screen.findByText(
        "Can't reach bee. Make sure Pult is running there, then retry.",
      ),
    ).toBeTruthy();
    const retry = button(/^Retry$/u);
    expect(retry.disabled).toBe(false);

    const callsBeforeRetry = providerStateCalls.length;
    fireEvent.click(retry);

    await waitFor(() =>
      expect(providerStateCalls.slice(callsBeforeRetry).sort()).toEqual([
        "claude-code",
        "codex",
      ]),
    );
  });

  it("says an agent couldn't load when its check fails for another reason", async () => {
    providerStateAnswers.set("claude-code", () =>
      Promise.resolve({ providers: [providerState("claude-code")] }),
    );
    providerStateAnswers.set("codex", () => Promise.reject(new Error("boom")));
    renderFlow({ initialStep: "agent", catalog: ["claude-code", "codex"] });

    const codexRow = await waitFor(() => agentRow("codex"));
    expect(within(codexRow).getByText("Couldn't load agent")).toBeTruthy();
    expect(
      within(codexRow).getByRole("button", { name: "Retry" }),
    ).toBeTruthy();
  });

  it("shows one list-wide failure when every check failed, and Retry rechecks just those agents", async () => {
    providerStateAnswers.set("", () => Promise.reject(new Error("boom")));
    providerStateAnswers.set("claude-code", () =>
      Promise.reject(new Error("boom")),
    );
    providerStateAnswers.set("codex", () => Promise.reject(new Error("boom")));
    renderFlow({ initialStep: "agent", catalog: ["claude-code", "codex"] });

    expect(await screen.findByText("Couldn't load agents")).toBeTruthy();
    expect(screen.queryByText("Couldn't load agent")).toBeNull();

    const callsBeforeRetry = providerStateCalls.length;
    fireEvent.click(button(/^Retry$/u));

    await waitFor(() =>
      expect(providerStateCalls.slice(callsBeforeRetry).sort()).toEqual([
        "claude-code",
        "codex",
      ]),
    );
  });

  it.each([
    ["narrow window", "bottom-right"],
    ["phone", "top-center"],
  ] as const)("shows toasts on a %s at %s", async (viewport, placement) => {
    stubViewport(viewport);
    render(<AppToasterView />);
    renderFlow({ initialStep: "agent" });

    expect(await toasterPlacement()).toBe(placement);
  });

  it("returns toasts to the app's narrow-window placement once the guide closes", async () => {
    stubViewport("narrow window");
    render(<AppToasterView />);
    const { unmount } = renderFlow({ initialStep: "agent" });
    expect(await toasterPlacement()).toBe("bottom-right");

    unmount();

    expect(await toasterPlacement()).toBe("top-center");
  });
});
