// @vitest-environment jsdom

import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PultContext } from "@pult/plugin-sdk/app";
import { resetFeatureStoresForTest } from "./store";
import { FeatureWatcher, visitedPlaces } from "./watchers";

const host = vi.hoisted(() => ({
  context: {
    projectId: null,
    threadId: null,
    experimental_pluginPanel: null,
    experimental_settingsSection: null,
  } as PultContext,
  explored: [] as string[],
  setExplored: vi.fn(async (_input: unknown) => ({})),
  setPreference: vi.fn(async (_input: unknown) => ({})),
}));

vi.mock("@pult/plugin-sdk/app", () => ({
  experimental_usePanelTabs: () => ({
    open: true,
    selectedKey: "t1",
    tabs: [
      {
        key: "t1",
        title: "Diff",
        status: null,
        closable: false,
        detail: {
          kind: "plugin",
          pluginId: "acme",
          tab: {
            id: "diff",
            context: { kind: "thread" },
            availability: "fixed",
          },
          params: null,
        },
      },
    ],
  }),
  experimental_usePluginId: () => "pult-guide",
  experimental_useUiPreference: (key: string) =>
    key === "features.explored" ? host.explored : null,
  usePultContext: () => host.context,
  useSdk: () => ({
    system: {
      experimental_features: {
        list: async () => ({
          features: [
            {
              id: "acme/diff",
              pluginId: "acme",
              section: "Code review",
              title: "Diff",
              description: "Diff.",
              where: "Side panel",
              cli: null,
              show: null,
              exploredOn: "tab:acme/diff",
              since: "2026-12-01",
              explored: false,
              isNew: true,
            },
            {
              id: "acme/remote",
              pluginId: "acme",
              section: "Access",
              title: "Remote",
              description: "Remote.",
              where: "Settings",
              cli: null,
              show: null,
              exploredOn: "settings:remote-access",
              since: "2026-12-01",
              explored: false,
              isNew: true,
            },
          ],
          sections: [],
          lastOpenedAt: null,
        }),
        setExplored: host.setExplored,
      },
      uiPreferences: {
        list: async () => ({
          preferences: {
            "features.lastOpenedAt": { revision: 7, value: null },
          },
        }),
        set: host.setPreference,
      },
    },
  }),
}));

beforeEach(() => {
  resetFeatureStoresForTest();
  host.explored = [];
  host.setExplored.mockClear();
  host.setPreference.mockClear();
  host.context = {
    projectId: null,
    threadId: null,
    experimental_pluginPanel: null,
    experimental_settingsSection: null,
  };
});

afterEach(cleanup);

describe("наблюдатель за местами фич", () => {
  it("отмечает фичу выбранной вкладки и не трогает остальные", async () => {
    render(<FeatureWatcher />);
    await waitFor(() =>
      expect(host.setExplored).toHaveBeenCalledWith({
        id: "acme/diff",
        explored: true,
      }),
    );
    expect(host.setExplored).toHaveBeenCalledTimes(1);
    expect(host.setPreference).not.toHaveBeenCalled();
  });

  it("не отмечает уже исследованную фичу повторно", async () => {
    host.explored = ["acme/diff"];
    host.context = {
      ...host.context,
      experimental_settingsSection: "remote-access",
    };
    render(<FeatureWatcher />);
    await waitFor(() =>
      expect(host.setExplored).toHaveBeenCalledWith({
        id: "acme/remote",
        explored: true,
      }),
    );
    expect(host.setExplored).toHaveBeenCalledTimes(1);
  });

  it("при входе в панель запоминает время открытия с ревизией", async () => {
    host.context = {
      ...host.context,
      experimental_pluginPanel: {
        pluginId: "pult-guide",
        path: "features",
        subPath: "",
      },
    };
    render(<FeatureWatcher />);
    await waitFor(() => expect(host.setPreference).toHaveBeenCalledTimes(1));
    expect(host.setPreference).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "features.lastOpenedAt",
        expectedRevision: 7,
      }),
    );
  });
});

it("собирает открытые места из контекста и вкладок", () => {
  expect(
    visitedPlaces(
      {
        projectId: null,
        threadId: null,
        experimental_pluginPanel: {
          pluginId: "acme",
          path: "board",
          subPath: "",
        },
        experimental_settingsSection: "appearance",
      },
      { open: false, selectedKey: null, tabs: [] },
    ),
  ).toEqual([
    { kind: "panel", pluginId: "acme", path: "board" },
    { kind: "settings", section: "appearance" },
  ]);
});
