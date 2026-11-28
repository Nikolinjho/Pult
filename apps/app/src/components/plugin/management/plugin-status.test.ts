import { describe, expect, it } from "vitest";
import {
  EMPTY_PLUGIN_UPDATE_STATE,
  type PluginListItem,
  type PluginUpdateState,
} from "@/hooks/queries/plugin-settings-queries";
import {
  pluginRowStatusSignal,
  pluginRuntimeStatusPresentation,
} from "./plugin-status";
import { makePluginListItem } from "@/test/fixtures/plugins";

function plugin(
  updateState: Partial<PluginUpdateState> = {},
  overrides: Partial<PluginListItem> = {},
): PluginListItem {
  return makePluginListItem({
    id: "linear",
    source: "npm:@example/linear@^1.6.0",
    rootDir: "/plugins/linear",
    version: "1.6.2",
    name: null,
    provenance: "catalog",
    catalogEntryId: "linear",
    publisherLabel: "Pult Community",
    sourceDisplay: "npm · @pult-plugins/linear · tracks compatible",
    updateState: { ...EMPTY_PLUGIN_UPDATE_STATE, ...updateState },
    ...overrides,
  });
}

describe("pluginRowStatusSignal", () => {
  it("игнорирует сведения об обновлениях для работающего плагина", () => {
    const installed = plugin({ availableLabel: "1.7.0" });

    expect(
      pluginRowStatusSignal(
        installed,
        pluginRuntimeStatusPresentation(installed),
      ),
    ).toBeNull();
  });

  it("показывает реальный сбой плагина при наличии записи о старом обновлении", () => {
    const installed = plugin(
      {
        lastFailure: { version: "1.7.0", label: "1.7.0", at: 1, detail: "old" },
      },
      { status: "error", statusDetail: "Plugin failed to start" },
    );

    expect(
      pluginRowStatusSignal(
        installed,
        pluginRuntimeStatusPresentation(installed),
      ),
    ).toEqual({
      icon: "CircleX",
      label: "Failed",
      tone: "error",
      detail: "Plugin failed to start",
    });
  });
});

describe("pluginRuntimeStatusPresentation", () => {
  it("keeps healthy and disabled lifecycle states quiet", () => {
    expect(pluginRuntimeStatusPresentation(plugin())).toBeNull();
    expect(
      pluginRuntimeStatusPresentation(
        plugin({}, { enabled: false, status: "disabled" }),
      ),
    ).toBeNull();
  });

  it("gives local and installed plugin errors appropriate recovery", () => {
    expect(
      pluginRuntimeStatusPresentation(
        plugin({}, { status: "error", source: "path:/plugins/linear" }),
      ),
    ).toMatchObject({
      label: "Failed",
      condition: "The plugin couldn't start.",
      recovery: "Fix the plugin, then reload.",
    });
    expect(
      pluginRuntimeStatusPresentation(plugin({}, { status: "error" })),
    ).toMatchObject({
      label: "Failed",
      condition: "The plugin couldn't start.",
      recovery: "Try reloading it.",
    });
  });

  it("gives missing bundled and installed plugins source-appropriate recovery", () => {
    expect(
      pluginRuntimeStatusPresentation(
        plugin(
          {},
          {
            status: "missing",
            provenance: "builtin",
            source: "builtin:linear",
          },
        ),
      ),
    ).toMatchObject({
      recovery: "Reinstall Pult.",
    });
    expect(
      pluginRuntimeStatusPresentation(plugin({}, { status: "missing" })),
    ).toMatchObject({
      recovery: "Reinstall from its source.",
    });
  });

  it("explains that saved settings automatically retry configuration", () => {
    expect(
      pluginRuntimeStatusPresentation(
        plugin({}, { status: "needs-configuration", hasSettings: true }),
      ),
    ).toMatchObject({
      label: "Needs configuration",
      condition: "Complete the required settings.",
      recovery: "",
    });
  });
  it("recovers missing local files without deleting the installation", () => {
    expect(
      pluginRuntimeStatusPresentation(
        plugin(
          {},
          {
            status: "missing",
            source: "path:/plugins/linear",
          },
        ),
      ),
    ).toMatchObject({ recovery: "Restore the folder, then reload." });
  });

  it("directs configured path failures to the path instead of reinstalling", () => {
    expect(
      pluginRuntimeStatusPresentation(
        plugin(
          {},
          {
            status: "error",
            statusDetail:
              "Configured directory /workspace/traces does not exist",
          },
        ),
      ),
    ).toMatchObject({
      condition: "Configured folder unavailable.",
      recovery: "Check the path, then reload.",
    });
  });

  it("keeps a running instance quiet after reload failure or a service restart", () => {
    expect(
      pluginRuntimeStatusPresentation(
        plugin(
          {},
          {
            status: "running",
            statusDetail: "Reload failed; previous instance retained",
          },
        ),
      ),
    ).toBeNull();
    expect(
      pluginRuntimeStatusPresentation(
        plugin(
          {},
          {
            status: "running",
            services: [
              {
                name: "sync",
                state: "backoff",
              },
            ],
          },
        ),
      ),
    ).toBeNull();
  });
});
