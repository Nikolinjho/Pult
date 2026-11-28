import { describe, expect, it } from "vitest";
import { searchPluginCatalog } from "./plugin-catalog-queries";

function fetchReturning(body: unknown, status = 200): typeof fetch {
  return async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
}

describe("plugin catalog queries", () => {
  it("preserves the catalog data and an absent category", async () => {
    const data = await searchPluginCatalog(
      fetchReturning({
        results: [
          {
            entryId: "todoist",
            pluginId: "todoist",
            displayName: "Todoist",
            description: "Personal task capture",
            icon: "CheckList",
            iconUrl: null,
            source: "npm:@pult-plugins/todoist",
            marketplace: "acme-plugins",
            marketplaceDisplayName: "Acme Plugins",
            publisherKey: "acme-plugins",
            publisherLabel: "Acme Plugins",
            official: false,
            author: { name: "Acme", url: "https://acme.dev" },
            overview: "# Todoist\n\nLong-form text.\n",
            installed: false,
            conflictingInstallSource: null,
            compatible: false,
            incompatibleReason: "requires Pult >= 0.15",
          },
        ],
        collections: [
          {
            id: "new-and-notable",
            displayName: "New & notable",
            pluginIds: ["todoist"],
          },
        ],
      }),
      "todo",
    );
    expect(data).toEqual({
      entries: [
        {
          entryId: "todoist",
          pluginId: "todoist",
          displayName: "Todoist",
          description: "Personal task capture",
          icon: "CheckList",
          iconUrl: null,
          iconTinted: false,
          screenshots: [],
          overview: "# Todoist\n\nLong-form text.\n",
          collections: [],
          source: "npm:@pult-plugins/todoist",
          repositoryUrl: null,
          marketplace: "acme-plugins",
          marketplaceDisplayName: "Acme Plugins",
          publisherKey: "acme-plugins",
          publisherLabel: "Acme Plugins",
          official: false,
          listings: [],
          author: {
            name: "Acme",
            github: null,
            url: "https://acme.dev",
          },
          installed: false,
          conflictingInstallSource: null,
          installedByDefault: false,
          installs: null,
          compatible: false,
          incompatibleReason: "requires Pult >= 0.15",
        },
      ],
      collections: [
        {
          id: "new-and-notable",
          displayName: "New & notable",
          pluginIds: ["todoist"],
        },
      ],
      categories: [],
    });
  });

  it("throws instead of replacing cached search data with an empty result", async () => {
    await expect(
      searchPluginCatalog(
        fetchReturning({ error: "upstream unavailable" }, 503),
        "",
      ),
    ).rejects.toThrow("upstream unavailable");
  });
});
