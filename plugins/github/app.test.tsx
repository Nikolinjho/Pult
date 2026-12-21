// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";

const app = await loadPluginApp(() => import("./app"));

const repos = ["orbit/beacon", "orbit/relay"].map((repo) => ({
  repo,
  projectId: null,
}));
const ready = {
  ghOk: true,
  ghState: "ready",
  ghError: null,
  repos,
  lastSyncedAt: null,
};
const pull = {
  repo: "orbit/beacon",
  number: 7,
  kind: "pr",
  state: "OPEN",
  title: "Calibrate",
  author: "pilot",
  body: "",
  url: "https://example.test/7",
  updatedAt: "",
  labels: [],
  assignees: [],
  comments: [],
  reviews: [],
  reviewThreads: [],
  files: [],
  reviewRequests: [],
  reviewDecision: "",
  changedFiles: 0,
  additions: 0,
  deletions: 0,
};

afterEach(() => {
  cleanup();
  window.localStorage.removeItem("pult-plugin-github:query");
});

describe("Фильтр и выбор репозитория", () => {
  it.each(["en", "ru"] as const)(
    "подсказки доступны с клавиатуры, Tab оставляет запрос без изменений (%s)",
    async (language) => {
      const ru = language === "ru";
      const slot = renderSlot(
        app.navPanels[0]!,
        { subPath: "pulls" },
        {
          uiPreferences: { "appearance.language": language },
          rpc: {
            status: () => ready,
            listItems: () => ({ items: [pull] }),
            listLinks: () => ({
              links: { "pr:orbit/beacon#7": [{ threadId: "thr-7" }] },
            }),
            viewer: () => ({ login: "pilot" }),
          },
        },
      );
      const row = await slot.findByRole("button", { name: /Calibrate/ });
      expect(row.getAttribute("aria-label")).toContain(pull.repo);
      slot.getByRole("button", {
        name: ru ? "Действия с orbit/beacon #7" : "Actions for orbit/beacon #7",
      });
      const input = slot.getByRole("combobox", {
        name: ru ? "Фильтр PR" : "Filter pull requests",
      });
      act(() => input.focus());
      fireEvent.change(input, { target: { value: "repo:" } });
      expect(input.getAttribute("aria-expanded")).toBe("true");
      const options = within(slot.getByRole("listbox")).getAllByRole("option");
      fireEvent.keyDown(input, { key: "ArrowDown" });
      expect(input.getAttribute("aria-activedescendant")).toBe(options[1]!.id);
      expect(options[1]!.getAttribute("aria-selected")).toBe("true");
      fireEvent.keyDown(input, { key: "Escape", isComposing: true });
      fireEvent.keyDown(input, { key: "Enter", isComposing: true });
      expect(input.getAttribute("aria-expanded")).toBe("true");
      expect(input.getAttribute("value")).toBe("repo:");
      fireEvent.keyDown(input, { key: "Enter" });
      expect(input.getAttribute("value")).toBe("repo:orbit/relay ");
      for (const shiftKey of [true, false]) {
        expect(fireEvent.keyDown(input, { key: "Tab", shiftKey })).toBe(true);
        expect(input.getAttribute("value")).toBe("repo:orbit/relay ");
      }
      fireEvent.keyDown(input, { key: "Escape" });
      expect(input.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(
        slot.getByRole("button", {
          name: ru ? "Очистить фильтр" : "Clear filter",
        }),
      );
      expect(input.getAttribute("value")).toBe("");
      expect(document.activeElement).toBe(input);
      fireEvent.click(
        slot.getByRole("button", { name: ru ? /агент/ : /agent/ }),
      );
      expect(slot.navigateCalls).toEqual([
        { method: "toThread", threadId: "thr-7" },
      ]);
      fireEvent.click(slot.getByRole("button", { name: /Calibrate/ }));
      expect(slot.navigateCalls).toContainEqual({
        method: "toPluginPanel",
        path: "github",
        options: { subPath: "pulls/orbit/beacon/7" },
      });
    },
  );

  it("выбирает первый доступный репозиторий после загрузки при прямом открытии формы", async () => {
    const createIssue = () => ({ number: 8 });
    const slot = renderSlot(
      app.navPanels[0]!,
      { subPath: "new" },
      {
        uiPreferences: { "appearance.language": "ru" },
        rpc: { status: () => ready, createIssue },
      },
    );
    await act(async () => {});
    const repo = slot.getByRole("combobox", { name: "Репозиторий" });
    expect(repo.textContent).toContain("orbit/beacon");
    fireEvent.change(slot.getByRole("textbox", { name: "Заголовок" }), {
      target: { value: "Signal" },
    });
    slot.getByRole("textbox", { name: "Описание (Markdown)" });
    await act(async () => {
      slot.getByRole("button", { name: "Создать задачу" }).click();
    });
    expect(slot.inspection.rpcCalls).toContainEqual({
      method: "createIssue",
      input: { repo: "orbit/beacon", title: "Signal", body: "" },
    });
  });

  it("различает PR с одинаковыми номерами и заголовками в разных репозиториях", async () => {
    const slot = renderSlot(
      app.threadPanelActions[0]!,
      { threadId: "thr-7", environment: null, params: null },
      {
        rpc: {
          pullForThread: () => ({ pull: null }),
          listItems: () => ({
            items: repos.map(({ repo }) => ({ ...pull, repo })),
          }),
          getPull: () => ({
            pull: { ...pull, repo: "orbit/relay", checks: [] },
          }),
          listLinks: () => ({ links: {} }),
        },
      },
    );
    const pick = await slot.findByRole("button", { name: /orbit\/relay/ });
    expect(pick.querySelector('[class~="hidden"]')?.textContent).not.toBe(
      "orbit/relay",
    );
    await act(async () => pick.click());
    expect(slot.inspection.rpcCalls).toContainEqual({
      method: "getPull",
      input: { repo: "orbit/relay", number: 7 },
    });
    expect(slot.queryByRole("tree")).toBeNull();
  });
});

describe("Проверки PR", () => {
  it("оставляет выход при ошибке и повторяет запрос для того же PR", async () => {
    let calls = 0;
    const slot = renderSlot(
      app.navPanels[0]!,
      { subPath: "pulls/orbit/beacon/7" },
      {
        uiPreferences: { "appearance.language": "ru" },
        rpc: {
          status: () => ready,
          getPull: () => {
            if (++calls === 1) throw new Error("Offline");
            return {
              pull: {
                ...pull,
                checks: [{ name: "test", status: "neutral", url: "" }],
              },
            };
          },
          listLinks: () => ({ links: {} }),
        },
      },
    );
    expect((await slot.findByRole("alert")).textContent).toContain("Offline");
    slot.getByRole("button", { name: "Назад" });
    fireEvent.click(slot.getByRole("button", { name: "Повторить" }));
    const checks = within(await slot.findByRole("tree", { name: "Проверки" }));
    const summary = checks.getByRole("treeitem", { expanded: false });
    expect(summary.textContent).toContain("Нейтрально");
    expect(summary.textContent).not.toContain("В процессе");
    expect(slot.queryByRole("alert")).toBeNull();
    expect(calls).toBe(2);
    slot.getByRole("textbox", { name: "Комментарий" });
  });

  it("различает смену меток и исполнителей и сохраняет уже выбранные метки", async () => {
    const slot = renderSlot(
      app.navPanels[0]!,
      { subPath: "issues/orbit/beacon/7" },
      {
        uiPreferences: { "appearance.language": "ru" },
        rpc: {
          status: () => ready,
          getIssue: () => ({
            issue: { ...pull, kind: "issue", labels: ["blue"] },
          }),
          listLinks: () => ({ links: {} }),
          repositoryLabels: () => ({ labels: ["blue", "lime"] }),
          setLabels: () => ({ ok: true }),
          viewer: () => ({ login: "pilot" }),
        },
      },
    );
    await slot.findByRole("button", { name: "Изменить исполнителей" });
    const labels = slot.getByRole("button", { name: "Изменить метки" });
    fireEvent.keyDown(labels, { key: "Enter" });
    const lime = await slot.findByRole("menuitemcheckbox", { name: "lime" });
    await act(async () => lime.click());
    expect(slot.inspection.rpcCalls).toContainEqual({
      method: "setLabels",
      input: { repo: "orbit/beacon", number: 7, labels: ["blue", "lime"] },
    });
  });

  it.each(["en", "ru"] as const)(
    "показывает статусы текстом и раскрывает дерево с клавиатуры (%s)",
    async (language) => {
      const ru = language === "ru";
      const checks = ["success", "failure", "pending", "neutral"].map(
        (status, index) => ({
          name: `job-${index}`,
          status,
          url: index === 1 ? "https://example.test/log" : "",
        }),
      );
      const slot = renderSlot(
        app.navPanels[0]!,
        { subPath: "pulls/orbit/beacon/7" },
        {
          uiPreferences: { "appearance.language": language },
          rpc: {
            status: () => ready,
            getPull: () => ({ pull: { ...pull, checks } }),
            listLinks: () => ({ links: {} }),
          },
        },
      );
      const tree = within(
        await slot.findByRole("tree", { name: ru ? "Проверки" : "Checks" }),
      );
      const summary = tree.getByRole("treeitem", { expanded: true });
      const states = ru
        ? ["Успешно", "Ошибка", "В процессе", "Нейтрально"]
        : ["Passed", "Failed", "Pending", "Neutral"];
      for (const [index, status] of states.entries()) {
        const row = tree.getByRole("treeitem", {
          name: `job-${index}, ${status}`,
        });
        expect(within(row).getByText(status)).toBeTruthy();
      }
      expect(
        tree.getByRole("link", { name: /job-1/ }).getAttribute("href"),
      ).toBe("https://example.test/log");
      fireEvent.keyDown(summary, { key: "ArrowLeft" });
      expect(tree.queryAllByRole("treeitem")).toHaveLength(1);
      fireEvent.keyDown(summary, { key: "ArrowRight" });
      fireEvent.keyDown(summary, { key: "ArrowDown" });
      expect(document.activeElement).toBe(tree.getAllByRole("treeitem")[1]);
    },
  );
});

describe("GitHub app navigation", () => {
  it("opens issue details in the URL-backed page instead of a fixed tab", async () => {
    const panel = app.navPanels[0]!;
    expect(panel.fixedTabs).toBeUndefined();

    const slot = renderSlot(
      panel,
      { subPath: "issues" },
      {
        rpc: {
          listItems: () => ({
            items: [
              {
                repo: "acme/widgets",
                number: 42,
                kind: "issue",
                title: "Route-backed issue",
                state: "OPEN",
                author: "octocat",
                labels: [],
                assignees: [],
                url: "https://github.com/acme/widgets/issues/42",
                body: "",
                updatedAt: "2026-08-20T00:00:00.000Z",
              },
            ],
          }),
          listLinks: () => ({ links: {} }),
          status: () => ({
            ghOk: true,
            ghState: "ready",
            ghError: null,
            repos: [{ repo: "acme/widgets", projectId: null }],
            lastSyncedAt: null,
          }),
          viewer: () => ({ login: "octocat" }),
        },
      },
    );

    (await slot.findByText("Route-backed issue")).click();
    expect(slot.navigateCalls).toContainEqual({
      method: "toPluginPanel",
      path: "github",
      options: { subPath: "issues/acme/widgets/42" },
    });
    slot.lifecycle.unmount();
  });

  it("keeps removed pull-request files out of live workspace navigation", async () => {
    const slot = renderSlot(
      app.threadPanelActions[0]!,
      { threadId: "thr-1", environment: null, params: null },
      {
        rpc: {
          pullForThread: () => ({
            pull: {
              repo: "acme/widgets",
              number: 42,
              environmentId: "env-1",
            },
          }),
          getPull: () => ({
            pull: {
              repo: "acme/widgets",
              number: 42,
              title: "Navigation fix",
              state: "OPEN",
              author: "octocat",
              body: "",
              url: "https://github.com/acme/widgets/pull/42",
              createdAt: "2026-08-20T00:00:00.000Z",
              updatedAt: "2026-08-20T00:00:00.000Z",
              baseRefName: "main",
              headRefName: "fix-navigation",
              additions: 1,
              deletions: 1,
              changedFiles: 2,
              labels: [],
              assignees: [],
              reviewDecision: "",
              mergeStateStatus: "CLEAN",
              reviewRequests: [],
              checks: [],
              comments: [],
              reviews: [],
              reviewThreads: [],
              files: [
                {
                  path: "removed.ts",
                  status: "removed",
                  additions: 0,
                  deletions: 1,
                  patch: "@@ -1 +0,0 @@\n-removed",
                },
                {
                  path: "modified.ts",
                  status: "modified",
                  additions: 1,
                  deletions: 0,
                  patch: "@@ -0,0 +1 @@\n+added",
                },
              ],
            },
          }),
          listLinks: () => ({ links: {} }),
        },
      },
    );

    await act(async () => {});
    const removedFile = slot.getByText("removed.ts");
    const modifiedFile = slot.getByText("modified.ts");
    expect(removedFile.closest("a")).toBeNull();
    expect(modifiedFile.closest("a")?.getAttribute("href")).toBe(
      "./modified.ts",
    );

    const diffToggle = removedFile.parentElement?.querySelector("button");
    if (!(diffToggle instanceof HTMLButtonElement)) {
      throw new Error("removed file diff toggle was not rendered");
    }
    expect(diffToggle.getAttribute("aria-label")).toBe(
      "Expand removed.ts diff",
    );
    await act(async () => diffToggle.click());
    const diff = slot.getByTestId("pult-diff");
    expect(diff.getAttribute("data-path")).toBe("removed.ts");
    expect(diffToggle.getAttribute("aria-label")).toBe(
      "Collapse removed.ts diff",
    );
    slot.lifecycle.unmount();
  });
});
