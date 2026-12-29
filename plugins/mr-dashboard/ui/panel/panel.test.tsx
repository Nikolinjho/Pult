// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ActivityEntry,
  Application,
  ChangedFile,
  Dashboard,
  DiscussionDiff,
  GuideState,
  JobTrace,
  MergeRequestChanges,
  MergeRequestDetail,
  MergeRequestThreadLink,
  ReviewGuide,
  WatchState,
} from "../../contract";
import { mergeRequestFixture } from "../row/fixtures";
import { MrDashboardPanel } from "./MrDashboardPanel";

const host = vi.hoisted(() => ({
  queries: {} as Record<string, (input: unknown) => unknown>,
  queryInputs: [] as { method: string; input: unknown }[],
  keyed: {} as Record<string, Record<string, unknown>>,
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
  mutationResults: {} as Record<string, unknown>,
  navigate: {
    toPluginPanel: vi.fn(),
    toThread: vi.fn(),
    openUrl: vi.fn(() => true),
    experimental_openFilePreview: vi.fn(() => true),
  },
  language: "en",
  preference: [] as string[],
  paneWidths: {} as Record<string, number>,
  listViews: {} as Record<string, unknown>,
  revision: 4,
  setPreference: vi.fn(async (_input: unknown) => ({})),
  toasts: [] as string[],
}));

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    range: { startIndex: 0, endIndex: count - 1 },
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 40,
      })),
    getTotalSize: () => count * 40,
    measureElement: () => {},
    scrollToIndex: () => {},
  }),
}));

vi.mock("@pult/plugin-sdk/app", () => ({
  experimental_useRpcQuery: ({
    method,
    input,
    enabled,
  }: {
    method: string;
    input: unknown;
    enabled?: boolean;
  }) => {
    host.queryInputs.push({ method, input });
    const read = host.queries[method];
    return {
      data: enabled === false || read === undefined ? undefined : read(input),
      error: null,
      isLoading: false,
      refetch: async () => {},
    };
  },
  experimental_useRpcKeyedQuery: ({
    method,
    keys,
  }: {
    method: string;
    keys: readonly string[];
  }) => {
    const rows = host.keyed[method] ?? {};
    return {
      data: Object.fromEntries(
        keys.flatMap((key) => (key in rows ? [[key, rows[key]]] : [])),
      ),
      error: null,
      isLoading: false,
    };
  },
  experimental_useRpcMutation: ({ method }: { method: string }) => {
    host.mutations[method] ??= vi.fn(
      async () => host.mutationResults[method] ?? {},
    );
    return { mutate: host.mutations[method], isPending: false };
  },
  usePultNavigate: () => host.navigate,
  experimental_useUiPreference: (key: string) =>
    key === "appearance.language"
      ? host.language
      : key === "pluginPanels.paneWidths"
        ? host.paneWidths
        : key === "pluginPanels.listViews"
          ? host.listViews
          : host.preference,
  useSdk: () => ({
    system: {
      uiPreferences: {
        list: async () => ({
          preferences: {
            "pluginPanels.collapsedGroups": {
              revision: host.revision,
              value: host.preference,
            },
            "pluginPanels.paneWidths": {
              revision: host.revision,
              value: host.paneWidths,
            },
            "pluginPanels.listViews": {
              revision: host.revision,
              value: host.listViews,
            },
          },
        }),
        set: host.setPreference,
      },
    },
  }),
  experimental_Icon: ({ name }: { name: string }) => <svg data-icon={name} />,
  Markdown: ({ content }: { content: string }) => <div>{content}</div>,
  experimental_usePluginId: () => "pult--mr-dashboard",
  experimental_Diff: ({
    patch,
    experimental_lineComments: comments,
  }: {
    patch: string;
    experimental_lineComments?: {
      anchors: { id: string; line: number }[];
      render: (anchor: { id: string; line: number }) => ReactNode;
      onRequest: (request: unknown) => void;
    };
  }) => (
    <div data-testid="diff" data-patch={patch}>
      {comments !== undefined ? (
        <button
          type="button"
          onClick={() =>
            comments.onRequest({
              side: "new",
              startLine: 12,
              endLine: 12,
              lines: [{ prefix: "+", text: "  const delay = 200" }],
            })
          }
        >
          Comment on line 12
        </button>
      ) : null}
      {comments?.anchors.map((anchor) => (
        <div key={anchor.id} data-testid="anchor" data-line={anchor.line}>
          {comments.render(anchor)}
        </div>
      ))}
    </div>
  ),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(
    (message: string) => {
      host.toasts.push(message);
    },
    {
      success: (message: string) => {
        host.toasts.push(message);
      },
      error: (message: string) => {
        host.toasts.push(`error: ${message}`);
      },
    },
  ),
}));

const STOREFRONT: Application = {
  id: "src_a:shop/storefront",
  sourceId: "src_a",
  projectPath: "shop/storefront",
  name: "Storefront",
  projectId: "proj_store",
  origin: "project",
  showInDashboard: true,
  watchByDefault: false,
  startThreadOnWatch: false,
};
const API: Application = {
  ...STOREFRONT,
  id: "src_a:backend/api",
  projectPath: "backend/api",
  name: "API",
  projectId: "proj_api",
};

const PAYMENT = mergeRequestFixture({
  pipeline: {
    id: 900,
    status: "failed",
    webUrl: "https://gitlab.example.com/shop/storefront/-/pipelines/900",
  },
  approvals: { given: 1, required: 2 },
  unresolvedDiscussions: 2,
  attention: ["pipeline_failed", "unresolved_discussions"],
});
const SEARCH = mergeRequestFixture({
  key: "src_a:shop/storefront!490",
  iid: 490,
  title: "Search: highlight matched words",
  sourceBranch: "feat/search-highlight",
  author: { username: "dev-c", name: "Dev C" },
  relations: ["review"],
  attention: ["review_requested"],
  approvals: { given: 0, required: 2 },
});
const CATALOG = mergeRequestFixture({
  key: "src_a:backend/api!479",
  applicationId: API.id,
  projectPath: "backend/api",
  iid: 479,
  title: "Catalog: cache category tree",
  state: "draft",
  pipeline: {
    id: 902,
    status: "running",
    webUrl: "https://gitlab.example.com/backend/api/-/pipelines/902",
  },
});
const PARTNER: Application = {
  ...STOREFRONT,
  id: "src_a:shop/partner-dashboard",
  projectPath: "shop/partner-dashboard",
  name: "partner-dashboard",
  projectId: null,
  origin: "discovered",
};
const SDK_BUMP = mergeRequestFixture({
  key: "src_a:shop/partner-dashboard!470",
  applicationId: PARTNER.id,
  projectPath: "shop/partner-dashboard",
  iid: 470,
  title: "Bump analytics SDK",
  relations: ["assigned"],
});

const DISCUSSIONS: MergeRequestDetail["discussions"] = [
  {
    id: "disc-1",
    noteId: 31,
    author: { username: "dev-b", name: "Reviewer B" },
    body: "Why 3 retries? Make it configurable.",
    createdAt: "2026-12-01T11:40:00.000Z",
    noteWebUrl: `${PAYMENT.webUrl}#note_31`,
    notesCount: 1,
    position: { path: "src/payment/retry.ts", line: 14 },
  },
  {
    id: "disc-2",
    noteId: 32,
    author: { username: "dev-c", name: "Reviewer C" },
    body: "Missing test for the timeout case.",
    createdAt: "2026-12-01T11:50:00.000Z",
    noteWebUrl: `${PAYMENT.webUrl}#note_32`,
    notesCount: 2,
    position: { path: "src/payment/retry.spec.ts", line: 31 },
  },
];

function detailOf(mergeRequest: typeof PAYMENT): MergeRequestDetail {
  return {
    mergeRequest,
    jobs: [
      {
        id: 7001,
        name: "build",
        stage: "build",
        status: "success",
        durationSeconds: 72,
        webUrl: "https://gitlab.example.com/jobs/7001",
        allowFailure: false,
        environment: null,
      },
      {
        id: 7002,
        name: "unit",
        stage: "test",
        status: "failed",
        durationSeconds: 220,
        webUrl: "https://gitlab.example.com/jobs/7002",
        allowFailure: false,
        environment: null,
      },
    ],
    approvals: {
      given: mergeRequest.approvals.given,
      required: mergeRequest.approvals.required,
      approvedBy: [{ username: "dev-b", name: "Reviewer B" }],
      approvedByMe: false,
    },
    discussions: mergeRequest.key === PAYMENT.key ? DISCUSSIONS : [],
  };
}

const PATCH = [
  "diff --git a/src/payment/retry.ts b/src/payment/retry.ts",
  "--- a/src/payment/retry.ts",
  "+++ b/src/payment/retry.ts",
  "@@ -11,4 +11,5 @@",
  " export async function retryPayment(charge) {",
  "   const attempts = 3",
  "+  const delay = 200",
  "   for (let i = 0; i < attempts; i++) {",
  "     try { return await charge() }",
  "",
].join("\n");

let display: "pult-diff" | "source-site";
let diff: DiscussionDiff;
let links: Record<string, MergeRequestThreadLink>;

function dashboard(relation: string): Dashboard {
  const all = [PAYMENT, SEARCH, CATALOG, SDK_BUMP];
  return {
    mergeRequests: all.filter((mr) =>
      relation === "all"
        ? true
        : relation === "review"
          ? mr.relations.includes("review")
          : relation === "mine"
            ? mr.relations.includes("authored")
            : mr.relations.includes("assigned"),
    ),
    applications: [STOREFRONT, API, PARTNER],
    needsMeCount: 2,
    lastSyncedAt: "2026-12-01T11:58:00.000Z",
    syncing: false,
    sourceErrors: [],
    hasSources: true,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T12:00:00.000Z"));
  display = "pult-diff";
  diff = { outcome: "available", path: "src/payment/retry.ts", patch: PATCH };
  links = {
    [PAYMENT.key]: {
      projectId: "proj_store",
      thread: {
        threadId: "thr_payment",
        title: "Payment retry",
        environmentId: "env_payment",
      },
    },
    [SEARCH.key]: { projectId: "proj_store", thread: null },
  };
  host.queries = {
    dashboard: (input) => dashboard((input as { relation: string }).relation),
    settings: () => ({
      sources: [],
      applications: [STOREFRONT, API],
      display: {
        showOnThreadRows: true,
        openComments: display,
        refreshIntervalMinutes: 2,
        hiddenStages: ["deploy", "verify"],
        collapseOlderThanDays: 30,
        hideMerged: false,
        confirmStages: ["deploy", "production", "release"],
      },
    }),
    mergeRequest: (input) => {
      const key = (input as { key: string }).key;
      const found = [PAYMENT, SEARCH, CATALOG, SDK_BUMP].find(
        (mr) => mr.key === key,
      );
      return found === undefined ? undefined : detailOf(found);
    },
    discussionDiff: () => diff,
    jobTrace: (): JobTrace => ({
      job: detailOf(PAYMENT).jobs[1]!,
      tail: "$ npm test\n ok 1 charges once\n ✕ times out after 3 attempts\nERROR: Job failed\n",
      truncated: true,
      failedLines: [2, 3],
    }),
  };
  host.keyed = {
    watchStates: {
      [PAYMENT.key]: {
        watching: true,
        threadId: "thr_payment",
        updatedAt: null,
      } satisfies WatchState,
      [SEARCH.key]: {
        watching: false,
        threadId: null,
        updatedAt: null,
      } satisfies WatchState,
    },
    get mergeRequestThreads() {
      return links;
    },
  };
  host.mutations = {};
  host.mutationResults = {};
  host.queryInputs = [];
  host.language = "en";
  host.preference = [];
  host.paneWidths = {};
  host.listViews = {};
  host.toasts = [];
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

function lastSubPath(): string {
  const calls = host.navigate.toPluginPanel.mock.calls;
  const last = calls.at(-1) as unknown as
    [string, { subPath: string; replace: boolean }] | undefined;
  return last?.[1].subPath ?? "";
}

describe("панель MR dashboard: список", () => {
  it("группирует по приложениям, проект без Pult-проекта — своя группа, и рисует чипы", () => {
    render(<MrDashboardPanel subPath="" />);
    const sections = screen.getAllByRole("region");
    expect(
      sections.map((section) => section.getAttribute("aria-label")),
    ).toEqual(["Storefront", "API", "partner-dashboard"]);
    expect(screen.queryByText("Other")).toBeNull();
    expect(
      within(sections[2]!).getByText("shop/partner-dashboard"),
    ).toBeTruthy();
    const storefront = within(sections[0]!);
    expect(storefront.getByLabelText("2 need you")).toBeTruthy();
    const payment = storefront
      .getByText("Payment: retry failed charges")
      .closest("[role=listitem]") as HTMLElement;
    expect(within(payment).getByText("Pipeline failed")).toBeTruthy();
    expect(within(payment).getByText("✓ 1/2")).toBeTruthy();
    expect(within(payment).getByText("2 unresolved ›")).toBeTruthy();
    expect(within(payment).getByText("Watching")).toBeTruthy();
    expect(within(payment).getByText("2h")).toBeTruthy();
    const search = storefront
      .getByText("Search: highlight matched words")
      .closest("[role=listitem]") as HTMLElement;
    expect(search.textContent).toContain("by Dev C");
    expect(search.textContent).toContain("review requested");
    const catalog = within(sections[1]!)
      .getByText("Catalog: cache category tree")
      .closest("[role=listitem]") as HTMLElement;
    expect(within(catalog).getByText("Draft")).toBeTruthy();
    expect(within(catalog).getByText("Running")).toBeTruthy();
  });

  it("переключает язык списка и деталей, сохраняя заголовки MR, маршрут и фильтр", () => {
    const subPath = `mr/${PAYMENT.key}`;
    const view = render(<MrDashboardPanel subPath={subPath} />);
    screen.getByRole("tab", { name: "To review" });
    host.language = "ru";
    view.rerender(<MrDashboardPanel subPath={subPath} />);
    const aside = within(
      screen.getByRole("complementary", { name: "Сведения о merge request" }),
    );
    aside.getByText(PAYMENT.title);
    aside.getByRole("button", { name: "Открыть тред" });
    aside.getByRole("button", { name: "Изменения" });
    aside.getByRole("tree", { name: "Этапы pipeline" });
    screen.getByRole("button", { name: "Фильтр по приложениям" });
    screen.getByText("Ошибка pipeline");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "На ревью" }));
    host.language = "en";
    view.rerender(<MrDashboardPanel subPath={subPath} />);
    screen.getByRole("tab", { name: "To review", selected: true });
    screen.getByRole("complementary", { name: "Merge request details" });
    expect(screen.queryByText("Ошибка pipeline")).toBeNull();
  });

  it("фильтр меняет отношение в запросе", () => {
    render(<MrDashboardPanel subPath="" />);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "To review" }));
    expect(screen.queryByText("Payment: retry failed charges")).toBeNull();
    expect(screen.getByText("Search: highlight matched words")).toBeTruthy();
    expect(
      host.queryInputs.some(
        (entry) =>
          entry.method === "dashboard" &&
          (entry.input as { relation: string }).relation === "review",
      ),
    ).toBe(true);
  });

  it("свёрнутая группа из настроек скрывает строки, клик пишет настройку с ревизией", async () => {
    host.preference = ["pult--mr-dashboard/src_a:backend/api"];
    render(<MrDashboardPanel subPath="" />);
    expect(screen.queryByText("Catalog: cache category tree")).toBeNull();
    const header = screen.getByRole("button", { name: /^Storefront/ });
    expect(header.getAttribute("aria-expanded")).toBe("true");
    await act(async () => {
      fireEvent.click(header);
    });
    expect(screen.queryByText("Payment: retry failed charges")).toBeNull();
    expect(host.setPreference).toHaveBeenCalledWith({
      key: "pluginPanels.collapsedGroups",
      expectedRevision: 4,
      value: [
        "pult--mr-dashboard/src_a:backend/api",
        "pult--mr-dashboard/src_a:shop/storefront",
      ],
    });
  });

  it("ссылка mr/<key> выбирает MR и разворачивает его группу", async () => {
    host.preference = ["pult--mr-dashboard/src_a:backend/api"];
    await act(async () => {
      render(<MrDashboardPanel subPath={`mr/${CATALOG.key}`} />);
    });
    const aside = screen.getByRole("complementary", {
      name: "Merge request details",
    });
    expect(
      within(aside).getByRole("heading", {
        name: "Catalog: cache category tree",
      }),
    ).toBeTruthy();
    expect(host.setPreference).toHaveBeenCalledWith(
      expect.objectContaining({ value: [] }),
    );
    expect(screen.getAllByText("Catalog: cache category tree")).toHaveLength(2);
  });

  it.each(["Enter", " "])(
    "клавиша %s на кнопке обсуждений не открывает сам MR",
    (key) => {
      render(<MrDashboardPanel subPath="" />);
      const discussions = screen.getByRole("button", {
        name: "2 unresolved discussions",
      });
      expect(fireEvent.keyDown(discussions, { key })).toBe(true);
      expect(host.navigate.toPluginPanel).not.toHaveBeenCalled();
      fireEvent.click(discussions);
      expect(lastSubPath()).toBe(`discussion/first/${PAYMENT.key}`);
    },
  );

  it("клик по строке и чипу unresolved ведут в детали и к первому обсуждению", () => {
    render(<MrDashboardPanel subPath="" />);
    fireEvent.click(screen.getByText("Search: highlight matched words"));
    expect(lastSubPath()).toBe(`mr/${SEARCH.key}`);
    fireEvent.click(
      screen.getByRole("button", { name: "2 unresolved discussions" }),
    );
    expect(lastSubPath()).toBe(`discussion/first/${PAYMENT.key}`);
  });
});

describe("панель MR dashboard: раскладка", () => {
  function layout() {
    const column = screen.getByTestId("mr-list-column");
    const toolbar = screen.getByTestId("mr-list-toolbar");
    const aside = screen.getByRole("complementary", {
      name: "Merge request details",
    });
    const handle = screen.getByRole("separator", {
      name: "Resize merge request details",
    });
    return { column, toolbar, aside, handle };
  }

  it("тулбар и меню вида живут в колонке списка, а не над деталями", async () => {
    await act(async () => {
      render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    });
    const { column, toolbar, aside } = layout();
    expect(column.contains(toolbar)).toBe(true);
    expect(column.firstElementChild).toBe(toolbar);
    expect(
      column.contains(screen.getByText("Search: highlight matched words")),
    ).toBe(true);
    expect(toolbar.contains(aside)).toBe(false);
    expect(column.contains(aside)).toBe(false);
    expect(
      within(toolbar).getByRole("button", { name: "Merge requests actions" }),
    ).toBeTruthy();
    expect(
      within(toolbar).getByRole("tab", { name: "To review" }),
    ).toBeTruthy();
    expect(within(aside).queryByRole("tablist")).toBeNull();
  });

  it("детали и ручка изменения ширины — соседи колонки списка во всю высоту панели", async () => {
    await act(async () => {
      render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    });
    const { column, aside, handle } = layout();
    const root = column.parentElement!;
    expect([...root.children]).toEqual([column, handle, aside]);
    expect(root.className).not.toContain("flex-col");
    expect(
      within(aside).getByRole("heading", {
        name: "Payment: retry failed charges",
      }),
    ).toBeTruthy();
  });

  it("на узкой панели выбранный MR прячет колонку списка вместе с тулбаром", async () => {
    await act(async () => {
      render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    });
    const { column, toolbar, aside } = layout();
    expect(column.className.split(" ")).toEqual(
      expect.arrayContaining(["hidden", "@3xl:flex"]),
    );
    expect(toolbar.className.split(" ")).not.toContain("hidden");
    expect(aside.className.split(" ")).toContain("flex-1");
  });

  it("без выбранного MR колонка списка с тулбаром видна всегда", () => {
    render(<MrDashboardPanel subPath="" />);
    const { column, aside } = layout();
    expect(column.className.split(" ")).not.toContain("hidden");
    expect(aside.className.split(" ")).toEqual(
      expect.arrayContaining(["hidden", "@3xl:block"]),
    );
  });

  it("ошибка источника показывается в колонке списка, а не над деталями", async () => {
    const base = host.queries.dashboard!;
    host.queries.dashboard = (input) => {
      const value = base(input) as Dashboard;
      return {
        ...value,
        sourceErrors: [
          {
            sourceId: "src_a",
            host: "gitlab.example.test",
            error: { kind: "unreachable", message: "Host is unreachable" },
          },
        ],
      } satisfies Dashboard;
    };
    await act(async () => {
      render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    });
    const { column, aside } = layout();
    const alert = screen.getByText("Host is unreachable");
    expect(column.contains(alert)).toBe(true);
    expect(aside.contains(alert)).toBe(false);
  });
});

describe("панель MR dashboard: вид списка", () => {
  it("сохранённые сортировка и фильтр уходят в запрос, без группировки строки подписаны приложением", async () => {
    host.listViews = {
      "pult--mr-dashboard/merge-requests": {
        sort: "attention",
        groupBy: null,
        filter: [API.id, PARTNER.id],
      },
    };
    render(<MrDashboardPanel subPath="" />);
    expect(
      host.queryInputs.find(
        (entry) =>
          entry.method === "dashboard" &&
          (entry.input as { relation: string }).relation === "all" &&
          (entry.input as { sort: string }).sort === "attention",
      )?.input,
    ).toEqual({
      relation: "all",
      applicationIds: [API.id, PARTNER.id],
      sort: "attention",
    });
    expect(screen.queryByRole("button", { name: /^Storefront/ })).toBeNull();
    const catalog = screen
      .getByText("Catalog: cache category tree")
      .closest("[role=listitem]") as HTMLElement;
    expect(within(catalog).getByText("API")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Filter by applications" })
        .textContent,
    ).toContain("2 applications");
    fireEvent.keyDown(
      screen.getByRole("button", { name: "Merge requests actions" }),
      { key: "Enter" },
    );
    fireEvent.keyDown(
      await screen.findByRole("menuitem", { name: "Sort by" }),
      {
        key: "ArrowRight",
      },
    );
    expect(
      (
        await screen.findByRole("menuitemradio", {
          name: "Needs attention first",
        })
      ).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("фильтр приложений ищет по названию и пишет выбор в настройку списка", async () => {
    render(<MrDashboardPanel subPath="" />);
    fireEvent.click(
      screen.getByRole("button", { name: "Filter by applications" }),
    );
    const search = await screen.findByRole("textbox", {
      name: "Search applications",
    });
    fireEvent.change(search, { target: { value: "partner" } });
    const row = await screen.findByRole("checkbox", {
      name: /partner-dashboard/,
    });
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    await act(async () => {
      fireEvent.click(row);
    });
    const written = host.setPreference.mock.calls.at(-1)?.[0] as {
      key: string;
      value: Record<string, { filter: string[] | null }>;
    };
    expect(written.key).toBe("pluginPanels.listViews");
    expect(
      written.value["pult--mr-dashboard/merge-requests"]?.filter,
    ).not.toContain(PARTNER.id);
  });

  it("меню вида переключает группировку по приложению", async () => {
    render(<MrDashboardPanel subPath="" />);
    fireEvent.keyDown(
      screen.getByRole("button", { name: "Merge requests actions" }),
      { key: "Enter" },
    );
    fireEvent.keyDown(
      await screen.findByRole("menuitem", { name: "Organize" }),
      { key: "ArrowRight" },
    );
    const toggle = await screen.findByRole("menuitemcheckbox", {
      name: "By application",
    });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await act(async () => {
      fireEvent.click(toggle);
    });
    const written = host.setPreference.mock.calls.at(-1)?.[0] as {
      value: Record<string, { groupBy: string | null }>;
    };
    expect(written.value["pult--mr-dashboard/merge-requests"]?.groupBy).toBe(
      null,
    );
  });

  it("сохраняет настройку скрытия влитых MR из меню списка", async () => {
    render(<MrDashboardPanel subPath="" />);
    fireEvent.keyDown(
      screen.getByRole("button", { name: "Merge requests actions" }),
      { key: "Enter" },
    );
    const toggle = await screen.findByRole("menuitemcheckbox", {
      name: "Hide merged",
    });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await act(async () => {
      fireEvent.click(toggle);
    });
    expect(host.mutations.setDisplay).toHaveBeenCalledWith({
      hideMerged: true,
    });
  });

  it("старые MR уходят в свёрнутую группу Older, раскрытие пишется в настройку", async () => {
    const STALE = mergeRequestFixture({
      key: "src_a:shop/storefront!301",
      iid: 301,
      title: "Legacy checkout cleanup",
      updatedAt: "2026-09-01T10:00:00.000Z",
    });
    const base = host.queries.dashboard!;
    host.queries.dashboard = (input) => {
      const value = base(input) as Dashboard;
      return { ...value, mergeRequests: [...value.mergeRequests, STALE] };
    };
    render(<MrDashboardPanel subPath="" />);
    const older = screen.getByRole("button", { name: "Older (1)" });
    expect(older.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Legacy checkout cleanup")).toBeNull();
    await act(async () => {
      fireEvent.click(older);
    });
    expect(screen.getByText("Legacy checkout cleanup")).toBeTruthy();
    expect(host.setPreference).toHaveBeenCalledWith({
      key: "pluginPanels.collapsedGroups",
      expectedRevision: 4,
      value: ["pult--mr-dashboard/open:older:src_a:shop/storefront"],
    });
  });

  it("ограничивает ширину деталей при сужении окна и возвращает сохранённую при расширении", async () => {
    let notify = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: (entries: ResizeObserverEntry[]) => void) {
          notify = () => callback([]);
        }
        observe() {}
      },
    );
    try {
      host.paneWidths = { "pult--mr-dashboard/detail": 900 };
      render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
      const panel = screen.getByTestId("mr-list-column").parentElement!;
      const bounds = vi.spyOn(panel, "getBoundingClientRect");
      const handle = screen.getByRole("separator", {
        name: "Resize merge request details",
      });
      bounds.mockReturnValue(new DOMRect(0, 0, 800, 600));
      act(() => notify());
      expect(handle.getAttribute("aria-valuemax")).toBe("519");
      expect(handle.getAttribute("aria-valuenow")).toBe("519");
      await act(async () => {
        fireEvent.keyDown(handle, { key: "ArrowLeft" });
      });
      expect(host.setPreference).not.toHaveBeenCalled();
      bounds.mockReturnValue(new DOMRect(0, 0, 1300, 600));
      act(() => notify());
      expect(handle.getAttribute("aria-valuenow")).toBe("900");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("ширина панели деталей берётся из настройки, стрелка и двойной клик её меняют", async () => {
    host.paneWidths = { "pult--mr-dashboard/detail": 520, "other/pane": 300 };
    render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    const aside = screen.getByRole("complementary", {
      name: "Merge request details",
    });
    expect(aside.style.getPropertyValue("--mr-detail-width")).toBe("520px");
    const handle = screen.getByRole("separator", {
      name: "Resize merge request details",
    });
    await act(async () => {
      fireEvent.keyDown(handle, { key: "ArrowLeft" });
    });
    expect(host.setPreference).toHaveBeenLastCalledWith({
      key: "pluginPanels.paneWidths",
      expectedRevision: 4,
      value: { "other/pane": 300, "pult--mr-dashboard/detail": 536 },
    });
    await act(async () => {
      fireEvent.doubleClick(handle);
    });
    expect(host.setPreference).toHaveBeenLastCalledWith({
      key: "pluginPanels.paneWidths",
      expectedRevision: 4,
      value: { "other/pane": 300 },
    });
  });
});

describe("панель MR dashboard: детали", () => {
  it("описание MR открыто сразу, сворачивается и без текста показывает No description", () => {
    const base = host.queries.mergeRequest!;
    host.queries.mergeRequest = (input) => {
      const detail = base(input) as MergeRequestDetail;
      return {
        ...detail,
        mergeRequest: {
          ...detail.mergeRequest,
          description: "Fixes #7 :tada:",
        },
      };
    };
    render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    const section = within(screen.getByRole("region", { name: "Description" }));
    const toggle = section.getByRole("button", { name: "Description" });

    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(section.getByText(/issues\/7">#7<\/a> 🎉/)).not.toBeNull();

    fireEvent.click(toggle);

    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(section.queryByText(/#7/)).toBeNull();

    host.queries.mergeRequest = base;
    cleanup();
    render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    expect(
      within(screen.getByRole("region", { name: "Description" })).getByText(
        "No description",
      ),
    ).not.toBeNull();
  });

  it("задания сгруппированы по стадиям, параллельные свёрнуты в одну строку, скрытые стадии свёрнуты", () => {
    const base = host.queries.mergeRequest!;
    host.queries.mergeRequest = (input) => {
      const detail = base(input) as MergeRequestDetail;
      const shard = (
        id: number,
        index: number,
        status: "success" | "failed",
      ) => ({
        ...detail.jobs[0]!,
        id,
        name: `e2e ${index}/3`,
        stage: "test",
        status,
      });
      return {
        ...detail,
        jobs: [
          ...detail.jobs,
          shard(7010, 1, "success"),
          shard(7011, 2, "failed"),
          shard(7012, 3, "success"),
          {
            ...detail.jobs[0]!,
            id: 7003,
            name: "deploy:review",
            stage: "deploy",
          },
          {
            ...detail.jobs[0]!,
            id: 7004,
            name: "publish:npm",
            stage: "publish",
            status: "manual",
          },
        ],
      };
    };
    render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    const aside = within(
      screen.getByRole("complementary", { name: "Merge request details" }),
    );
    const tree = within(aside.getByRole("tree", { name: "Pipeline stages" }));
    const row = (name: string | RegExp) =>
      tree
        .getByRole("treeitem", { name })
        .querySelector<HTMLElement>(":scope > [data-tree-row]")!;
    expect(
      tree
        .getAllByRole("treeitem")
        .filter((item) => item.getAttribute("aria-level") === "1")
        .map((item) => [
          item.getAttribute("aria-label"),
          item.getAttribute("aria-expanded"),
        ]),
    ).toEqual([
      ["build, success, 1 job", "true"],
      ["test, failed, 4 jobs", "true"],
      ["deploy, success · hidden, 1 job", "false"],
      ["publish, manual, 1 job", "true"],
    ]);
    const group = tree.getByRole("treeitem", { name: "e2e, 3 jobs, failed" });
    expect(group.getAttribute("aria-expanded")).toBe("true");
    expect(group.getAttribute("aria-level")).toBe("2");
    expect(row("e2e, 3 jobs, failed").textContent).toBe("✕e2e×31 failed");
    const shard = tree.getByRole("treeitem", { name: "e2e 2/3, failed" });
    expect(shard.getAttribute("aria-level")).toBe("3");
    expect(row("e2e 2/3, failed").className).toContain("text-xs");
    expect(row("e2e, 3 jobs, failed").className).toContain("text-sm");
    expect(row("e2e, 3 jobs, failed").className).not.toContain("rounded-lg");
    fireEvent.click(row("e2e 2/3, failed"));
    expect(lastSubPath()).toBe(`job/7011/${PAYMENT.key}`);
    fireEvent.click(row("e2e, 3 jobs, failed"));
    expect(aside.queryByText("e2e 1/3")).toBeNull();
    expect(aside.queryByText("deploy:review")).toBeNull();
    fireEvent.click(row(/^deploy, /));
    expect(aside.getByText("deploy:review")).toBeTruthy();
    expect(row("publish:npm, manual").className).toContain(
      "text-muted-foreground",
    );
  });

  it("дерево пайплайна управляется с клавиатуры: стрелки ходят по строкам, Enter открывает лог", () => {
    render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    const tree = within(screen.getByRole("tree", { name: "Pipeline stages" }));
    const items = tree.getAllByRole("treeitem");
    act(() => screen.getByRole("tree", { name: "Pipeline stages" }).focus());
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0]!, { key: "ArrowLeft" });
    expect(items[0]!.getAttribute("aria-expanded")).toBe("false");
    fireEvent.keyDown(items[0]!, { key: "ArrowRight" });
    fireEvent.keyDown(items[0]!, { key: "ArrowRight" });
    const firstJob = document.activeElement;
    if (!(firstJob instanceof HTMLElement)) throw new Error("no focus");
    expect(firstJob.getAttribute("aria-level")).toBe("2");
    fireEvent.keyDown(firstJob, { key: "Enter" });
    expect(lastSubPath()).toMatch(/^job\/\d+\//);
    fireEvent.keyDown(firstJob, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(items[0]);
  });

  it("с тредом на ветке показывает Open thread, задания, одобрения и обсуждения", () => {
    render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    const aside = within(
      screen.getByRole("complementary", { name: "Merge request details" }),
    );
    fireEvent.click(aside.getByRole("button", { name: "Open thread" }));
    expect(host.navigate.toThread).toHaveBeenCalledWith("thr_payment");
    expect(aside.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(aside.getByText("Reviewer B", { selector: "span" })).toBeTruthy();
    fireEvent.click(aside.getByText("unit"));
    expect(lastSubPath()).toBe(`job/7002/${PAYMENT.key}`);
    fireEvent.click(aside.getByText("src/payment/retry.ts:14"));
    expect(lastSubPath()).toBe(`discussion/disc-1/${PAYMENT.key}`);
    expect(host.navigate.openUrl).not.toHaveBeenCalled();
  });

  it("при настройке On the source site открывает ссылку на заметку", () => {
    display = "source-site";
    render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    fireEvent.click(screen.getByText("src/payment/retry.ts:14"));
    expect(host.navigate.openUrl).toHaveBeenCalledWith(
      `${PAYMENT.webUrl}#note_31`,
    );
  });

  it("без треда на ветке обсуждение открывается на сайте", () => {
    links[PAYMENT.key] = { projectId: "proj_store", thread: null };
    render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    fireEvent.click(screen.getByText("src/payment/retry.ts:14"));
    expect(host.navigate.openUrl).toHaveBeenCalledWith(
      `${PAYMENT.webUrl}#note_31`,
    );
  });

  it("на ревью предлагает Review with agent и Approve", async () => {
    host.mutations.askAgent = vi.fn(async () => ({
      threadId: "thr_new",
      started: true,
      sent: true,
    }));
    render(<MrDashboardPanel subPath={`mr/${SEARCH.key}`} />);
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Review with agent" }),
      );
    });
    expect(host.mutations.askAgent).toHaveBeenCalledWith({
      key: SEARCH.key,
      threadId: null,
      request: { kind: "start" },
    });
    expect(host.navigate.toThread).toHaveBeenCalledWith("thr_new");
  });

  it.each([
    [
      "проект добавлен в Pult",
      "proj_store",
      /Pult starts a thread when the pipeline fails or conflicts appear/,
    ],
    [
      "проекта нет в Pult",
      null,
      /Add this project to Pult so that it can start a thread/,
    ],
  ])(
    "Watch без треда объясняет, что будет дальше: %s",
    (_name, projectId, text) => {
      host.keyed.watchStates = {
        [PAYMENT.key]: { watching: true, threadId: null, updatedAt: null },
      };
      links[PAYMENT.key] = { projectId, thread: null };
      render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
      expect(screen.getByText(text)).toBeTruthy();
    },
  );

  it("переключатель Watch передаёт тред, найденный на ветке", () => {
    links[SEARCH.key] = {
      projectId: "proj_store",
      thread: { threadId: "thr_s", title: "Search", environmentId: "env_s" },
    };
    render(<MrDashboardPanel subPath={`mr/${SEARCH.key}`} />);
    fireEvent.click(screen.getByRole("switch"));
    expect(host.mutations.setWatch).toHaveBeenCalledWith({
      key: SEARCH.key,
      watching: true,
      threadId: "thr_s",
    });
  });
});

describe("переход к обсуждению в диффе", () => {
  it("рисует обсуждение под строкой диффа окружения и листает Prev/Next", () => {
    render(<MrDashboardPanel subPath={`discussion/disc-1/${PAYMENT.key}`} />);
    const anchor = screen.getByTestId("anchor");
    expect(anchor.getAttribute("data-line")).toBe("14");
    const field = within(anchor).getByRole("textbox", { name: "Reply" });
    expect(field.classList.contains("border")).toBe(true);
    expect(field.parentElement?.closest(".border")).toBe(
      anchor.closest(".border"),
    );
    expect(anchor.closest(".border")).not.toBeNull();
    expect(
      within(anchor).getByText("Why 3 retries? Make it configurable."),
    ).toBeTruthy();
    expect(screen.getByText("comment 1 of 2")).toBeTruthy();
    expect(
      host.queryInputs.find((entry) => entry.method === "discussionDiff")
        ?.input,
    ).toEqual({
      key: PAYMENT.key,
      environmentId: "env_payment",
      path: "src/payment/retry.ts",
    });
    fireEvent.click(screen.getByRole("button", { name: "Next ›" }));
    expect(lastSubPath()).toBe(`discussion/disc-2/${PAYMENT.key}`);
    fireEvent.click(screen.getByRole("button", { name: "‹ Prev" }));
    expect(lastSubPath()).toBe(`discussion/disc-2/${PAYMENT.key}`);
    fireEvent.click(screen.getByRole("button", { name: "Open on site ↗" }));
    expect(host.navigate.openUrl).toHaveBeenCalledWith(
      `${PAYMENT.webUrl}#note_31`,
    );
  });

  it("Fix with agent отправляет обсуждение в тред, Resolve ведёт к следующему", async () => {
    host.mutations.askAgent = vi.fn(async () => ({
      threadId: "thr_payment",
      started: false,
      sent: true,
    }));
    render(<MrDashboardPanel subPath={`discussion/disc-1/${PAYMENT.key}`} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Fix with agent" }));
    });
    expect(host.mutations.askAgent).toHaveBeenCalledWith({
      key: PAYMENT.key,
      threadId: "thr_payment",
      request: { kind: "discussion", discussionId: "disc-1" },
    });
    expect(host.toasts).toContain("Sent to the thread's agent");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    });
    expect(host.mutations.resolveDiscussion).toHaveBeenCalledWith({
      key: PAYMENT.key,
      discussionId: "disc-1",
      resolved: true,
    });
    expect(lastSubPath()).toBe(`discussion/disc-2/${PAYMENT.key}`);
  });

  it("ответ уходит в обсуждение, пустой ответ не отправляется", async () => {
    render(<MrDashboardPanel subPath={`discussion/disc-1/${PAYMENT.key}`} />);
    const reply = screen.getByRole("button", { name: "Reply" });
    expect((reply as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Reply"), {
      target: { value: "Moved to config." },
    });
    await act(async () => {
      fireEvent.click(reply);
    });
    expect(host.mutations.replyToDiscussion).toHaveBeenCalledWith({
      key: PAYMENT.key,
      discussionId: "disc-1",
      body: "Moved to config.",
    });
  });

  it("строка вне изменений: показывает файл целиком по ссылке и сам комментарий", () => {
    diff = {
      outcome: "available",
      path: "src/payment/retry.ts",
      patch: PATCH.replace("@@ -11,4 +11,5 @@", "@@ -1,4 +1,5 @@"),
    };
    render(<MrDashboardPanel subPath={`discussion/disc-1/${PAYMENT.key}`} />);
    expect(
      screen.getByText(
        "Line 14 is outside the changed lines in the thread's environment.",
      ),
    ).toBeTruthy();
    expect(screen.queryByTestId("anchor")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Open file at line 14" }),
    );
    expect(host.navigate.experimental_openFilePreview).toHaveBeenCalledWith({
      target: {
        kind: "workspace",
        environmentId: "env_payment",
        path: "src/payment/retry.ts",
      },
      location: { kind: "line", line: 14, column: null },
    });
    expect(
      screen.getByText("Why 3 retries? Make it configurable."),
    ).toBeTruthy();
  });

  it("first разрешается в первое обсуждение заменой адреса", () => {
    render(<MrDashboardPanel subPath={`discussion/first/${PAYMENT.key}`} />);
    expect(host.navigate.toPluginPanel).toHaveBeenCalledWith("mr-dashboard", {
      subPath: `discussion/disc-1/${PAYMENT.key}`,
      replace: true,
    });
  });

  it("first при настройке On the source site открывает заметку и возвращает к деталям", () => {
    display = "source-site";
    render(<MrDashboardPanel subPath={`discussion/first/${PAYMENT.key}`} />);
    expect(host.navigate.openUrl).toHaveBeenCalledWith(
      `${PAYMENT.webUrl}#note_31`,
    );
    expect(host.navigate.toPluginPanel).toHaveBeenCalledWith("mr-dashboard", {
      subPath: `mr/${PAYMENT.key}`,
      replace: true,
    });
  });
});

describe("лог задания", () => {
  it("подсвечивает строки ошибок и сообщает об обрезанном начале", () => {
    render(<MrDashboardPanel subPath={`job/7002/${PAYMENT.key}`} />);
    expect(screen.getByText("unit · failed after 3m 40s")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Job log: unit" }).tabIndex).toBe(
      0,
    );
    expect(screen.getByText("… earlier output omitted")).toBeTruthy();
    const failed = screen.getByText("✕ times out after 3 attempts");
    expect(failed.className).toContain("text-destructive-text");
    expect(
      screen.getByText("ok 1 charges once", { exact: false }).className,
    ).not.toContain("text-destructive-text");
  });

  it("Retry открывает лог нового задания, Ask agent to fix отправляет задание", async () => {
    host.mutations.retryJob = vi.fn(async () => ({
      job: { ...detailOf(PAYMENT).jobs[1]!, id: 7010, status: "pending" },
    }));
    host.mutations.askAgent = vi.fn(async () => ({
      threadId: "thr_payment",
      started: false,
      sent: true,
    }));
    render(<MrDashboardPanel subPath={`job/7002/${PAYMENT.key}`} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    });
    expect(lastSubPath()).toBe(`job/7010/${PAYMENT.key}`);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Ask agent to fix" }));
    });
    expect(host.mutations.askAgent).toHaveBeenCalledWith({
      key: PAYMENT.key,
      threadId: null,
      request: { kind: "job", jobId: 7002 },
    });
  });
});

describe("панель MR dashboard: активность", () => {
  const ACTIVITY: ActivityEntry[] = [
    {
      type: "event",
      id: "note_40",
      createdAt: "2026-12-01T08:00:00.000Z",
      kind: "commits",
      author: { username: "dev-a", name: "Dev A" },
      text: "added 2 commits",
      commits: [
        { sha: "a1b2c3d4", title: "Retry declined charges" },
        { sha: "0f9e8d7c", title: "Cap retries at three" },
      ],
      noteWebUrl: `${PAYMENT.webUrl}#note_40`,
    },
    {
      type: "comment",
      id: "disc-1",
      createdAt: "2026-12-01T09:00:00.000Z",
      note: {
        id: 31,
        author: { username: "dev-b", name: "Reviewer B" },
        body: "Why three retries here?",
        createdAt: "2026-12-01T09:00:00.000Z",
        noteWebUrl: `${PAYMENT.webUrl}#note_31`,
      },
      replies: [
        {
          id: 33,
          author: { username: "dev-a", name: "Dev A" },
          body: "The processor allows three.",
          createdAt: "2026-12-01T09:05:00.000Z",
          noteWebUrl: `${PAYMENT.webUrl}#note_33`,
        },
      ],
      repliesCount: 1,
      resolvable: true,
      resolved: false,
      position: { path: "src/payment/retry.ts", line: 14 },
    },
    {
      type: "comment",
      id: "disc-old",
      createdAt: "2026-12-01T10:00:00.000Z",
      note: {
        id: 50,
        author: { username: "dev-c", name: "Dev C" },
        body: "Rename this helper",
        createdAt: "2026-12-01T10:00:00.000Z",
        noteWebUrl: `${PAYMENT.webUrl}#note_50`,
      },
      replies: [],
      repliesCount: 0,
      resolvable: true,
      resolved: true,
      position: { path: "src/payment/helpers.ts", line: 3 },
    },
    {
      type: "event",
      id: "note_60",
      createdAt: "2026-12-01T11:00:00.000Z",
      kind: "approved",
      author: { username: "dev-b", name: "Reviewer B" },
      text: "approved this merge request",
      commits: [],
      noteWebUrl: `${PAYMENT.webUrl}#note_60`,
    },
  ];

  beforeEach(() => {
    host.queries.activity = (input) => {
      expect(input).toEqual({ key: PAYMENT.key, filter: "all" });
      return { entries: ACTIVITY, complete: true };
    };
  });

  function activityList() {
    return within(screen.getByRole("list", { name: "Activity entries" }));
  }

  function entryTexts(): string[] {
    return [
      ...screen.getByRole("list", { name: "Activity entries" }).children,
    ].map((item) => item.textContent ?? "");
  }

  it("показывает события и комментарии по времени, ответы свёрнуты", () => {
    render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    const list = activityList();
    expect(entryTexts()).toEqual([
      expect.stringMatching(/^Dev A added 2 commits/),
      expect.stringMatching(/^Reviewer Bsrc\/payment\/retry\.ts:14Unresolved/),
      expect.stringMatching(/^Dev Csrc\/payment\/helpers\.ts:3Resolved/),
      expect.stringMatching(/^Reviewer B approved this merge request/),
    ]);
    expect(list.getByText("a1b2c3d4")).toBeTruthy();
    expect(list.getByText("Unresolved")).toBeTruthy();
    expect(list.getByText("Resolved")).toBeTruthy();
    expect(list.queryByText("The processor allows three.")).toBeNull();
    const replies = list.getByRole("treeitem", { name: "1 reply" });
    expect(replies.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(replies.querySelector("[data-tree-row]")!);
    expect(replies.getAttribute("aria-expanded")).toBe("true");
    expect(
      within(replies)
        .getByRole("treeitem", { name: "Reply from Dev A" })
        .getAttribute("aria-level"),
    ).toBe("2");
    expect(list.getByText("The processor allows three.")).toBeTruthy();
  });

  it("открытый комментарий к диффу ведёт в дифф, решённый — на сайт", () => {
    render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    fireEvent.click(activityList().getByText("Why three retries here?"));
    expect(lastSubPath()).toBe(`discussion/disc-1/${PAYMENT.key}`);
    fireEvent.click(activityList().getByText("Rename this helper"));
    expect(host.navigate.openUrl).toHaveBeenCalledWith(
      `${PAYMENT.webUrl}#note_50`,
    );
  });

  it("сохранённый фильтр History only и порядок Newest first применяются", () => {
    host.listViews = {
      "pult--mr-dashboard/activity": {
        sort: "newest",
        groupBy: null,
        filter: ["history"],
      },
    };
    render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    expect(screen.getByText("· History only")).toBeTruthy();
    expect(entryTexts()).toEqual([
      expect.stringMatching(/^Reviewer B approved this merge request/),
      expect.stringMatching(/^Dev A added 2 commits/),
    ]);
  });

  it("фильтр меняется через меню и пишется в настройку", async () => {
    render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    fireEvent.keyDown(
      screen.getByRole("button", { name: "Activity actions" }),
      { key: "Enter" },
    );
    fireEvent.keyDown(await screen.findByRole("menuitem", { name: "Filter" }), {
      key: "ArrowRight",
    });
    await act(async () => {
      fireEvent.click(
        await screen.findByRole("menuitemradio", { name: "Comments only" }),
      );
    });
    expect(host.setPreference).toHaveBeenLastCalledWith({
      key: "pluginPanels.listViews",
      expectedRevision: 4,
      value: {
        "pult--mr-dashboard/activity": {
          sort: "oldest",
          groupBy: null,
          filter: ["comments"],
        },
      },
    });
    expect(screen.queryByText(/added 2 commits/)).toBeNull();
    expect(screen.getByText("Why three retries here?")).toBeTruthy();
  });

  it("пустой фильтр показывает понятный текст", () => {
    host.queries.activity = () => ({ entries: [], complete: true });
    render(<MrDashboardPanel subPath={`mr/${PAYMENT.key}`} />);
    expect(screen.getByText("No activity yet")).toBeTruthy();
  });
});

function changedFile(
  overrides: Partial<ChangedFile> & { path: string },
): ChangedFile {
  return {
    oldPath: overrides.path,
    status: "modified",
    additions: 1,
    deletions: 1,
    patch: "@@ -1 +1 @@\n-a\n+b\n",
    tooLarge: false,
    fingerprint: `fp-${overrides.path}`,
    viewed: false,
    changedSinceViewed: false,
    ...overrides,
  };
}

const GUIDE: ReviewGuide = {
  headSha: "aaa11122",
  generatedAt: "2026-12-01T11:50:00.000Z",
  generatedBy: "Claude Code",
  steps: [
    {
      title: "Start with the backoff helper",
      why: "The retry uses it.",
      files: [
        {
          path: "src/payment/backoff.ts",
          oldPath: "src/payment/backoff.ts",
          hunks: [
            { header: "@@ -0,0 +1,3 @@", patch: "@@ -0,0 +1,3 @@\n+x\n" },
          ],
        },
      ],
    },
    {
      title: "Then the retry",
      why: "It calls the helper.",
      files: [
        {
          path: "src/payment/retry.ts",
          oldPath: "src/payment/retry.ts",
          hunks: [
            { header: "@@ -10,3 +10,4 @@", patch: "@@ -10,3 +10,4 @@\n+y\n" },
            { header: "@@ -40,2 +41,2 @@", patch: "@@ -40,2 +41,2 @@\n+z\n" },
          ],
        },
      ],
    },
  ],
};

describe("изменения MR и отметки Viewed", () => {
  let changes: MergeRequestChanges;
  beforeEach(() => {
    changes = {
      headSha: "aaa111",
      complete: true,
      progress: { viewed: 1, total: 3 },
      files: [
        changedFile({ path: "src/payment/retry.ts", viewed: true }),
        changedFile({
          path: "src/payment/backoff.ts",
          status: "added",
          changedSinceViewed: true,
        }),
        changedFile({
          path: "assets/big.json",
          tooLarge: true,
          patch: "",
          additions: 0,
          deletions: 0,
        }),
      ],
    };
    host.queries.changes = () => changes;
  });

  it("публикует комментарий из изменений в GitLab с учётом переименования и ревизии", async () => {
    changes.files = [changedFile({ path: "after.ts", oldPath: "before.ts" })];
    host.language = "ru";
    render(<MrDashboardPanel subPath={`review/changes/${PAYMENT.key}`} />);
    fireEvent.click(screen.getByText("Comment on line 12"));
    fireEvent.change(screen.getByRole("textbox", { name: "Комментарий" }), {
      target: { value: "Проверим границы?" },
    });
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "В GitLab" })),
    );
    expect(host.mutations.commentOnLine).toHaveBeenCalledWith({
      key: PAYMENT.key,
      path: "after.ts",
      oldPath: "before.ts",
      side: "new",
      line: 12,
      headSha: "aaa111",
      body: "Проверим границы?",
    });
    expect(screen.queryByRole("textbox", { name: "Комментарий" })).toBeNull();
    expect(host.mutations.askAgent).not.toHaveBeenCalled();
  });

  it("из изменений создаёт отдельный тред по строке и сохраняет черновик при ошибке", async () => {
    host.mutations.askAgent = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({
        threadId: "thr_new",
        started: true,
        sent: true,
      });
    render(<MrDashboardPanel subPath={`review/changes/${PAYMENT.key}`} />);
    const request = within(
      screen.getByRole("region", { name: "src/payment/backoff.ts" }),
    ).getByText("Comment on line 12");
    fireEvent.click(request);
    fireEvent.change(screen.getByRole("textbox", { name: "Comment" }), {
      target: { value: "Check range" },
    });
    fireEvent.click(request);
    const start = () =>
      fireEvent.click(screen.getByRole("button", { name: "Start thread" }));
    await act(async () => {
      start();
    });
    screen.getByDisplayValue("Check range");
    expect(host.navigate.toThread).not.toHaveBeenCalled();
    await act(async () => {
      start();
    });
    expect(host.navigate.toThread).toHaveBeenCalledWith("thr_new");
    expect(host.mutations.askAgent).toHaveBeenLastCalledWith({
      key: PAYMENT.key,
      threadId: null,
      request: {
        kind: "line",
        newThread: true,
        path: "src/payment/backoff.ts",
        side: "new",
        line: 12,
        excerpt: "+  const delay = 200",
        question: "Check range",
      },
    });
    expect(host.mutations.commentOnLine).not.toHaveBeenCalled();
  });

  it("просмотренный файл свёрнут, изменённый после просмотра помечен, отметка уходит на сервер", () => {
    render(<MrDashboardPanel subPath={`review/changes/${PAYMENT.key}`} />);
    expect(screen.getByLabelText("1 of 3 files viewed")).toBeTruthy();
    const retry = screen.getByRole("region", { name: "src/payment/retry.ts" });
    expect(within(retry).queryByTestId("diff")).toBeNull();
    const backoff = screen.getByRole("region", {
      name: "src/payment/backoff.ts",
    });
    expect(within(backoff).getByText("Changed since viewed")).toBeTruthy();
    expect(within(backoff).getByTestId("diff")).toBeTruthy();
    expect(
      within(screen.getByRole("region", { name: "assets/big.json" })).getByText(
        "Too large to display.",
      ),
    ).toBeTruthy();
    fireEvent.click(
      within(
        screen.getByRole("navigation", { name: "Changed files" }),
      ).getByRole("button", { name: "Show changes in src/payment/backoff.ts" }),
    );
    fireEvent.click(within(backoff).getByRole("checkbox"));
    expect(host.mutations.setViewed).toHaveBeenCalledWith({
      key: PAYMENT.key,
      paths: ["src/payment/backoff.ts"],
      viewed: true,
    });
    expect(within(backoff).queryByTestId("diff")).toBeNull();
    expect(within(backoff).queryByText("Changed since viewed")).toBeNull();
    expect(screen.getByLabelText("2 of 3 files viewed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark all viewed" }));
    expect(host.mutations.setViewed).toHaveBeenLastCalledWith({
      key: PAYMENT.key,
      paths: ["assets/big.json"],
      viewed: true,
    });
    fireEvent.click(
      within(retry).getByRole("button", {
        name: "Expand src/payment/retry.ts",
      }),
    );
    expect(within(retry).getByTestId("diff")).toBeTruthy();
  });

  it("строка MR и шапка деталей показывают прогресс просмотра", () => {
    host.keyed.viewedProgress = {
      [PAYMENT.key]: { viewed: 2, total: 5 },
      [SEARCH.key]: null,
    };
    render(
      <MrDashboardPanel subPath={`mr/${encodeURIComponent(PAYMENT.key)}`} />,
    );
    expect(screen.getAllByText("2/5 viewed")).toHaveLength(1);
    expect(screen.getAllByLabelText("2 of 5 files viewed")).toHaveLength(2);
    expect(screen.getByText("2 of 5 files viewed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Changes" }));
    expect(lastSubPath()).toBe(`review/changes/${PAYMENT.key}`);
    fireEvent.click(screen.getByRole("button", { name: "Guide" }));
    expect(lastSubPath()).toBe(`review/guide/${PAYMENT.key}`);
  });
});

describe("путеводитель по MR", () => {
  let guide: GuideState;
  beforeEach(() => {
    guide = { state: "ready", headSha: "aaa11122", guide: GUIDE, stale: false };
    host.queries.guide = () => guide;
  });

  it("без путеводителя предлагает сгенерировать его", () => {
    guide = { state: "none", headSha: "aaa111" };
    render(<MrDashboardPanel subPath={`review/guide/${PAYMENT.key}`} />);
    fireEvent.click(screen.getByRole("button", { name: "Generate guide" }));
    expect(host.mutations.generateGuide).toHaveBeenCalledWith({
      key: PAYMENT.key,
      regenerate: false,
    });
  });

  it("листает шаги, показывает ханки шага и помечает устаревший путеводитель", () => {
    guide = { state: "ready", headSha: "bbb222", guide: GUIDE, stale: true };
    render(<MrDashboardPanel subPath={`review/guide/${PAYMENT.key}`} />);
    expect(
      screen.getByText(/Generated by Claude Code for commit/),
    ).toBeTruthy();
    expect(screen.getByText(/New commits since this guide/)).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "1. Start with the backoff helper" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next step ›" }));
    expect(
      screen.getByRole("heading", { name: "2. Then the retry" }),
    ).toBeTruthy();
    expect(screen.getByTestId("diff").getAttribute("data-patch")).toBe(
      "diff --git a/src/payment/retry.ts b/src/payment/retry.ts\n--- a/src/payment/retry.ts\n+++ b/src/payment/retry.ts\n@@ -10,3 +10,4 @@\n+y\n@@ -40,2 +41,2 @@\n+z\n",
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Regenerate" })[0]!);
    expect(host.mutations.generateGuide).toHaveBeenCalledWith({
      key: PAYMENT.key,
      regenerate: true,
    });
  });

  it("комментарий к строке уходит в GitLab, вопрос — агенту треда", async () => {
    host.mutationResults.askAgent = {
      threadId: "thr_payment",
      started: false,
      sent: true,
    };
    render(<MrDashboardPanel subPath={`review/guide/${PAYMENT.key}`} />);
    fireEvent.click(screen.getByRole("button", { name: "Comment on line 12" }));
    const box = screen.getByRole("textbox", { name: "Comment" });
    expect(box.classList.contains("border")).toBe(true);
    expect(box.parentElement?.classList.contains("border")).toBe(false);
    fireEvent.change(box, { target: { value: "Why 100?" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Post to GitLab" }));
    });
    expect(host.mutations.commentOnLine).toHaveBeenCalledWith({
      key: PAYMENT.key,
      path: "src/payment/backoff.ts",
      oldPath: "src/payment/backoff.ts",
      side: "new",
      line: 12,
      headSha: GUIDE.headSha,
      body: "Why 100?",
    });
    expect(host.toasts).toContain("Comment posted to GitLab");
    fireEvent.click(screen.getByRole("button", { name: "Comment on line 12" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Comment" }), {
      target: { value: "Is it capped?" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Ask agent" }));
    });
    expect(host.mutations.askAgent).toHaveBeenCalledWith({
      key: PAYMENT.key,
      threadId: "thr_payment",
      request: {
        kind: "line",
        path: "src/payment/backoff.ts",
        side: "new",
        line: 12,
        excerpt: "+  const delay = 200",
        question: "Is it capped?",
      },
    });
  });

  it("слишком большой дифф и ошибка объясняются текстом", () => {
    guide = {
      state: "too_large",
      headSha: "aaa111",
      chars: 200_000,
      limit: 150_000,
      previous: null,
    };
    const { unmount } = render(
      <MrDashboardPanel subPath={`review/guide/${PAYMENT.key}`} />,
    );
    expect(
      screen.getByText(
        /This diff is too large for a guide: 200,000 characters/,
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Read it in Changes" }));
    expect(lastSubPath()).toBe(`review/changes/${PAYMENT.key}`);
    unmount();
    guide = {
      state: "failed",
      headSha: "aaa111",
      message: "The agent's answer had no JSON guide.",
      previous: GUIDE,
    };
    render(<MrDashboardPanel subPath={`review/guide/${PAYMENT.key}`} />);
    expect(
      screen.getByText(
        /The guide failed: The agent's answer had no JSON guide./,
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "1. Start with the backoff helper" }),
    ).toBeTruthy();
  });
});

describe("запуск джоб из пайплайна", () => {
  beforeEach(() => {
    host.queries.mergeRequest = () => {
      const detail = detailOf(PAYMENT);
      return {
        ...detail,
        jobs: [
          ...detail.jobs,
          {
            id: 7010,
            name: "deploy:review",
            stage: "deploy",
            status: "manual",
            durationSeconds: null,
            webUrl: "https://gitlab.example.com/jobs/7010",
            allowFailure: false,
            environment: null,
          },
          {
            id: 7012,
            name: "e2e",
            stage: "test",
            status: "running",
            durationSeconds: null,
            webUrl: "https://gitlab.example.com/jobs/7012",
            allowFailure: false,
            environment: null,
          },
        ],
      } satisfies MergeRequestDetail;
    };
    host.queries.settings = () => ({
      sources: [],
      applications: [STOREFRONT, API],
      display: {
        showOnThreadRows: true,
        openComments: "pult-diff",
        refreshIntervalMinutes: 2,
        hiddenStages: [],
        collapseOlderThanDays: 30,
        confirmStages: ["deploy", "production", "release"],
      },
    });
  });

  it("ручная deploy-джоба просит подтверждение с окружением и веткой и передаёт переменные", async () => {
    host.mutationResults.playJob = {
      job: { ...detailOf(PAYMENT).jobs[0]!, name: "deploy:review" },
    };
    render(
      <MrDashboardPanel subPath={`mr/${encodeURIComponent(PAYMENT.key)}`} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Run deploy:review" }));
    const card = screen.getByRole("form", { name: "Run deploy:review" });
    expect(card.textContent).toContain(
      `This deploys ${PAYMENT.sourceBranch} to the review environment.`,
    );
    fireEvent.click(within(card).getByRole("button", { name: "Add variable" }));
    fireEvent.change(
      within(card).getByRole("textbox", { name: "Variable name" }),
      {
        target: { value: "1BAD" },
      },
    );
    const name = within(card).getByRole("textbox", { name: "Variable name" });
    const error = within(card).getByRole("alert");
    expect(error.textContent).toContain("1BAD is not a variable name");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(name.getAttribute("aria-describedby")).toBe(error.id);
    expect(error.textContent).toContain("Start with a letter or underscore");
    fireEvent.change(
      within(card).getByRole("textbox", { name: "Variable name" }),
      {
        target: { value: "REVIEW_APP" },
      },
    );
    expect(name.hasAttribute("aria-invalid")).toBe(false);
    expect(name.hasAttribute("aria-describedby")).toBe(false);
    fireEvent.change(
      within(card).getByRole("textbox", { name: "Variable value" }),
      { target: { value: "payment" } },
    );
    await act(async () => {
      fireEvent.click(
        within(card).getByRole("button", { name: "Deploy to review" }),
      );
    });
    expect(host.mutations.playJob).toHaveBeenCalledWith({
      key: PAYMENT.key,
      jobId: 7010,
      variables: [{ key: "REVIEW_APP", value: "payment" }],
      confirm: true,
    });
    expect(
      screen.queryByRole("form", { name: "Run deploy:review" }),
    ).toBeNull();
  });

  it("бегущую джобу можно отменить, а пайплайн — перезапустить и отменить", async () => {
    host.mutationResults.pipelineAction = {
      pipeline: { id: 901, status: "running", webUrl: PAYMENT.webUrl },
    };
    render(
      <MrDashboardPanel subPath={`mr/${encodeURIComponent(PAYMENT.key)}`} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel e2e" }));
    });
    expect(host.mutations.cancelJob).toHaveBeenCalledWith({
      key: PAYMENT.key,
      jobId: 7012,
    });
    expect(screen.queryByRole("button", { name: "Run build" })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry failed" }));
    });
    expect(host.mutations.pipelineAction).toHaveBeenCalledWith({
      key: PAYMENT.key,
      action: "retry",
    });
    expect(host.toasts).toContain("Retrying failed jobs: #901");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Run pipeline" }));
    });
    expect(host.mutations.pipelineAction).toHaveBeenLastCalledWith({
      key: PAYMENT.key,
      action: "run",
    });
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });
});
