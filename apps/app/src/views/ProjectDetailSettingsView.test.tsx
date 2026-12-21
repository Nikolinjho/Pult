// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  DEFAULT_PROJECT_GIT_SETTINGS,
  type Host,
  type ProjectExecutionDefaults,
  type ProjectGitSettings,
} from "@pult/domain";
import { createDeferredPromise } from "@pult/test-helpers";
import { makeHost } from "@pult/test-helpers/domain-fixtures";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_SEARCH_ANCHOR_STATE_KEY } from "@/components/settings/settings-search";
import { LanguageContext } from "@/lib/i18n";
import { sdk } from "@/lib/sdk";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import { makeSystemConfig } from "@/test/fixtures/system-config";
import { SETTINGS_PROJECT_ROUTE_PATH } from "@/lib/route-paths";
import { ProjectDetailSettingsView } from "./ProjectDetailSettingsView";

vi.mock("@/lib/sdk", () => ({
  sdk: {
    hosts: {
      cloneDefaultPath: vi.fn(),
      directory: vi.fn(),
      list: vi.fn(),
      pathsExist: vi.fn(),
      pickFolder: vi.fn(),
    },
    projects: {
      defaultExecutionOptions: vi.fn(),
      git: { settings: vi.fn(), defaultBranchStatus: vi.fn() },
      delete: vi.fn(),
      sources: { add: vi.fn(), delete: vi.fn(), update: vi.fn() },
      update: vi.fn(),
    },
    system: { config: vi.fn() },
  },
}));

vi.mock("@/lib/ws", () => ({
  wsManager: { subscribe: vi.fn(), unsubscribe: vi.fn() },
}));

vi.mock("@/hooks/useHostDaemon", () => ({
  useHostDaemon: () => ({
    localDaemonHostId: "host_primary",
    localHostId: "host_primary",
    hasDaemon: true,
    supportsNativeFolderPicker: false,
    platform: "darwin",
    isLocalDaemonHost: (hostId: string | null) => hostId === "host_primary",
  }),
}));

const NOW = Date.now();

function host(overrides: Partial<Host> & Pick<Host, "id" | "name">): Host {
  return makeHost({ lastSeenAt: NOW, ...overrides });
}

const primaryHost = host({ id: "host_primary", name: "MacBook Pro" });
const remoteHost = host({ id: "host_remote", name: "dev-vm" });
const offlineHost = host({
  id: "host_offline",
  name: "old-laptop",
  status: "disconnected",
});

interface SourceFixture {
  hostId: string;
  path: string;
}

function stubSidebarBootstrapFetch(
  sources: SourceFixture[],
  options: { status?: number; projectId?: string } = {},
): void {
  const projectId = options.projectId ?? "proj_pult";
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            sections: [],
            projects: [
              {
                id: projectId,
                kind: "standard",
                name: "pult",
                gitRemoteUrl: "git@github.com:acme/widgets.git",
                createdAt: NOW - 86_400_000,
                updatedAt: NOW,
                sources: sources.map((source, index) => ({
                  id: `src_${index}`,
                  projectId,
                  type: "local_path",
                  hostId: source.hostId,
                  path: source.path,
                  isDefault: index === 0,
                  createdAt: NOW,
                  updatedAt: NOW,
                })),
                defaultExecutionOptions: null,
                threads: [{ id: "thr_1", projectId }],
              },
            ],
            personalProject: {
              id: "proj_personal",
              kind: "personal",
              name: "Personal",
              gitRemoteUrl: null,
              createdAt: NOW,
              updatedAt: NOW,
              sources: [],
              defaultExecutionOptions: null,
              threads: [],
            },
          }),
          {
            status: options.status ?? 200,
            headers: { "content-type": "application/json" },
          },
        ),
    ),
  );
}

function renderView(projectId = "proj_pult", language: "en" | "ru" = "en") {
  const { wrapper } = createQueryClientTestHarness();
  return render(
    <MemoryRouter initialEntries={[`/settings/projects/${projectId}`]}>
      <Routes>
        <Route
          path={SETTINGS_PROJECT_ROUTE_PATH}
          element={
            <LanguageContext.Provider value={language}>
              <ProjectDetailSettingsView />
            </LanguageContext.Provider>
          }
        />
        <Route path="/settings/projects" element={<p>Projects list</p>} />
      </Routes>
    </MemoryRouter>,
    { wrapper },
  );
}

beforeEach(() => {
  vi.mocked(sdk.system.config).mockResolvedValue(
    makeSystemConfig({
      primaryHostId: "host_primary",
      primaryHostPlatform: "darwin",
    }),
  );
  vi.mocked(sdk.hosts.list).mockResolvedValue([
    primaryHost,
    remoteHost,
    offlineHost,
  ]);
  vi.mocked(sdk.hosts.pathsExist).mockResolvedValue({ existence: {} });
  vi.mocked(sdk.hosts.cloneDefaultPath).mockResolvedValue({
    path: "/home/me/pult",
  });
  vi.mocked(sdk.projects.defaultExecutionOptions).mockResolvedValue(null);
  vi.mocked(sdk.projects.git.settings).mockResolvedValue(
    DEFAULT_PROJECT_GIT_SETTINGS,
  );
  vi.mocked(sdk.projects.git.defaultBranchStatus).mockImplementation(
    async ({ projectId }) => ({
      projectId,
      enabled: false,
      interval: "15m",
      nextRunAt: null,
      checkouts: [],
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("ProjectDetailSettingsView", () => {
  it.each([
    ["en", "Branch name pattern"],
    ["ru", "Шаблон имени ветки"],
  ] as const)(
    "прокручивает страницу к найденному параметру и фокусирует поле после загрузки (%s)",
    async (language, label) => {
      const projectId = "proj_maple";
      stubSidebarBootstrapFetch([], { projectId });
      const settings = createDeferredPromise<ProjectGitSettings>();
      vi.mocked(sdk.projects.git.settings).mockReturnValueOnce(
        settings.promise,
      );
      const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
      const { wrapper } = createQueryClientTestHarness();
      render(
        <LanguageContext.Provider value={language}>
          <MemoryRouter initialEntries={["/settings"]}>
            <Link
              to={`/settings/projects/${projectId}`}
              state={{
                [SETTINGS_SEARCH_ANCHOR_STATE_KEY]: "Branch name pattern",
              }}
            >
              {label}
            </Link>
            <Routes>
              <Route path="/settings" element={null} />
              <Route
                path={SETTINGS_PROJECT_ROUTE_PATH}
                element={<ProjectDetailSettingsView />}
              />
            </Routes>
          </MemoryRouter>
        </LanguageContext.Provider>,
        { wrapper },
      );
      fireEvent.click(screen.getByRole("link", { name: label }));
      const loading = await screen.findByRole("textbox", { name: label });
      expect(loading.hasAttribute("disabled")).toBe(true);
      expect(loading.getAttribute("aria-invalid")).toBe("false");
      expect(loading.getAttribute("aria-describedby")).toBeNull();
      const row = loading.closest("[data-settings-anchor]");
      await waitFor(() => expect(scroll.mock.contexts).toContain(row));
      expect(scroll).toHaveBeenCalledWith({ block: "center" });
      settings.resolve(DEFAULT_PROJECT_GIT_SETTINGS);
      const field = await screen.findByDisplayValue(
        DEFAULT_PROJECT_GIT_SETTINGS.branchNamePattern,
      );
      await waitFor(() => expect(document.activeElement).toBe(field));
      expect(field.getAttribute("aria-label")).toBe(label);
    },
  );

  it.each([
    [
      "ru",
      "Повторить загрузку параметров тредов",
      "Повторить загрузку настроек Git",
      "Повторить загрузку статуса ветки",
      "Добавь <slug> в шаблон.",
      "Выкл.",
    ],
    [
      "en",
      "Retry loading thread defaults",
      "Retry loading Git settings",
      "Retry loading branch status",
      "Pattern must include <slug>",
      "Off",
    ],
  ] as const)(
    "повторяет только выбранный запрос и сохраняет незавершённый шаблон (%s)",
    async (
      language,
      retryDefaults,
      retrySettings,
      retryStatus,
      validation,
      status,
    ) => {
      const projectId = "proj_spruce";
      stubSidebarBootstrapFetch([], { projectId });
      const failure = new Error("offline");
      vi.mocked(sdk.projects.defaultExecutionOptions).mockRejectedValueOnce(
        failure,
      );
      vi.mocked(sdk.projects.git.settings).mockRejectedValueOnce(failure);
      vi.mocked(sdk.projects.git.defaultBranchStatus).mockRejectedValueOnce(
        failure,
      );
      renderView(projectId, language);
      fireEvent.click(
        await screen.findByRole("button", { name: retrySettings }),
      );
      const input = await screen.findByDisplayValue(
        DEFAULT_PROJECT_GIT_SETTINGS.branchNamePattern,
      );
      fireEvent.change(input, { target: { value: "topic/" } });
      const warning = screen.getByText(validation);
      expect(warning.getAttribute("role")).toBe("alert");
      expect(input.getAttribute("aria-describedby")).toBe(warning.id);
      expect(sdk.projects.defaultExecutionOptions).toHaveBeenCalledTimes(1);
      expect(sdk.projects.git.defaultBranchStatus).toHaveBeenCalledTimes(1);
      fireEvent.click(await screen.findByRole("button", { name: retryStatus }));
      expect(await screen.findByText(status)).toBeDefined();
      fireEvent.click(screen.getByRole("button", { name: retryDefaults }));
      await waitFor(() =>
        expect(
          screen.queryByRole("button", { name: retryDefaults }),
        ).toBeNull(),
      );
      expect(sdk.projects.defaultExecutionOptions).toHaveBeenCalledTimes(2);
      expect(sdk.projects.git.defaultBranchStatus).toHaveBeenCalledTimes(2);
      expect(sdk.projects.git.settings).toHaveBeenCalledTimes(2);
      expect(screen.getByDisplayValue("topic/")).toBe(input);
      fireEvent.keyDown(input, { key: "Escape" });
      expect(input.getAttribute("aria-describedby")).toBeNull();
      expect(screen.queryByText(validation)).toBeNull();
    },
  );

  it("keeps checkout counts in sync with the show-all machine toggle", async () => {
    const sandbox = host({
      id: "host_sandbox",
      name: "Sandbox",
      type: "ephemeral",
    });
    vi.mocked(sdk.hosts.list).mockResolvedValue([
      primaryHost,
      remoteHost,
      sandbox,
    ]);
    stubSidebarBootstrapFetch(
      [primaryHost, remoteHost, sandbox].map((machine) => ({
        hostId: machine.id,
        path: `/repos/${machine.id}`,
      })),
    );
    renderView();
    await screen.findByRole("heading", { name: "pult" });
    expect(screen.getByText(/2 of 2 machines/)).toBeDefined();
    expect(screen.queryByRole("link", { name: sandbox.name })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all machines" }));
    expect(screen.getByText(/3 of 3 machines/)).toBeDefined();
    expect(screen.getByRole("link", { name: sandbox.name })).toBeDefined();
    fireEvent.click(
      screen.getByRole("button", { name: "Show fewer machines" }),
    );
    expect(screen.getByText(/2 of 2 machines/)).toBeDefined();
    expect(screen.queryByRole("link", { name: sandbox.name })).toBeNull();
  });

  it("lists every paired machine with its checkout or a set-up action", async () => {
    stubSidebarBootstrapFetch([
      { hostId: "host_primary", path: "/Users/me/pult" },
    ]);

    renderView();

    expect(await screen.findByRole("heading", { name: "pult" })).toBeDefined();
    expect(screen.getByText("/Users/me/pult")).toBeDefined();
    expect(
      screen.getByText("github.com/acme/widgets · 1 of 3 machines · 1 thread"),
    ).toBeDefined();
    expect(screen.getAllByText("Not set up on this machine")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Set up" })).toBeDefined();
    expect(
      screen.getByRole("button", { name: "Offline" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(
      screen.getByRole("link", { name: "dev-vm" }).getAttribute("href"),
    ).toBe("/settings/machines/host_remote");
  });

  it("opens the machine setup dialog for a remote machine", async () => {
    stubSidebarBootstrapFetch([
      { hostId: "host_primary", path: "/Users/me/pult" },
    ]);

    renderView();
    fireEvent.click(await screen.findByRole("button", { name: "Set up" }));

    expect(await screen.findByText("Set up pult on dev-vm")).toBeDefined();
  });

  it("opens the path dialog when the local machine has no checkout", async () => {
    stubSidebarBootstrapFetch([
      { hostId: "host_remote", path: "/home/me/pult" },
    ]);

    renderView();
    fireEvent.click(await screen.findByRole("button", { name: "Set up" }));

    expect(await screen.findByText("Add project source")).toBeDefined();
  });

  it("refuses to remove the last checkout but removes an extra one", async () => {
    stubSidebarBootstrapFetch([
      { hostId: "host_primary", path: "/Users/me/pult" },
      { hostId: "host_remote", path: "/home/me/pult" },
    ]);
    vi.mocked(sdk.projects.sources.delete).mockResolvedValue({
      ok: true,
      progress: "complete",
    });

    renderView();
    fireEvent.pointerDown(
      await screen.findByRole("button", { name: "dev-vm checkout actions" }),
      { button: 0 },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Remove checkout" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: /^Remove/ }));

    await waitFor(() =>
      expect(sdk.projects.sources.delete).toHaveBeenCalledWith({
        projectId: "proj_pult",
        sourceId: "src_1",
      }),
    );
  });

  it("changes the folder of a checkout on another machine", async () => {
    stubSidebarBootstrapFetch([
      { hostId: "host_primary", path: "/Users/me/pult" },
      { hostId: "host_remote", path: "/home/me/pult" },
    ]);
    vi.mocked(sdk.hosts.directory).mockResolvedValue({
      directory: "/home/me/pult",
      parent: "/home/me",
      entries: [],
      roots: ["/"],
    });

    renderView();
    fireEvent.pointerDown(
      await screen.findByRole("button", { name: "dev-vm checkout actions" }),
      { button: 0 },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Change folder" }),
    );

    expect(
      await screen.findByText(
        "Browse to the project folder on dev-vm, or edit the path directly.",
      ),
    ).toBeDefined();
    await waitFor(() =>
      expect(sdk.hosts.directory).toHaveBeenCalledWith(
        expect.objectContaining({ hostId: "host_remote" }),
      ),
    );
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Save path" })
          .hasAttribute("disabled"),
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save path" }));

    await waitFor(() =>
      expect(sdk.projects.sources.update).toHaveBeenCalledWith({
        projectId: "proj_pult",
        sourceId: "src_1",
        type: "local_path",
        path: "/home/me/pult",
      }),
    );
  });

  it("disables changing the folder on an offline machine", async () => {
    stubSidebarBootstrapFetch([
      { hostId: "host_primary", path: "/Users/me/pult" },
      { hostId: "host_offline", path: "/home/old/pult" },
    ]);

    renderView();
    fireEvent.pointerDown(
      await screen.findByRole("button", {
        name: "old-laptop checkout actions",
      }),
      { button: 0 },
    );

    const changeFolder = await screen.findByRole("menuitem", {
      name: "Change folder",
    });
    expect(changeFolder.getAttribute("aria-disabled")).toBe("true");
  });

  it("disables removal when the project has a single checkout", async () => {
    stubSidebarBootstrapFetch([
      { hostId: "host_primary", path: "/Users/me/pult" },
    ]);

    renderView();
    fireEvent.pointerDown(
      await screen.findByRole("button", {
        name: "MacBook Pro checkout actions",
      }),
      { button: 0 },
    );

    const remove = await screen.findByRole("menuitem", {
      name: "Remove checkout",
    });
    expect(remove.getAttribute("aria-disabled")).toBe("true");
  });

  it("shows derived thread defaults when the project has run threads", async () => {
    stubSidebarBootstrapFetch([
      { hostId: "host_primary", path: "/Users/me/pult" },
    ]);
    const defaults: ProjectExecutionDefaults = {
      providerId: "codex",
      model: "gpt-6-astra",
      serviceTier: "default",
      reasoningLevel: "medium",
      permissionMode: "auto",
    };
    vi.mocked(sdk.projects.defaultExecutionOptions).mockResolvedValue(defaults);

    renderView();

    expect(await screen.findByText("gpt-6-astra")).toBeDefined();
    expect(screen.getByText("codex")).toBeDefined();
    expect(screen.queryByText(/^No threads have run here yet/u)).toBeNull();
  });

  it("distinguishes a failed defaults load from an empty one", async () => {
    stubSidebarBootstrapFetch([
      { hostId: "host_primary", path: "/Users/me/pult" },
    ]);
    vi.mocked(sdk.projects.defaultExecutionOptions).mockRejectedValue(
      new Error("boom"),
    );

    renderView();

    expect(
      await screen.findByText("Couldn't load thread defaults."),
    ).toBeDefined();
    expect(screen.queryByText(/^No threads have run here yet/u)).toBeNull();
  });

  it("deletes the project and returns to the list", async () => {
    stubSidebarBootstrapFetch([
      { hostId: "host_primary", path: "/Users/me/pult" },
    ]);
    vi.mocked(sdk.projects.delete).mockResolvedValue({
      ok: true,
      progress: "complete",
    });

    renderView();
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete project" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Remove project" }),
    );

    await waitFor(() =>
      expect(sdk.projects.delete).toHaveBeenCalledWith({
        projectId: "proj_pult",
      }),
    );
    expect(await screen.findByText("Projects list")).toBeDefined();
  });

  it("explains a project that no longer exists", async () => {
    stubSidebarBootstrapFetch([], { projectId: "proj_other" });

    renderView("proj_missing");

    expect(
      await screen.findByText("This project no longer exists."),
    ).toBeDefined();
  });

  it("surfaces a failed load instead of staying on the loader", async () => {
    stubSidebarBootstrapFetch([], { status: 500 });

    renderView();

    expect(await screen.findByRole("alert")).toBeDefined();
    expect(screen.queryByText("Loading…")).toBeNull();
  });
});
