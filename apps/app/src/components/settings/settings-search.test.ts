import { pluginCommandId } from "@pult/domain";
import { describe, expect, it } from "vitest";
import { translateRussian } from "@/lib/i18n";
import {
  buildSettingsSearchItems,
  readSettingsSearchAnchor,
  searchSettings,
  SETTINGS_SEARCH_ANCHOR_STATE_KEY,
} from "./settings-search";
import { SETTINGS_NAV_SECTIONS } from "./settings-sections";

const linearPlugin = {
  hasSettingsForm: true,
  icon: null,
  id: "linear",
  label: "Linear",
};

const linearSettings = [
  {
    description: "Used to read and update issues.",
    key: "apiKey",
    label: "API key",
    pluginId: "linear",
  },
  { description: null, key: "team", label: "Default team", pluginId: "linear" },
];

const allItems = buildSettingsSearchItems({
  conditions: new Set(["fileOpeners", "performanceDiagnostics"]),
  pluginEntries: [linearPlugin],
  pluginSettings: linearSettings,
  sections: SETTINGS_NAV_SECTIONS,
});

function searchTitles(query: string, items = allItems): string[] {
  return searchSettings(query, items).map((item) =>
    item.context === null ? item.title : `${item.context} › ${item.title}`,
  );
}

describe("searchSettings", () => {
  it("returns nothing for a blank query", () => {
    expect(searchSettings("   ", allItems)).toEqual([]);
  });

  it("ranks a title match above settings that only mention the word", () => {
    expect(searchTitles("theme")).toEqual([
      "Appearance › Theme",
      "Appearance › Palette",
    ]);
  });

  it("finds a setting by a word people remember instead of its title", () => {
    expect(searchTitles("iphone")).toEqual([
      "iPhone",
      "Remote access › Sign-in methods",
    ]);
    expect(searchTitles("telemetry")).toEqual([]);
    expect(searchTitles("dark mode")).toEqual(["Appearance › Theme"]);
    expect(searchTitles("idle timeout")).toEqual([
      "Providers › Release idle agent sessions",
    ]);
  });

  it("matches words in any order and ignores case and extra spaces", () => {
    expect(searchTitles("  PREFIX   branch ")).toEqual([
      "General › New branch prefix",
    ]);
  });

  it("puts pages ahead of single settings that match equally well", () => {
    expect(searchTitles("a").slice(0, 4)).toEqual([
      "AI services",
      "Appearance",
      "Archived threads",
      "General › App links",
    ]);
  });

  it("lists a section first, then the settings inside it", () => {
    const titles = searchTitles("experiments");
    expect(titles[0]).toBe("Experiments");
    expect(titles).toContain("Experiments › Server performance diagnostics");
  });

  it("исключает удалённые настройки из поиска", () => {
    expect(searchTitles("Early adopter")).toEqual([]);
    expect(searchTitles("Plugin updates")).not.toContain(
      "Experiments › Plugin updates",
    );
    expect(searchTitles("Server move")).not.toContain(
      "Experiments › Server move",
    );
  });

  it("находит параметры по тексту подсказки, команды и значения выпадающих списков", () => {
    expect(searchTitles("middle-click paste")).toContain(
      "General › Copy on select",
    );
    expect(searchTitles("prompt cache")).toContain(
      "Experiments › Compact before resuming expired sessions",
    );
    expect(searchTitles("focused thread")).toContain(
      "Keyboard › Rename thread",
    );
    const items = buildSettingsSearchItems({
      conditions: new Set(),
      sections: SETTINGS_NAV_SECTIONS,
      pluginEntries: [linearPlugin],
      commands: [{ id: "inspect", title: "Inspect sample", pluginId: "quill" }],
      openers: [{ title: "Notebook", extensions: ["nb"] }],
      customSections: [
        {
          id: "limits",
          title: "Usage limits",
          description: "Weekly allowance",
          pluginId: linearPlugin.id,
        },
      ],
      pluginSettings: [{ ...linearSettings[1]!, options: ["Quiet chime"] }],
    });
    expect(searchSettings("allowance", items)[0]?.anchor).toBe("limits");
    expect(searchSettings("quiet chime", items)[0]?.anchor).toBe(
      "Default team",
    );
    expect(searchSettings("notebook", items)[0]?.anchor).toBe(".nb files");
    expect(searchSettings("inspect sample", items)[0]?.anchor).toBe(
      pluginCommandId("quill", "inspect"),
    );
  });

  it("находит раздел звуков по заголовку и описанию на обоих языках", () => {
    const translations = new Map([
      ["Event sounds", "Звуки событий"],
      ["Preview the sound", "Послушать сигнал"],
    ]);
    const items = buildSettingsSearchItems({
      translate: (text) => translations.get(text) ?? text,
      sections: [],
      conditions: new Set(),
      pluginEntries: [linearPlugin],
      pluginSettings: [],
      customSections: [
        {
          pluginId: linearPlugin.id,
          id: "notification-sounds",
          title: "Event sounds",
          description: "Preview the sound",
        },
      ],
    });
    for (const query of ["звуки", "послушать", "event sounds", "preview"]) {
      expect(searchSettings(query, items)[0]).toMatchObject({
        anchor: "notification-sounds",
        title: "Звуки событий",
      });
    }
  });

  it("находит команды клавиатуры по русскому и английскому названию", () => {
    const items = buildSettingsSearchItems({
      translate: translateRussian,
      sections: SETTINGS_NAV_SECTIONS,
      conditions: new Set(),
      pluginEntries: [],
      pluginSettings: [],
    });
    for (const query of ["открыть тред 3", "open thread 3"]) {
      expect(searchSettings(query, items)[0]).toMatchObject({
        anchor: "thread.jump.3",
        title: "Открыть тред 3",
      });
    }
  });

  it("различает одноимённые команды плагинов и находит секцию без заголовка", () => {
    const items = buildSettingsSearchItems({
      sections: SETTINGS_NAV_SECTIONS,
      conditions: new Set(),
      pluginEntries: [linearPlugin],
      pluginSettings: [],
      customSections: [{ pluginId: linearPlugin.id, id: "local-rules" }],
      commands: ["quill", "mist"].map((pluginId) => ({
        pluginId,
        id: "list",
        title: "List entries",
      })),
    });
    const commands = searchSettings("list entries", items);
    expect(commands.map((result) => result.anchor)).toEqual([
      pluginCommandId("quill", "list"),
      pluginCommandId("mist", "list"),
    ]);
    expect(new Set(commands.map((result) => result.id)).size).toBe(2);
    expect(searchSettings("local rules", items)[0]).toMatchObject({
      anchor: "local-rules",
      to: "/settings/plugins/linear",
    });
  });

  it("points a setting at its section route and carries its anchor", () => {
    const [result] = searchSettings("favicon", allItems);
    expect(result).toMatchObject({
      anchor: "Favicon color",
      to: "/settings/appearance",
    });
  });

  it("finds plugin settings pages by name and by plugin id", () => {
    expect(searchSettings("lin", allItems)[0]).toMatchObject({
      anchor: null,
      title: "Linear",
      to: "/settings/plugins/linear",
    });
    expect(
      searchTitles(
        "acme",
        buildSettingsSearchItems({
          conditions: new Set(),
          pluginEntries: [
            {
              hasSettingsForm: false,
              icon: null,
              id: "acme-tracker",
              label: "Tracker",
            },
          ],
          pluginSettings: [],
          sections: [],
        }),
      ),
    ).toEqual(["Plugin settings › Tracker"]);
  });

  it("переводит раздел плагина в результатах поиска", () => {
    const items = buildSettingsSearchItems({
      conditions: new Set(),
      pluginEntries: [linearPlugin],
      pluginSettings: [],
      sections: [],
      translate: translateRussian,
    });
    expect(searchTitles("linear", items)).toEqual([
      "Настройки плагинов › Linear",
    ]);
  });

  it("finds a setting inside a plugin's page by its label, key or description", () => {
    expect(searchTitles("default team")).toEqual(["Linear › Default team"]);
    expect(searchTitles("apikey")).toEqual(["Linear › API key"]);
    expect(searchTitles("update issues")).toEqual(["Linear › API key"]);
    expect(searchSettings("api key", allItems)[0]).toMatchObject({
      anchor: "API key",
      to: "/settings/plugins/linear",
    });
  });

  it("lists a plugin's page before the settings inside it", () => {
    expect(searchTitles("linear")).toEqual([
      "Plugin settings › Linear",
      "General › App links",
      "Linear › API key",
      "Linear › Default team",
    ]);
  });

  it("leaves out settings whose section is hidden", () => {
    const withoutFiles = buildSettingsSearchItems({
      conditions: new Set(["fileOpeners"]),
      pluginEntries: [],
      pluginSettings: [],
      sections: SETTINGS_NAV_SECTIONS.filter(
        (section) => section.id !== "files",
      ),
    });
    expect(searchTitles("file openers")).toEqual(["Files › File openers"]);
    expect(searchTitles("file openers", withoutFiles)).toEqual([]);
  });
});

describe("buildSettingsSearchItems", () => {
  it("offers a conditional setting only while its row is on the page", () => {
    const titles = (conditions: ("desktopBrowser" | "diffRenderers")[]) =>
      searchTitles(
        "in-app browser",
        buildSettingsSearchItems({
          conditions: new Set(conditions),
          pluginEntries: [],
          pluginSettings: [],
          sections: SETTINGS_NAV_SECTIONS,
        }),
      );

    expect(titles(["diffRenderers"])).toEqual([]);
    expect(titles(["desktopBrowser"])).toEqual([
      "General › Open links in the in-app browser",
    ]);
  });
});

describe("readSettingsSearchAnchor", () => {
  it("reads the anchor a search result put in the location state", () => {
    expect(
      readSettingsSearchAnchor({ [SETTINGS_SEARCH_ANCHOR_STATE_KEY]: "Theme" }),
    ).toBe("Theme");
  });

  it("ignores location state that belongs to something else", () => {
    expect(readSettingsSearchAnchor(null)).toBeNull();
    expect(readSettingsSearchAnchor({ focusPrompt: true })).toBeNull();
    expect(
      readSettingsSearchAnchor({ [SETTINGS_SEARCH_ANCHOR_STATE_KEY]: 4 }),
    ).toBeNull();
  });
});

describe("настройки MR dashboard в поиске", () => {
  const mrDashboard = {
    hasSettingsForm: false,
    icon: null,
    id: "pult--mr-dashboard",
    label: "MR dashboard",
  };
  const items = buildSettingsSearchItems({
    conditions: new Set(),
    pluginEntries: [mrDashboard],
    pluginSettings: [],
    sections: SETTINGS_NAV_SECTIONS,
  });

  it("находит строки раздела Display по названию и описанию", () => {
    expect(searchTitles("refresh interval", items)).toContain(
      "MR dashboard › Refresh interval",
    );
    expect(searchTitles("source site", items)).toContain(
      "MR dashboard › Open comments",
    );
    expect(searchTitles("deploy confirmation", items)).toContain(
      "MR dashboard › Confirm runs in stages",
    );
    expect(searchTitles("failed pipeline worktree", items)).toContain(
      "MR dashboard › Start thread",
    );
    const row = items.find(
      (item) =>
        item.id === "plugin-setting:pult--mr-dashboard:showOnThreadRows",
    );
    expect(row).toMatchObject({
      anchor: "Merge request on thread rows",
      to: "/settings/plugins/pult--mr-dashboard",
    });
    expect(row?.keywords).toContain(
      "Badge under the thread title, matched by the environment's branch.",
    );
  });

  it("не добавляет эти строки, пока плагин не установлен", () => {
    expect(searchTitles("open comments")).toEqual([]);
  });
});
