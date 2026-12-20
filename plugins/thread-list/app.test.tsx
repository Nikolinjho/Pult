// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginThreadListProps } from "@pult/plugin-sdk/app";
import {
  loadPluginApp,
  renderSlot,
  type RenderSlotOptions,
} from "@pult/plugin-sdk/testing/app";
import { makePluginProject, makeSidebarThread } from "./app/model/fixtures.js";
import { resetAttentionPreviewCacheForTest } from "./app/list/useAttentionPreviews.js";
import {
  resetPreferencesSyncForTest,
  setPreferencesMirrorStorageForTest,
} from "./app/preferences/preferences-sync.js";
import {
  defaultPreferences,
  type PreferenceValues,
} from "./shared/preferences.js";

const app = await loadPluginApp(() => import("./app"));
const registration = app.threadLists[0];
if (!registration) throw new Error("thread-list slot not registered");

const PERSONAL_PROJECT_ID = "proj_personal";

const PROJECTS = [
  makePluginProject({
    id: PERSONAL_PROJECT_ID,
    name: "Personal",
    isPersonal: true,
  }),
  makePluginProject({ id: "proj_app", name: "App" }),
  makePluginProject({ id: "proj_web", name: "Web" }),
];

const SECTIONS = [
  { id: "sec_later", name: "Later", createdAt: 1, updatedAt: 1 },
  { id: "sec_review", name: "Review", createdAt: 2, updatedAt: 2 },
];

const THREADS = [
  makeSidebarThread({
    id: "thr_pinned",
    projectId: "proj_app",
    title: "Pinned thread",
    isPinned: true,
    pinnedAt: 10,
    pinSortKey: "a",
    createdAt: 10,
    updatedAt: 10,
    latestAttentionAt: 10,
  }),
  makeSidebarThread({
    id: "thr_parent",
    projectId: "proj_app",
    title: "Parent thread",
    createdAt: 8,
    updatedAt: 8,
    latestAttentionAt: 8,
  }),
  makeSidebarThread({
    id: "thr_child",
    projectId: "proj_app",
    title: "Child thread",
    parentThreadId: "thr_parent",
    createdAt: 7,
    updatedAt: 7,
    latestAttentionAt: 7,
  }),
  makeSidebarThread({
    id: "thr_later",
    projectId: "proj_web",
    title: "Later thread",
    sectionId: "sec_later",
    createdAt: 6,
    updatedAt: 6,
    latestAttentionAt: 6,
    host: { id: "host_laptop", name: "Laptop" },
    environment: {
      id: "env_web",
      name: null,
      branchName: "main",
      path: null,
      providerId: null,
      isWorktree: false,
      workspaceDisplayKind: "other",
    },
  }),
  makeSidebarThread({
    id: "thr_personal",
    projectId: PERSONAL_PROJECT_ID,
    title: "Personal thread",
    createdAt: 5,
    updatedAt: 5,
    latestAttentionAt: 5,
  }),
];

function props(): PluginThreadListProps {
  return {
    activeThreadId: null,
    activeProjectId: null,
    isCompactViewport: false,
    onNavigate: vi.fn(),
  };
}

function renderList(
  preferences: Partial<PreferenceValues>,
  options: RenderSlotOptions = {},
  isCompactViewport = false,
) {
  return renderSlot(registration, { ...props(), isCompactViewport }, {
    sidebarThreads: {
      projects: PROJECTS,
      sections: SECTIONS,
      threads: THREADS,
    },
    rpc: {
      listPreferences: () => ({
        preferences: { ...defaultPreferences(), ...preferences },
      }),
      setPreference: (input: unknown) => input,
    },
    ...options,
  });
}

function sectionHeaders(): string[] {
  return Array.from(
    document.querySelectorAll('[data-sidebar-sticky-tier="label"] [title]'),
    (element) => element.getAttribute("title") ?? "",
  );
}

function threadIds(): string[] {
  return Array.from(
    document.querySelectorAll("[data-sidebar-thread-id]"),
    (element) => element.getAttribute("data-sidebar-thread-id") ?? "",
  );
}

afterEach(() => {
  cleanup();
  resetPreferencesSyncForTest();
  setPreferencesMirrorStorageForTest(undefined);
});

describe("фильтр очереди", () => {
  it.each([
    {
      language: "en",
      menu: "Pinned actions",
      resultsMenu: "Threads actions",
      compact: false,
      filter: "Filter",
      all: "All",
      failed: "Send failed",
      waiting: "Queued",
      child: "Subthread",
      clear: "Clear filter",
    },
    {
      language: "ru",
      menu: "Действия — Закреплённые",
      resultsMenu: "Действия — Треды",
      compact: true,
      filter: "Фильтр",
      all: "Все",
      failed: "Ошибка отправки",
      waiting: "В очереди",
      child: "Дочерний тред",
      clear: "Сбросить фильтр",
    },
  ] as const)(
    "считает треды по их очереди и возвращает свёрнутый список после сброса ($language)",
    async ({
      language,
      menu,
      resultsMenu,
      compact,
      filter,
      all,
      failed,
      waiting,
      child,
      clear,
    }) => {
      setPreferencesMirrorStorageForTest(null);
      renderList(
        { collapsedThreads: ["thr_parent"] },
        {
          uiPreferences: {
            "appearance.language": language,
            "sidebar.attentionSections": false,
          },
          sidebarThreads: {
            projects: PROJECTS,
            threads: [
              makeSidebarThread({
                ...THREADS[0],
                queuedWork: "failed",
                runtimeStatus: "active",
                status: "active",
              }),
              THREADS[1],
              makeSidebarThread({
                ...THREADS[2],
                queuedWork: "failed",
                hasPendingInteraction: true,
              }),
              makeSidebarThread({
                ...THREADS[3],
                parentThreadId: "thr_child",
                queuedWork: "waiting",
                runtimeStatus: "waiting-for-host",
              }),
              makeSidebarThread({
                ...THREADS[4],
                isHidden: true,
                queuedWork: "failed",
              }),
            ],
          },
        },
        compact,
      );
      async function openFilter(name: string) {
        const trigger = await screen.findByRole("button", { name });
        if (compact) fireEvent.click(trigger);
        else fireEvent.keyDown(trigger, { key: "Enter" });
        const item = await screen.findByRole("menuitem", { name: filter });
        if (compact) fireEvent.click(item);
        else fireEvent.keyDown(item, { key: "ArrowRight" });
      }
      await openFilter(menu);
      expect(threadIds()).toEqual(["thr_pinned", "thr_parent"]);
      const option = (name: string) =>
        screen.findByRole("menuitemradio", { name });
      expect((await option(`${all} · 4`)).getAttribute("aria-checked")).toBe(
        "true",
      );
      expect(await option(`${waiting} · 1`)).toBeTruthy();
      fireEvent.click(await option(`${failed} · 2`));
      expect(threadIds()).toEqual(["thr_pinned", "thr_child"]);
      expect(
        screen.getByText(`${failed} · ${child} · Parent thread`),
      ).toBeTruthy();
      expect(
        document.querySelector('[data-thread-status-glyph="runtime"]'),
      ).toBeTruthy();
      expect(
        document.querySelector(
          '[data-thread-status-glyph="waiting-for-input"]',
        ),
      ).toBeTruthy();
      await openFilter(resultsMenu);
      expect((await option(`${failed} · 2`)).getAttribute("aria-checked")).toBe(
        "true",
      );
      fireEvent.click(await option(`${waiting} · 1`));
      expect(threadIds()).toEqual(["thr_later"]);
      expect(
        document.querySelector('[data-thread-status-glyph="waiting-for-host"]'),
      ).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: clear }));
      expect(threadIds()).toEqual(["thr_pinned", "thr_parent"]);
      expect(screen.queryByRole("menuitem", { name: filter })).toBeNull();
    },
  );

  it.each(["project", "machine", "chronological"] as const)(
    "находит треды в свёрнутых группах, отложенных и архиве (%s)",
    async (organizationMode) => {
      setPreferencesMirrorStorageForTest(null);
      const fetchNextPage = vi.fn().mockResolvedValue(undefined);
      renderList(
        { organizationMode, queueFilter: "waiting", groupByReadStatus: true },
        {
          sidebarThreads: {
            projects: PROJECTS,
            threads: [
              makeSidebarThread({ ...THREADS[0], queuedWork: "failed" }),
              makeSidebarThread({ ...THREADS[1], queuedWork: "waiting" }),
              makeSidebarThread({ ...THREADS[2], queuedWork: "waiting" }),
              makeSidebarThread({
                ...THREADS[3],
                queuedWork: "waiting",
                snoozedUntil: Date.now() + 60_000,
              }),
              makeSidebarThread({
                ...THREADS[4],
                queuedWork: "waiting",
                archivedAt: 1,
              }),
            ],
            experimental_archived: {
              status: "ready",
              hasNextPage: true,
              isFetchingNextPage: false,
              isFetchNextPageError: false,
              fetchNextPage,
            },
          },
        },
      );
      await screen.findByText("Queued · 4");
      expect(threadIds().sort()).toEqual([
        "thr_child",
        "thr_later",
        "thr_parent",
        "thr_personal",
      ]);
      fireEvent.click(
        screen.getByRole("button", { name: "Load more archived threads" }),
      );
      expect(fetchNextPage).toHaveBeenCalledOnce();
    },
  );

  it("оставляет доступ к сбросу, когда очередь пуста", async () => {
    setPreferencesMirrorStorageForTest(null);
    renderList({ queueFilter: "failed" });
    expect(await screen.findByText("No matching threads")).toBeTruthy();
    expect(threadIds()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(await screen.findByText("Parent thread")).toBeTruthy();
  });
});

describe("thread-list plugin", () => {
  it.each([
    ["empty", true],
    ["empty", false],
    ["hidden", false],
    ["pinned", false],
  ] as const)(
    "with only %s threads, shows the project group when showEmptyProjects is %s",
    async (kind, showEmptyProjects) => {
      setPreferencesMirrorStorageForTest(null);
      renderList(
        { organizationMode: "project", showEmptyProjects },
        {
          sidebarThreads: {
            projects: PROJECTS,
            sections: [],
            threads: [
              ...THREADS.filter((thread) => thread.projectId === "proj_app"),
              ...(kind === "empty"
                ? []
                : [
                    makeSidebarThread({
                      id: "thr_web_only",
                      projectId: "proj_web",
                      title: "Web only",
                      isHidden: kind === "hidden",
                      isPinned: kind === "pinned",
                      pinnedAt: kind === "pinned" ? 10 : null,
                    }),
                  ]),
            ],
          },
        },
      );
      await screen.findByText("Parent thread");
      expect(sectionHeaders()).toContain("App");
      expect(sectionHeaders().includes("Web")).toBe(showEmptyProjects);
    },
  );

  it("shows the navigation skeleton until preferences load", () => {
    setPreferencesMirrorStorageForTest(null);
    renderSlot(registration, props(), {
      sidebarThreads: {
        projects: PROJECTS,
        sections: SECTIONS,
        threads: THREADS,
      },
      rpc: { listPreferences: () => new Promise(() => undefined) },
    });
    expect(screen.getByLabelText("Loading sidebar navigation")).not.toBeNull();
    expect(threadIds()).toEqual([]);
  });

  it("переводит встроенные разделы, сохраняя пользовательские названия и треды", async () => {
    setPreferencesMirrorStorageForTest(null);
    renderList(
      { organizationMode: "chronological" },
      { uiPreferences: { "appearance.language": "ru" } },
    );
    await screen.findByText("Pinned thread");
    expect(sectionHeaders()).toEqual([
      "Закреплённые",
      "Later",
      "Review",
      "В простое",
    ]);
  });

  it("переводит меню раздела и проверку названия при создании", async () => {
    setPreferencesMirrorStorageForTest(null);
    renderList(
      { organizationMode: "chronological" },
      {
        uiPreferences: { "appearance.language": "ru" },
      },
    );
    const trigger = await screen.findByRole("button", {
      name: "Действия — Review",
    });
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Новый раздел" }),
    );
    const input = await screen.findByRole("textbox", {
      name: "Название раздела",
    });
    fireEvent.change(input, { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Создать раздел" }));
    expect(await screen.findByText("Введи название раздела.")).toBeTruthy();
  });

  it("renders pinned, custom sections, and loose threads in chronological mode", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { rpcCalls } = renderList({ organizationMode: "chronological" });

    await screen.findByText("Pinned thread");
    expect(rpcCalls.map((call) => call.method)).toEqual(["listPreferences"]);
    expect(sectionHeaders()).toEqual(["Pinned", "Later", "Review", "Idle"]);
    expect(threadIds()).toEqual([
      "thr_pinned",
      "thr_later",
      "thr_parent",
      "thr_child",
      "thr_personal",
    ]);
    expect(
      screen.getByRole("button", { name: "Collapse Parent thread threads" }),
    ).not.toBeNull();
  });

  it("groups pinned worktree roots when environment grouping is enabled", async () => {
    setPreferencesMirrorStorageForTest(null);
    const environment = {
      id: "env_review",
      name: "Reviewer worktree group",
      branchName: "review",
      path: null,
      providerId: null,
      isWorktree: true,
      workspaceDisplayKind: "managed-worktree" as const,
    };
    const pinnedWorktreeThreads = [
      makeSidebarThread({
        id: "thr_worktree_a",
        projectId: "proj_app",
        title: "Worktree root A",
        pinnedAt: 20,
        pinSortKey: "a",
        environment,
      }),
      makeSidebarThread({
        id: "thr_worktree_b",
        projectId: "proj_app",
        title: "Worktree root B",
        pinnedAt: 19,
        pinSortKey: "b",
        environment,
      }),
    ];
    renderList(
      {
        organizationMode: "chronological",
        environmentGrouping: true,
      },
      {
        sidebarThreads: {
          projects: PROJECTS,
          sections: SECTIONS,
          threads: [...THREADS, ...pinnedWorktreeThreads],
        },
      },
    );

    const environmentGroup = (
      await screen.findByText("Reviewer worktree group")
    ).closest("[data-sidebar-sticky-group]");
    expect(environmentGroup).not.toBeNull();
    expect(
      within(environmentGroup as HTMLElement).getByText("Worktree root A"),
    ).not.toBeNull();
    expect(
      within(environmentGroup as HTMLElement).getByText("Worktree root B"),
    ).not.toBeNull();
  });

  it("groups threads by machine in machine mode", async () => {
    setPreferencesMirrorStorageForTest(null);
    renderList({ organizationMode: "machine" });

    await screen.findByText("Pinned thread");
    expect(sectionHeaders()).toEqual(["Pinned", "Laptop", "No machine"]);
    const laptop = screen
      .getByTitle("Laptop")
      .closest("[data-sidebar-sticky-group]");
    expect(laptop).not.toBeNull();
    expect(
      within(laptop as HTMLElement).getByText("Later thread"),
    ).not.toBeNull();
    const noMachine = screen
      .getByTitle("No machine")
      .closest("[data-sidebar-sticky-group]");
    expect(
      within(noMachine as HTMLElement).getByText("Personal thread"),
    ).not.toBeNull();
  });

  it("opens the composer on the machine named by its section", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { inspection } = renderList({ organizationMode: "machine" });

    fireEvent.click(
      await screen.findByRole("button", { name: "New thread in Laptop" }),
    );

    expect(inspection.navigateCalls).toContainEqual({
      method: "toCompose",
      options: {
        projectId: PERSONAL_PROJECT_ID,
        hostId: "host_laptop",
        placement: { sectionId: null, pinned: false },
        focusPrompt: true,
      },
    });
  });

  it("shows a machine section before it has any threads", async () => {
    setPreferencesMirrorStorageForTest(null);
    renderList(
      { organizationMode: "machine" },
      {
        sidebarThreads: {
          projects: PROJECTS,
          sections: SECTIONS,
          threads: THREADS,
          experimental_hosts: [
            { id: "host_laptop", name: "Laptop" },
            { id: "host_empty", name: "Studio Mac" },
          ],
        },
      },
    );

    await screen.findByText("Pinned thread");
    expect(sectionHeaders()).toEqual([
      "Pinned",
      "Laptop",
      "Studio Mac",
      "No machine",
    ]);
  });

  it("groups threads by project in project mode", async () => {
    setPreferencesMirrorStorageForTest(null);
    renderList({ organizationMode: "project" });

    await screen.findByText("Pinned thread");
    expect(sectionHeaders()).toEqual(["Pinned", "App", "Web", "Idle"]);
    const appGroup = screen
      .getByTitle("App")
      .closest("[data-sidebar-sticky-group]") as HTMLElement;
    expect(within(appGroup).getByText("Parent thread")).not.toBeNull();
    expect(within(appGroup).getByText("Child thread")).not.toBeNull();
    const webGroup = screen
      .getByTitle("Web")
      .closest("[data-sidebar-sticky-group]") as HTMLElement;
    expect(within(webGroup).getByText("Later thread")).not.toBeNull();
    const threadsGroup = screen
      .getByTitle("Idle")
      .closest("[data-sidebar-sticky-group]") as HTMLElement;
    expect(within(threadsGroup).getByText("Personal thread")).not.toBeNull();
  });

  it("keys its slot and preferences mirror by its own plugin id", async () => {
    window.localStorage.clear();
    expect(registration.id).toBe("thread-list");
    renderList({ organizationMode: "machine" }, { pluginId: "thread-list" });

    await screen.findByText("Pinned thread");
    expect(
      JSON.parse(
        window.localStorage.getItem("pult.thread-list.preferences.v1") ?? "{}",
      ).organizationMode,
    ).toBe("machine");
    window.localStorage.clear();
  });

  it.each([true, false])(
    "renders personal rows once with standard projects: %s",
    async (includeStandardProjects) => {
      setPreferencesMirrorStorageForTest(null);
      renderList(
        { organizationMode: "project" },
        {
          sidebarThreads: {
            projects: includeStandardProjects
              ? PROJECTS
              : PROJECTS.filter((project) => project.isPersonal),
            sections: [],
            threads: THREADS.filter(
              (thread) => thread.projectId === PERSONAL_PROJECT_ID,
            ),
          },
        },
      );

      await screen.findByTitle("Idle");
      expect(threadIds()).toEqual(["thr_personal"]);
      expect(sectionHeaders()).toEqual(
        includeStandardProjects ? ["App", "Web", "Idle"] : ["Idle"],
      );
    },
  );

  it("calls onNavigate when a thread row is opened", async () => {
    setPreferencesMirrorStorageForTest(null);
    const listProps = props();
    renderSlot(registration, listProps, {
      sidebarThreads: {
        projects: PROJECTS,
        sections: SECTIONS,
        threads: THREADS,
      },
      rpc: {
        listPreferences: () => ({
          preferences: {
            ...defaultPreferences(),
            organizationMode: "chronological",
          },
        }),
      },
    });
    const link = await screen.findByRole("link", {
      name: "Open Personal thread",
    });
    link.click();
    await waitFor(() => expect(listProps.onNavigate).toHaveBeenCalledOnce());
  });
});

describe("секции Needs you и Working", () => {
  const ATTENTION_THREADS = [
    ...THREADS,
    makeSidebarThread({
      id: "thr_waiting",
      projectId: "proj_web",
      title: "Waiting thread",
      hasPendingInteraction: true,
      createdAt: 4,
      updatedAt: 4,
      latestAttentionAt: 4,
    }),
    makeSidebarThread({
      id: "thr_running",
      projectId: "proj_web",
      title: "Running thread",
      status: "active",
      createdAt: 3,
      updatedAt: 3,
      latestAttentionAt: 3,
    }),
    makeSidebarThread({
      id: "thr_pinned_running",
      projectId: "proj_web",
      title: "Pinned running thread",
      status: "active",
      isPinned: true,
      pinnedAt: 2,
      createdAt: 2,
      updatedAt: 2,
      latestAttentionAt: 2,
    }),
  ];
  const pendingApproval = {
    id: "int_install",
    threadId: "thr_waiting",
    status: "pending",
    statusReason: null,
    createdAt: 1,
    resolvedAt: null,
    turnId: "turn_one",
    providerId: "provider-test",
    providerThreadId: "provider-thread",
    providerRequestId: "request-one",
    payload: {
      kind: "approval",
      subject: {
        kind: "command",
        itemId: "item_one",
        command: "npm install",
        cwd: null,
        actions: [],
        sessionGrant: null,
      },
      reason: null,
      availableDecisions: ["allow_once", "deny"],
    },
    resolution: null,
  };

  function renderAttentionList(enabled: boolean) {
    const list = vi.fn().mockResolvedValue([pendingApproval]);
    const resolve = vi.fn().mockResolvedValue(pendingApproval);
    renderList(
      { organizationMode: "project" },
      {
        sidebarThreads: {
          projects: PROJECTS,
          sections: SECTIONS,
          threads: ATTENTION_THREADS,
        },
        uiPreferences: { "sidebar.attentionSections": enabled },
        sdk: { threads: { interactions: { list, resolve } } },
      },
    );
    return { list, resolve };
  }

  afterEach(() => {
    resetAttentionPreviewCacheForTest();
  });

  it("при отключённой группировке не добавляет секции и не запрашивает вопросы", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { list } = renderAttentionList(false);
    await screen.findByText("Waiting thread");
    expect(sectionHeaders()).not.toContain("Needs you");
    expect(sectionHeaders()).not.toContain("Working");
    expect(list).not.toHaveBeenCalled();
  });

  it("поднимает ожидающий и работающий потоки наверх, закреплённый оставляет в Pinned", async () => {
    setPreferencesMirrorStorageForTest(null);
    renderAttentionList(true);
    await screen.findByText("Waiting thread");
    expect(sectionHeaders().slice(0, 3)).toEqual([
      "Needs you",
      "Working",
      "Pinned",
    ]);
    expect(sectionHeaders()).toContain("Idle");
    expect(threadIds().slice(0, 2)).toEqual(["thr_waiting", "thr_running"]);
    expect(
      threadIds().filter((id) => id === "thr_waiting" || id === "thr_running"),
    ).toHaveLength(2);
    const pinned = document.querySelector('[data-sidebar-section-id="pinned"]');
    expect(
      pinned?.querySelector('[data-sidebar-thread-id="thr_pinned_running"]'),
    ).not.toBeNull();
  });

  it("показывает превью запроса и одобряет команду прямо из строки", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { list, resolve } = renderAttentionList(true);
    await screen.findByText("Approve command: npm install");
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: "thr_waiting" }),
    );
    const needsYou = document.querySelector(
      '[data-sidebar-section-id="needsYou"]',
    );
    if (!(needsYou instanceof HTMLElement)) throw new Error("no Needs you");
    fireEvent.click(
      within(needsYou).getByRole("button", {
        name: "Approve: Approve command: npm install",
      }),
    );
    await waitFor(() =>
      expect(resolve).toHaveBeenCalledWith({
        threadId: "thr_waiting",
        interactionId: "int_install",
        resolution: { decision: "allow_once", grantedPermissions: null },
      }),
    );
  });
});
