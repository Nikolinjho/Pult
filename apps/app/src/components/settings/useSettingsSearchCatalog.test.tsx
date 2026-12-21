// @vitest-environment jsdom

import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { makeHost, makeProviderInfo } from "@pult/test-helpers/domain-fixtures";
import {
  hostsQueryKey,
  pluginListQueryKey,
  sidebarNavigationQueryKey,
  systemAiServicesQueryKey,
  systemConfigQueryKey,
  systemProviderCatalogQueryKey,
  systemProvidersQueryKey,
} from "@/hooks/queries/query-keys";
import { makeProjectWithThreadsResponse } from "@/test/fixtures/projects";
import {
  makeInstalledPlugin,
  makePluginRegistrationSet,
} from "@/test/fixtures/plugins";
import { makeSystemConfig } from "@/test/fixtures/system-config";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import {
  resetPluginSlotStoreForTest,
  setPluginSlotRegistrations,
} from "@/lib/plugin-slots";
import { buildSettingsSearchItems, searchSettings } from "./settings-search";
import {
  SETTINGS_NAV_SECTIONS,
  PHONE_ACCESS_PLUGIN_ID,
} from "./settings-sections";
import { translateRussianSetting } from "./settings-i18n";
import { useSettingsSearchCatalog } from "./useSettingsSearchCatalog";

afterEach(() => {
  cleanup();
  resetPluginSlotStoreForTest();
});

it("находит настройки по установленным плагинам, сочетаниям клавиш и доступным на сервере именам", () => {
  const { queryClient, wrapper } = createQueryClientTestHarness({
    queries: { staleTime: Infinity },
  });
  queryClient.setQueryData(
    systemConfigQueryKey(),
    makeSystemConfig({
      customThemes: ["Night moss"],
      keybindings: [
        {
          command: "thread.rename",
          shortcut: {
            key: "F8",
            mod: false,
            control: false,
            meta: false,
            alt: false,
            shift: false,
          },
          desktopOnly: false,
          when: { all: [], none: [] },
        },
      ],
    }),
  );
  queryClient.setQueryData(systemProvidersQueryKey(), [
    makeProviderInfo({ id: "marsh", displayName: "Marsh writer" }),
  ]);
  queryClient.setQueryData(systemProviderCatalogQueryKey(), []);
  queryClient.setQueryData(systemAiServicesQueryKey(), {
    services: [
      {
        id: "titles",
        pluginId: "nimbus",
        displayName: "Mist titles",
        tasks: ["thread-title"],
        status: { ready: true },
      },
    ],
  });
  queryClient.setQueryData(hostsQueryKey(), [
    makeHost({ id: "fen", name: "Fen room" }),
  ]);
  queryClient.setQueryData(sidebarNavigationQueryKey(), {
    projects: [
      makeProjectWithThreadsResponse({ id: "grove", name: "Birch grove" }),
    ],
  });
  queryClient.setQueryData(pluginListQueryKey(true), [
    makeInstalledPlugin({
      id: "sprig",
      name: "Sprig",
      description: "Interactive flutes",
      enabled: false,
    }),
  ]);
  setPluginSlotRegistrations(
    "gale",
    makePluginRegistrationSet({
      sourceCodeRenderers: [
        { id: "shade", title: "Timber shade", component: () => null },
      ],
    }),
  );
  const { result } = renderHook(() => useSettingsSearchCatalog(true), {
    wrapper,
  });
  const catalog = {
    ...result.current,
    sections: SETTINGS_NAV_SECTIONS,
    conditions: new Set(["sourceCodeRenderers"] as const),
    pluginEntries: [],
    pluginSettings: [],
  };
  const items = buildSettingsSearchItems(catalog);
  const first = (query: string) => searchSettings(query, items)[0];
  expect(first("night moss")?.anchor).toBe("Palette");
  expect(first("F8")?.anchor).toBe("thread.rename");
  expect(first("mist titles")?.anchor).toBe("Thread titles");
  expect(first("Marsh writer")?.anchor).toBe("marsh");
  expect(first("Worked for row")?.anchor).toBe("Collapse finished turns");
  expect(first("timber shade")?.anchor).toBe("Source code");
  expect(first("fen room")?.to).toBe("/settings/machines/fen");
  expect(first("birch grove")?.to).toBe("/settings/projects/grove");
  const projectItems = items.filter(
    (item) => item.to === "/settings/projects/grove",
  );
  expect(new Set(projectItems.map((item) => item.id)).size).toBe(
    projectItems.length,
  );
  const target = {
    anchor: "Branch name pattern",
    to: "/settings/projects/grove",
  };
  expect(first("Branch name pattern")).toMatchObject(target);
  const translated = buildSettingsSearchItems({
    ...catalog,
    translate: translateRussianSetting,
  });
  expect(searchSettings("Шаблон имени ветки", translated)[0]).toMatchObject(
    target,
  );
  expect(first("interactive flutes")?.to).toBe(
    "/settings/plugins/sprig?view=installed",
  );
});

it("открывает секцию телефонного плагина на странице, где она зарегистрирована", () => {
  const items = buildSettingsSearchItems({
    sections: SETTINGS_NAV_SECTIONS,
    conditions: new Set(),
    pluginEntries: [
      {
        id: PHONE_ACCESS_PLUGIN_ID,
        label: "Fern",
        icon: null,
        hasSettingsForm: false,
      },
    ],
    pluginSettings: [],
    customSections: [
      {
        pluginId: PHONE_ACCESS_PLUGIN_ID,
        id: "phone-link",
        experimental_page: "mobile",
        description: "Amber square",
      },
    ],
  });
  expect(searchSettings("amber square", items)[0]).toMatchObject({
    anchor: "phone-link",
    to: "/settings/mobile",
  });
});

it("находит секцию плагина со страницы Appearance и ведёт на её якорь", () => {
  const items = buildSettingsSearchItems({
    sections: SETTINGS_NAV_SECTIONS,
    conditions: new Set(),
    pluginEntries: [],
    pluginSettings: [],
    customSections: [
      {
        pluginId: "willow",
        id: "row-shape",
        title: "Row shape",
        experimental_page: "appearance",
        description: "Copper lantern rows",
      },
    ],
  });
  expect(searchSettings("copper lantern", items)[0]).toMatchObject({
    anchor: "row-shape",
    title: "Row shape",
    context: "Appearance",
    to: "/settings/appearance",
  });
});
