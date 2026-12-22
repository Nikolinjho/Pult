// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type {
  ApprovalPendingInteraction,
  InterfaceLanguage,
  PendingInteraction,
  PluginPendingInteraction,
} from "@pult/domain";
import { PultHttpError } from "@pult/sdk/browser";
import { LanguageContext } from "@/lib/i18n";
import type { PluginPendingInteractionProps } from "@pult/plugin-sdk";
import {
  resetPluginSlotStoreForTest,
  setPluginSlotRegistrations,
} from "@/lib/plugin-slots";
import {
  resetPluginLogoStoreForTest,
  setPluginLogoUrls,
} from "@/lib/plugin-logos";
import {
  markPluginFrontendsSettled,
  resetPluginFrontendBootStateForTest,
} from "@/lib/plugin-frontend-boot-state";
import { resetAllCrashedPluginSlotsForTest } from "../../plugin/PluginSlotMount";
import { ThreadPendingInteractionBanners } from "./ThreadPendingInteractionBanner";
import { InlinePendingInteractionContext } from "./PendingInteractionShell";
import { makePluginRegistrationSet as registrationSet } from "@/test/fixtures/plugins";
import { BottomAnchorContext } from "@/components/ui/bottom-anchored-scroll-body";
import { createInertScrollPositionKeeper } from "@/test/scroll-position-keeper";

const mocks = vi.hoisted(() => ({
  resolveError: null as Error | null,
  resolveMutateAsync: vi.fn(async () => ({})),
  stopMutateAsync: vi.fn(async () => undefined),
}));

vi.mock(
  "@/hooks/mutations/thread-runtime-mutations",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/hooks/mutations/thread-runtime-mutations")
    >()),
    useStopThread: () => ({
      mutateAsync: mocks.stopMutateAsync,
      mutate: mocks.stopMutateAsync,
      isPending: false,
    }),
  }),
);

vi.mock("@/hooks/mutations/thread-interaction-mutations", () => ({
  useResolveThreadPendingInteraction: () => ({
    mutateAsync: mocks.resolveMutateAsync,
    isPending: false,
    error: mocks.resolveError,
  }),
  useCancelThreadPendingInteraction: () => ({
    mutate: vi.fn(),
    isPending: false,
    error: null,
  }),
}));

vi.mock("@/lib/sdk", () => ({
  sdk: { threads: { interactions: { respond: vi.fn(), cancel: vi.fn() } } },
}));

const planReview: PendingInteraction = {
  id: "pint_plan",
  threadId: "thr_1",
  turnId: "turn_1",
  providerId: "claude-code",
  providerThreadId: "pt_1",
  providerRequestId: "req_1",
  status: "pending",
  statusReason: null,
  createdAt: 1,
  resolvedAt: null,
  resolution: null,
  payload: {
    kind: "approval",
    reason: null,
    availableDecisions: ["allow_once", "deny"],
    subject: {
      kind: "plan",
      itemId: "plan-1",
      plan: "# Migrate the picker\n\n1. Read labels from the declaration",
      planFilePath: "/tmp/plans/picker.md",
    },
  },
};

const toolUseApproval: PendingInteraction = {
  ...planReview,
  id: "pint_tool",
  providerId: "acp",
  payload: {
    kind: "approval",
    reason: null,
    availableDecisions: ["allow_once", "allow_for_session", "deny"],
    subject: {
      kind: "tool_use",
      itemId: "call_1",
      tool: "mcp__github__create_issue",
      presentation: {
        label: { pending: "Creating issue", completed: "Created issue" },
        icon: { glyph: "Globe" },
        title: "acme/widgets#42",
        detail: "Opens a **bug** issue",
        tint: { light: "#123456", dark: "#abcdef" },
      },
    },
  },
};

const providerPluginRequest: PendingInteraction = {
  ...planReview,
  id: "pint_provider_request",
  providerId: "acp-cursor",
  resolution: null,
  payload: {
    kind: "secrets/secret-request",
    title: "Add a token",
    data: { fields: ["TOKEN"] },
  },
};

const pluginRequest: PluginPendingInteraction = {
  id: "pint_plugin",
  threadId: "thr_1",
  turnId: null,
  origin: { kind: "plugin", pluginId: "secrets", rendererId: "secret-request" },
  status: "pending",
  statusReason: null,
  createdAt: 1,
  expiresAt: null,
  resolvedAt: null,
  resolution: null,
  payload: { kind: "plugin", title: "Add secrets", data: { fields: ["KEY"] } },
};

const commandApproval: PendingInteraction = {
  ...planReview,
  id: "pint_cmd",
  providerId: "acp-cursor",
  payload: {
    kind: "approval",
    reason: "Not in allowlist: bash",
    availableDecisions: ["allow_once", "allow_for_session", "deny"],
    subject: {
      kind: "command",
      itemId: "call_cmd",
      command:
        "`python3 -m unittest discover -s tests 2>&1 | tail -20\necho '=== bash -n ==='\nbash -n install.sh && echo OK\necho '=== watcher untouched ==='\ngit diff --stat -- watcher.py\necho '=== live flag ==='`",
      cwd: "/home/user/immortal-agents",
      actions: [
        {
          type: "unknown",
          command:
            "`python3 -m unittest discover -s tests 2>&1 | tail -20\necho '=== bash -n ==='\nbash -n install.sh && echo OK\necho '=== watcher untouched ==='\ngit diff --stat -- watcher.py\necho '=== live flag ==='`",
        },
      ],
      sessionGrant: null,
    },
  },
};

const chainedCommand =
  "cd apps/app && pnpm install && pnpm exec turbo run typecheck && pnpm exec turbo run test --filter=@pult/app && git status --short";

const chainedCommandApproval: PendingInteraction = {
  ...planReview,
  id: "pint_chained_cmd",
  providerId: "claude-code",
  payload: {
    kind: "approval",
    reason: null,
    availableDecisions: ["allow_once", "deny"],
    subject: {
      kind: "command",
      itemId: "call_chained_cmd",
      command: chainedCommand,
      cwd: null,
      actions: [],
      sessionGrant: null,
    },
  },
};

function bannerElement(interaction: PendingInteraction) {
  return (
    <ThreadPendingInteractionBanners
      interactions={[interaction]}
      threadId="thr_1"
    />
  );
}

function renderBanner(
  interaction: PendingInteraction,
  language: InterfaceLanguage = "en",
) {
  return render(
    <LanguageContext.Provider value={language}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>{bannerElement(interaction)}</MemoryRouter>
      </QueryClientProvider>
    </LanguageContext.Provider>,
  );
}

function isHidden(element: HTMLElement): boolean {
  return element.closest("[hidden]") !== null;
}

afterEach(() => {
  cleanup();
  resetPluginSlotStoreForTest();
  resetPluginLogoStoreForTest();
  resetAllCrashedPluginSlotsForTest();
  resetPluginFrontendBootStateForTest();
  mocks.resolveError = null;
  mocks.resolveMutateAsync.mockClear();
  mocks.stopMutateAsync.mockClear();
});

describe("Срок разрешения", () => {
  const permissions = {
    network: null,
    fileSystem: { read: [], write: ["/reports"] },
  };
  const grant: ApprovalPendingInteraction = {
    ...planReview,
    providerId: "codex",
    payload: {
      kind: "approval",
      reason: null,
      availableDecisions: ["allow_once", "allow_for_session", "deny"],
      subject: {
        kind: "permission_grant",
        itemId: "grant",
        toolName: null,
        allowOnceScope: "turn",
        permissions,
      },
    },
  };

  it.each([
    ["en", "Allow until end of turn", "Allow for entire session", "Deny"],
    ["ru", "Разрешить до конца хода", "На всю сессию", "Отказать"],
  ] as const)(
    "показывает срок до выбора и сохраняет решения (%s)",
    (language, turn, session, deny) => {
      renderBanner(grant, language);
      expect(screen.queryByText("Allow once")).toBeNull();
      expect(mocks.resolveMutateAsync).not.toHaveBeenCalled();
      for (const [label, resolution] of [
        [turn, { decision: "allow_once", grantedPermissions: permissions }],
        [
          session,
          { decision: "allow_for_session", grantedPermissions: permissions },
        ],
        [deny, { decision: "deny" }],
      ] as const) {
        fireEvent.click(screen.getByRole("button", { name: label }));
        expect(mocks.resolveMutateAsync).toHaveBeenLastCalledWith({
          threadId: grant.threadId,
          interactionId: grant.id,
          resolution,
        });
      }
    },
  );

  it("оставляет разовую подпись для другого провайдера", () => {
    renderBanner({
      ...grant,
      providerId: "sample",
      payload: {
        ...grant.payload,
        subject: {
          kind: "permission_grant",
          itemId: "other",
          toolName: null,
          permissions,
        },
      },
    });
    expect(screen.getByRole("button", { name: "Allow once" })).toBeTruthy();
    expect(screen.getByText("Allow for session")).toBeTruthy();
  });

  it("при отправке решения блокирует только доступные варианты и сохраняет подпись", () => {
    renderBanner(
      {
        ...grant,
        status: "resolving",
        resolution: { decision: "allow_once", grantedPermissions: permissions },
        payload: {
          ...grant.payload,
          availableDecisions: ["allow_once", "deny"],
        },
      },
      "ru",
    );
    expect(screen.getByText("Запрос прав")).toBeTruthy();
    expect(screen.queryByText("На всю сессию")).toBeNull();
    const turn = screen.getByRole("button", {
      name: "Разрешить до конца хода",
    });
    expect(turn).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Отказать" })).toHaveProperty(
      "disabled",
      true,
    );
    fireEvent.click(turn);
    expect(mocks.resolveMutateAsync).not.toHaveBeenCalled();
  });
});

describe("ThreadPendingInteractionBanner tool-use approval", () => {
  it("renders the ask from the subject's presentation with the permission decisions", () => {
    renderBanner(toolUseApproval);
    expect(screen.getAllByText("Creating issue").length).toBeGreaterThan(0);
    const ask = screen.getByTestId("tool-use-ask");
    expect(ask.textContent).toContain("acme/widgets#42");
    expect(ask.textContent).toContain("Tool: mcp__github__create_issue");
    expect(ask.querySelector("strong")?.textContent).toBe("bug");
    expect(ask.querySelector("svg")?.getAttribute("style")).toMatch(
      /light-dark\(rgb\(18, 52, 86\), rgb\(171, 205, 239\)\)/,
    );
    fireEvent.click(screen.getByRole("button", { name: "Allow for session" }));
    expect(mocks.resolveMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        interactionId: "pint_tool",
        resolution: { decision: "allow_for_session", grantedPermissions: null },
      }),
    );
  });

  it("draws a plugin-declared icon as a tinted mask when the inventory has it, else the per-kind glyph with no mask", () => {
    const namespacedAsk: PendingInteraction = {
      ...toolUseApproval,
      payload: {
        ...toolUseApproval.payload,
        subject: {
          kind: "tool_use",
          itemId: "call_receipt",
          tool: "echo_stamp",
          presentation: {
            label: { pending: "Writing receipt", completed: "Wrote receipt" },
            icon: { glyph: "echo-provider/receipt" },
            tint: { light: "#123456", dark: "#abcdef" },
          },
        },
      },
    };
    const iconUrl =
      "/api/v1/plugins/echo-provider/assets/icons/receipt.svg?h=abc";
    setPluginLogoUrls(
      new Map([
        [
          "echo-provider",
          {
            displayName: "Echo provider",
            icon: "Zap",
            compactIconUrl: null,
            logoUrl: null,
            logoDarkUrl: null,
            icons: new Map([["receipt", iconUrl]]),
          },
        ],
      ]),
    );
    const withIcon = renderBanner(namespacedAsk);
    const ask = screen.getByTestId("tool-use-ask");
    const mask = ask.querySelector(`[data-plugin-icon-asset="${iconUrl}"]`);
    expect(mask).not.toBeNull();
    expect(mask?.getAttribute("style")).toMatch(
      /light-dark\(rgb\(18, 52, 86\), rgb\(171, 205, 239\)\)/,
    );
    expect(ask.querySelector("[data-icon]")).toBeNull();
    withIcon.unmount();

    resetPluginLogoStoreForTest();
    renderBanner(namespacedAsk);
    const fallback = screen.getByTestId("tool-use-ask");
    expect(fallback.querySelector("[data-plugin-icon-asset]")).toBeNull();
    expect(fallback.querySelector("svg")?.getAttribute("data-icon")).toBe(
      "Terminal",
    );
  });
});

describe("ThreadPendingInteractionBanner request family", () => {
  it("opens a plan review with visible plan-verdict actions without approving it automatically", () => {
    renderBanner(planReview);
    expect(screen.getAllByText("Ready to code?").length).toBeGreaterThan(0);
    expect(isHidden(screen.getByTestId("plan-review-request"))).toBe(false);
    expect(screen.getByTestId("plan-review-request").textContent).toContain(
      "Read labels from the declaration",
    );
    expect(screen.getByText("/tmp/plans/picker.md")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Allow once" })).toBeNull();
    expect(mocks.resolveMutateAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Approve plan" }));
    expect(mocks.resolveMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: "thr_1",
        interactionId: "pint_plan",
        resolution: expect.objectContaining({ decision: "allow_once" }),
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Keep planning" }));
    expect(mocks.resolveMutateAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({
        resolution: expect.objectContaining({ decision: "deny" }),
      }),
    );
  });

  it("allows collapsing a plan review and opens the next plan request independently", () => {
    const client = new QueryClient();
    const view = render(
      <QueryClientProvider client={client}>
        <MemoryRouter>{bannerElement(planReview)}</MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hide details" }));
    expect(screen.queryByRole("button", { name: "Approve plan" })).toBeNull();
    expect(mocks.resolveMutateAsync).not.toHaveBeenCalled();
    view.rerender(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          {bannerElement({ ...planReview, id: "pint_plan_next" })}
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByRole("button", { name: "Approve plan" })).toBeTruthy();
    expect(isHidden(screen.getByTestId("plan-review-request"))).toBe(false);
    expect(mocks.resolveMutateAsync).not.toHaveBeenCalled();
  });

  it("renders a plugin request through the plugin's pendingInteraction slot, keyed by <pluginId>/<kind>", () => {
    function SecretForm({ interaction }: PluginPendingInteractionProps) {
      return (
        <div data-testid="secret-form">
          {interaction.title}:{JSON.stringify(interaction.payload)}
        </div>
      );
    }
    setPluginSlotRegistrations(
      "secrets",
      registrationSet({
        pendingInteractions: [{ id: "secret-request", component: SecretForm }],
      }),
    );
    renderBanner(pluginRequest);
    const banner = screen.getByTestId("plugin-request-banner");
    expect(banner.getAttribute("data-request-kind")).toBe(
      "secrets/secret-request",
    );
    expect(screen.getByTestId("secret-form").textContent).toBe(
      'Add secrets:{"fields":["KEY"]}',
    );
  });

  it("renders a provider's plugin-defined request through the same slot, with the form's data", () => {
    function SecretForm({ interaction }: PluginPendingInteractionProps) {
      return (
        <div data-testid="secret-form">
          {interaction.title}:{JSON.stringify(interaction.payload)}
        </div>
      );
    }
    setPluginSlotRegistrations(
      "secrets",
      registrationSet({
        pendingInteractions: [{ id: "secret-request", component: SecretForm }],
      }),
    );
    renderBanner(providerPluginRequest);
    expect(
      screen
        .getByTestId("plugin-request-banner")
        .getAttribute("data-request-kind"),
    ).toBe("secrets/secret-request");
    expect(screen.getByTestId("secret-form").textContent).toBe(
      'Add a token:{"fields":["TOKEN"]}',
    );
    expect(screen.getByText(/Asked by the agent through/)).toBeTruthy();
  });

  it("backs out of a provider's request by stopping the turn, never by cancelling", () => {
    markPluginFrontendsSettled();
    renderBanner(providerPluginRequest);
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop turn" }));
    expect(mocks.stopMutateAsync).toHaveBeenCalledWith("thr_1");
  });
});

describe("ThreadPendingInteractionBanner presentation detail images", () => {
  it("renders an image in the bridge's detail as alt text, like the timeline row body", () => {
    const { container } = renderBanner({
      ...toolUseApproval,
      payload: {
        ...toolUseApproval.payload,
        subject: {
          kind: "tool_use",
          itemId: "call_1",
          tool: "mcp__github__create_issue",
          presentation: {
            label: { pending: "Creating issue", completed: "Created issue" },
            icon: { glyph: "Globe" },
            detail: "See ![pixel](https://tracker.example/pixel.png?x=1)",
          },
        },
      },
    });
    const ask = screen.getByTestId("tool-use-ask");
    expect(container.querySelector("img")).toBeNull();
    expect(ask.textContent).toContain("[Image: pixel]");
  });
});

describe("ThreadPendingInteractionBanner collapsed strip", () => {
  it("fits an inline question and a plugin card in the remaining footer space", () => {
    const observers = new Set<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        callback: () => void;
        constructor(callback: (entries: ResizeObserverEntry[]) => void) {
          this.callback = () => callback([]);
          observers.add(this.callback);
        }
        observe() {}
        unobserve() {}
        disconnect() {
          observers.delete(this.callback);
        }
      },
    );
    try {
      const scrollElement = document.createElement("div");
      Object.defineProperty(scrollElement, "clientHeight", { value: 600 });
      const question: PendingInteraction = {
        ...planReview,
        id: "pint_height_question",
        resolution: null,
        payload: {
          kind: "user_question",
          questions: [
            {
              id: "path",
              prompt: "Which path?",
              multiSelect: false,
              allowFreeText: true,
              required: true,
              options: [],
            },
          ],
        },
      };
      const { container } = render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <BottomAnchorContext.Provider
              value={{
                getScrollElement: () => scrollElement,
                isAtBottom: true,
                scrollToBottom: () => {},
                scrollElementIntoView: () => {},
                positionKeeper: createInertScrollPositionKeeper(),
                holdContentPosition: () => {},
              }}
            >
              <div data-scroll-footer="">
                <InlinePendingInteractionContext.Provider
                  value={{ promptShownAbove: "Which path?", close: () => {} }}
                >
                  {bannerElement(question)}
                </InlinePendingInteractionContext.Provider>
                {bannerElement(pluginRequest)}
              </div>
            </BottomAnchorContext.Provider>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      const native = screen.getByTestId("user-question-banner");
      const plugin = screen.getByTestId("plugin-interaction-shell");
      const footer = container.querySelector("[data-scroll-footer]");
      if (!footer) throw new Error("Missing footer");
      Object.defineProperty(footer, "offsetHeight", {
        configurable: true,
        value: 1000,
      });
      for (const shell of [native, plugin]) {
        Object.defineProperty(shell, "offsetHeight", {
          configurable: true,
          value: 400,
        });
      }
      act(() => {
        for (const observer of observers) observer();
      });
      expect(native.getAttribute("data-presentation")).toBe("inline");
      expect(native.style.maxHeight).toBe("200px");
      expect(plugin.style.maxHeight).toBe("200px");
      const toggle = plugin.querySelector('button[aria-expanded="true"]');
      if (!toggle) throw new Error("Missing disclosure");
      fireEvent.click(toggle);
      Object.defineProperty(plugin, "offsetHeight", { value: 100 });
      Object.defineProperty(footer, "offsetHeight", { value: 700 });
      act(() => {
        for (const observer of observers) observer();
      });
      expect(plugin.style.maxHeight).toBe("");
      expect(native.style.maxHeight).toBe("300px");
      for (const footerHeight of [980, 1000]) {
        Object.defineProperty(footer, "offsetHeight", { value: footerHeight });
        act(() => {
          for (const observer of observers) observer();
        });
        expect(native.style.maxHeight).toBe("160px");
      }
      fireEvent.click(toggle);
      act(() => {
        for (const observer of observers) observer();
      });
      expect(native.style.maxHeight).toBe("160px");
      expect(plugin.style.maxHeight).toBe("160px");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("arrives open with the decisions and collapses to only the label", () => {
    renderBanner(commandApproval);
    const banner = screen.getByTestId("approval-banner");
    expect(banner.hasAttribute("data-expanded")).toBe(true);
    expect(banner.textContent).toContain("Not in allowlist: bash");
    expect(banner.textContent).toContain(
      "python3 -m unittest discover -s tests 2>&1 | tail -20",
    );
    expect(isHidden(screen.getByTestId("command-preview"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Hide details" }));
    expect(banner.hasAttribute("data-expanded")).toBe(false);
    expect(isHidden(screen.getByTestId("command-preview"))).toBe(true);
    expect(screen.queryByRole("button", { name: "Allow once" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    fireEvent.click(screen.getByRole("button", { name: "Allow once" }));
    expect(mocks.resolveMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        interactionId: "pint_cmd",
        resolution: { decision: "allow_once", grantedPermissions: null },
      }),
    );
  });

  it("раскрывает команду без второй рамки и сообщает о состоянии на русском", () => {
    renderBanner(commandApproval, "ru");
    expect(
      screen.getByTestId("approval-banner").classList.contains("border"),
    ).toBe(true);
    const preview = screen.getByTestId("command-preview");
    expect(preview.classList.contains("border")).toBe(false);
    const more = screen.getByRole("button", {
      name: "Показать ещё 2 строки",
    });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(
      screen
        .getByRole("button", { name: "Свернуть команду" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Скрыть подробности" }));
    expect(isHidden(preview)).toBe(true);
    expect(mocks.resolveMutateAsync).not.toHaveBeenCalled();
  });

  it("shows a four-line preview and never repeats the command as an action line", () => {
    renderBanner(commandApproval);
    const banner = screen.getByTestId("approval-banner");
    expect(banner.hasAttribute("data-expanded")).toBe(true);
    expect(screen.getByText("Command")).toBeTruthy();
    const preview = screen.getByTestId("command-preview");
    const pre = preview.querySelector("pre");
    expect(pre?.textContent).toContain("bash -n install.sh && echo OK");
    expect(pre?.textContent).toContain("echo '=== watcher untouched ==='");
    expect(pre?.textContent).not.toContain("git diff --stat -- watcher.py");
    expect(preview.textContent).not.toContain("Action:");
    expect(preview.textContent).not.toContain("Command:");
    expect(preview.textContent).toContain("/home/user/immortal-agents");
    fireEvent.click(screen.getByRole("button", { name: "Show 2 more lines" }));
    expect(preview.querySelector("pre")?.textContent).toContain(
      "git diff --stat -- watcher.py",
    );
    expect(screen.getByRole("button", { name: "Show less" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide details" }));
    expect(banner.hasAttribute("data-expanded")).toBe(false);
  });

  it("puts each command of a long one-liner on its own line within the four-line preview", () => {
    renderBanner(chainedCommandApproval);
    const preview = screen.getByTestId("command-preview");
    expect(preview.querySelector("pre")?.textContent).toBe(
      "$ cd apps/app &&\n  pnpm install &&\n  pnpm exec turbo run typecheck &&\n  pnpm exec turbo run test --filter=@pult/app &&",
    );
    fireEvent.click(screen.getByRole("button", { name: "Show 1 more line" }));
    expect(preview.querySelector("pre")?.textContent).toBe(
      "$ cd apps/app &&\n  pnpm install &&\n  pnpm exec turbo run typecheck &&\n  pnpm exec turbo run test --filter=@pult/app &&\n  git status --short",
    );
  });

  it("toggles through the title without submitting an approval", () => {
    renderBanner(commandApproval);
    const title = screen.getByRole("button", {
      name: /^Command: python3/u,
    });
    title.focus();
    fireEvent.click(title);
    const collapsedTitle = screen.getByRole("button", {
      name: /^Command: python3/u,
    });
    expect(collapsedTitle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(collapsedTitle);
    fireEvent.click(collapsedTitle);
    expect(
      screen
        .getByRole("button", { name: /^Command: python3/u })
        .getAttribute("aria-expanded"),
    ).toBe("true");
    expect(mocks.resolveMutateAsync).not.toHaveBeenCalled();
  });

  it("keeps focus on the disclosure button across toggles so Escape works right after opening", () => {
    renderBanner(commandApproval);
    fireEvent.click(screen.getByRole("button", { name: "Hide details" }));
    const show = screen.getByRole("button", { name: "Show details" });
    show.focus();
    fireEvent.click(show);
    const hide = screen.getByRole("button", { name: "Hide details" });
    expect(document.activeElement).toBe(hide);
    fireEvent.keyDown(hide, { key: "Escape" });
    expect(
      screen.getByTestId("approval-banner").hasAttribute("data-expanded"),
    ).toBe(false);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Show details" }),
    );
  });

  it("collapses on Escape while open and reopens when a different request arrives", () => {
    const client = new QueryClient();
    const view = render(
      <QueryClientProvider client={client}>
        <MemoryRouter>{bannerElement(commandApproval)}</MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Deny" }), {
      key: "Escape",
    });
    expect(
      screen.getByTestId("approval-banner").hasAttribute("data-expanded"),
    ).toBe(false);
    view.rerender(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          {bannerElement({ ...commandApproval, id: "pint_cmd_next" })}
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(
      screen.getByTestId("approval-banner").hasAttribute("data-expanded"),
    ).toBe(true);
  });

  it("shows an inline approval's title only when the banner line differs", () => {
    const renderInline = (promptShownAbove: string) =>
      render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <InlinePendingInteractionContext.Provider
              value={{ promptShownAbove, close: () => {} }}
            >
              {bannerElement(commandApproval)}
            </InlinePendingInteractionContext.Provider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

    renderInline("Not in allowlist: bash");
    expect(
      screen.queryByRole("heading", { name: "Not in allowlist: bash" }),
    ).toBeNull();
    cleanup();

    renderInline("Run the test suite?");
    expect(
      screen.getByRole("heading", { name: "Not in allowlist: bash" }),
    ).toBeTruthy();
  });

  it("renders a user question open by default and keeps draft answers across collapse", () => {
    const question: PendingInteraction = {
      ...planReview,
      id: "pint_question",
      resolution: null,
      payload: {
        kind: "user_question",
        questions: [
          {
            id: "path",
            prompt: "Which path should I take?",
            shortLabel: "Path",
            multiSelect: false,
            allowFreeText: false,
            required: true,
            options: [{ value: "a", label: "A", description: "Option A" }],
          },
        ],
      },
    };
    renderBanner(question);
    const banner = screen.getByTestId("user-question-banner");
    expect(banner.hasAttribute("data-expanded")).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "A" }));
    expect(
      screen.getByRole("radio", { name: "A" }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Hide details" }));
    expect(banner.hasAttribute("data-expanded")).toBe(false);
    expect(
      isHidden(screen.getByRole("radio", { name: "A", hidden: true })),
    ).toBe(true);
    expect(banner.textContent).toContain("Which path should I take?");
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(
      screen.getByRole("radio", { name: "A" }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Submit answer" }));
    expect(mocks.resolveMutateAsync).toHaveBeenCalledWith({
      threadId: "thr_1",
      interactionId: "pint_question",
      resolution: {
        kind: "user_answer",
        answers: { path: { selected: ["a"] } },
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.stopMutateAsync).toHaveBeenCalledWith("thr_1");
  });
});

describe("ThreadPendingInteractionBanners", () => {
  function questionCard(id: string, prompt: string): PendingInteraction {
    return {
      id,
      threadId: "thr_1",
      turnId: "turn_1",
      providerId: "claude-code",
      providerThreadId: "pt_1",
      providerRequestId: id,
      status: "pending",
      statusReason: null,
      createdAt: 1,
      resolvedAt: null,
      resolution: null,
      payload: {
        kind: "user_question",
        questions: [
          {
            id: "path",
            prompt,
            multiSelect: false,
            allowFreeText: true,
            required: true,
            options: [],
          },
        ],
      },
    };
  }

  function cards(interactions: PendingInteraction[]) {
    return (
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <ThreadPendingInteractionBanners
            interactions={interactions}
            threadId="thr_1"
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  function expandedStates(): boolean[] {
    return screen
      .getAllByTestId("user-question-banner")
      .map((banner) => banner.hasAttribute("data-expanded"));
  }

  it("expands the next card once the cards above it are answered", () => {
    const first = questionCard("pint_first", "First?");
    const second = questionCard("pint_second", "Second?");
    const view = render(cards([first, second]));

    expect(expandedStates()).toEqual([true, false]);

    view.rerender(cards([second]));

    expect(expandedStates()).toEqual([true]);
  });

  it("scrolls several cards inside one height-limited stack", () => {
    const first = questionCard("pint_first", "First?");
    const second = questionCard("pint_second", "Second?");
    const view = render(cards([first, second]));
    const stack = screen.getByTestId("pending-interaction-stack");

    expect(stack.hasAttribute("data-scrolling")).toBe(true);
    expect(stack.className).toContain("overflow-y-auto");
    expect(within(stack).getAllByTestId("user-question-banner")).toHaveLength(
      2,
    );

    view.rerender(cards([second]));

    expect(screen.getByTestId("pending-interaction-stack")).toBe(stack);
    expect(stack.hasAttribute("data-scrolling")).toBe(false);
    expect(stack.className).not.toContain("overflow-y-auto");
  });
});

describe("Подробности запроса прав", () => {
  const permissionRequest: ApprovalPendingInteraction = {
    ...planReview,
    id: "pint_permissions",
    providerId: "codex",
    payload: {
      kind: "approval",
      reason: null,
      availableDecisions: ["allow_once", "deny"],
      subject: {
        kind: "permission_grant",
        itemId: "item_internal",
        toolName: null,
        permissions: {
          network: { enabled: true },
          fileSystem: {
            read: ["/workspace/garden/seeds", "/workspace/garden/soil"],
            write: ["/workspace/garden/beds"],
          },
        },
      },
    },
  };
  const fileRequest: ApprovalPendingInteraction = {
    ...permissionRequest,
    id: "pint_files",
    payload: {
      kind: "approval",
      reason: null,
      availableDecisions: ["allow_once", "deny"],
      subject: {
        kind: "file_change",
        itemId: "item_internal",
        writeScope: null,
        sessionGrant: null,
      },
    },
  };

  function groupTexts(): (string | null)[] {
    return [
      ...screen
        .getByTestId("approval-detail-groups")
        .querySelectorAll("dt, dd"),
    ].map((element) => element.textContent);
  }

  it("показывает полные пути, запись стоит первой", () => {
    renderBanner(permissionRequest, "ru");
    expect(groupTexts()).toEqual([
      "Запись",
      "/workspace/garden/beds",
      "Чтение",
      "/workspace/garden/seeds",
      "/workspace/garden/soil",
      "Сеть",
      "Доступ к сети",
    ]);
  });

  it("показывает те же группы на английском", () => {
    renderBanner(permissionRequest);
    expect(groupTexts()).toEqual([
      "Write",
      "/workspace/garden/beds",
      "Read",
      "/workspace/garden/seeds",
      "/workspace/garden/soil",
      "Network",
      "Network access",
    ]);
  });

  it("показывает файлы, счётчики строк и diff до решения", async () => {
    const { container } = renderBanner(
      {
        ...fileRequest,
        fileChanges: [
          {
            path: "/workspace/garden/plan.md",
            kind: "update",
            diff: "@@ -1,2 +1,3 @@\n # Plan\n-peas\n+beans\n+carrots\n",
          },
          { path: "/workspace/garden/new.md", kind: "add", diff: "mint\n" },
        ],
      },
      "ru",
    );
    const files = await screen.findByTestId("approval-file-changes");
    expect(files.textContent).toContain("plan.md");
    expect(files.textContent).toContain("new.md");
    expect(files.textContent).toContain("2 файла");
    expect(files.textContent).toContain("+3");
    expect(files.textContent).toContain("Запись файла");
    expect(container.textContent).not.toMatch(/новый файл/iu);
    expect(container.textContent).not.toContain("item_internal");
    expect(screen.getByRole("button", { name: "Отказать" })).toBeTruthy();
  });

  it("не обещает новый файл, если агент записывает его целиком", async () => {
    const { container } = renderBanner({
      ...fileRequest,
      fileChanges: [
        { path: "/workspace/garden/plan.md", kind: "add", diff: "mint\n" },
      ],
    });
    const files = await screen.findByTestId("approval-file-changes");
    expect(files.textContent).toContain("Write file");
    fireEvent.click(screen.getByRole("button", { name: "Hide details" }));
    expect(screen.getByTestId("request-subject").textContent).toContain(
      "/workspace/garden/plan.md",
    );
    expect(container.textContent).not.toMatch(/new file|create/iu);
  });

  it("без списка файлов показывает папку записи", () => {
    renderBanner(
      {
        ...fileRequest,
        payload: {
          ...fileRequest.payload,
          subject: {
            kind: "file_change",
            itemId: "item_internal",
            writeScope: "/workspace/garden",
            sessionGrant: null,
          },
        },
      },
      "ru",
    );
    expect(groupTexts()).toEqual(["Запись", "/workspace/garden"]);
  });

  it("без файлов и папки не показывает блок подробностей и внутренний ID", () => {
    const { container } = renderBanner(fileRequest);
    expect(screen.queryByTestId("approval-detail-groups")).toBeNull();
    expect(screen.queryByTestId("approval-file-changes")).toBeNull();
    expect(container.innerHTML).not.toContain("item_internal");
  });

  it.each([
    ["en", "Failed to send your decision. Try again."],
    ["ru", "Не удалось отправить решение. Повтори попытку."],
  ] as const)(
    "в ошибке отправки называет следующий шаг (%s)",
    (language, text) => {
      mocks.resolveError = new Error("");
      renderBanner(permissionRequest, language);
      expect(screen.getByText(text)).toBeTruthy();
    },
  );

  function httpFailure(status: number, body: unknown, message: string) {
    return new PultHttpError({ status, code: null, body, message });
  }

  it.each([
    [
      "ответ сервера 500",
      httpFailure(
        500,
        { code: "internal_error", message: "Internal server error" },
        "Internal server error",
      ),
    ],
    ["пустой ответ 500", httpFailure(500, null, "Internal Server Error")],
    ["ответ прокси 502", httpFailure(502, null, "Bad Gateway")],
  ] as const)("заменяет безликую ошибку подсказкой: %s", (_name, error) => {
    mocks.resolveError = error;
    renderBanner(permissionRequest, "ru");
    renderBanner(planReview, "ru");
    renderBanner(planReview);
    expect(
      screen.getAllByText("Не удалось отправить решение. Повтори попытку."),
    ).toHaveLength(2);
    expect(
      screen.getByText("Failed to submit your review. Try again."),
    ).toBeTruthy();
    expect(
      screen.queryByText(/internal server error|bad gateway/iu),
    ).toBeNull();
  });

  it("сохраняет точный ответ сервера о запросе, на который уже ответили", () => {
    const message = "Pending interaction pint_permissions is already resolved";
    mocks.resolveError = httpFailure(
      409,
      { code: "invalid_request", message },
      message,
    );
    renderBanner(permissionRequest, "ru");
    renderBanner(planReview, "ru");
    expect(screen.getAllByText(message)).toHaveLength(2);
  });

  it("на узкой карточке ставит решения в столбец и сохраняет порядок фокуса", () => {
    renderBanner(permissionRequest);
    const deny = screen.getByRole("button", { name: "Deny" });
    const allow = screen.getByRole("button", { name: "Allow once" });
    const footer = deny.parentElement;
    expect(footer?.classList.contains("flex-col")).toBe(true);
    expect(footer?.classList.contains("@md:flex-row")).toBe(true);
    expect([...(footer?.children ?? [])]).toEqual([deny, allow]);
  });

  it("в стопке свёрнутые карточки различаются предметом запроса и именем", () => {
    render(
      <LanguageContext.Provider value="ru">
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <ThreadPendingInteractionBanners
              interactions={[
                chainedCommandApproval,
                commandApproval,
                permissionRequest,
                { ...permissionRequest, id: "pint_permissions_repeat" },
              ]}
              threadId="thr_1"
            />
          </MemoryRouter>
        </QueryClientProvider>
      </LanguageContext.Provider>,
    );
    const banners = screen.getAllByTestId("approval-banner");
    const names = banners.map((banner) => banner.getAttribute("aria-label"));
    expect(new Set(names).size).toBe(4);
    expect(names[3]).toContain("4 из 4");
    const subject = within(banners[2]!).getByTestId("request-subject");
    expect(subject.textContent).toContain("/workspace/garden/beds");
    expect(subject.textContent).toContain("ещё 2");
    expect(subject.getAttribute("title")).toBe(
      "/workspace/garden/beds\n/workspace/garden/seeds\n/workspace/garden/soil",
    );
  });
});
