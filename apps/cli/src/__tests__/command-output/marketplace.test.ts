import { describe, expect, it, vi } from "vitest";
import {
  collectLogPayloads,
  runCommand,
  setupCommandOutputTestEnvironment,
  type CommandRegistrar,
} from "../helpers/command-output-harness.js";
import { registerMarketplaceCommands } from "../../commands/marketplace.js";

const acme = {
  name: "acme-plugins",
  displayName: "Acme Plugins",
  description: "Plugins the Acme team maintains.",
  official: false,
  enabled: true,
  canDisable: true,
  sourceKind: "https" as const,
  source: "https://acme.test/marketplace.json",
  resolvedCommit: null,
  entryCount: 2,
  lastRefreshAt: 1_700_000_000_000,
  lastAttemptAt: 1_700_000_000_000,
  lastError: null,
};

const official = {
  ...acme,
  name: "pult-community",
  displayName: "Pult Community",
  official: true,
  source: "https://relay.example.test/marketplace/v1/marketplace.json",
  entryCount: 5,
};

const bundled = {
  ...official,
  name: "pult-official",
  displayName: "Bundled with Pult",
  canDisable: false,
  sourceKind: "path" as const,
  source: "/app/builtin-plugins",
  entryCount: 25,
};

function json(value: object, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("pult marketplace", () => {
  setupCommandOutputTestEnvironment();
  const register: CommandRegistrar = (program) =>
    registerMarketplaceCommands(program, () => "http://server");

  it("lists marketplaces with their source and entry count", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      json({ marketplaces: [bundled, official, acme] }),
    );

    await runCommand(["marketplace", "list"], register);

    const output = collectLogPayloads(vi.mocked(console.log)).join("\n");
    expect(output).toContain("Bundled with Pult");
    expect(output).toContain("Pult Community");
    expect(output).toContain("Acme Plugins");
    expect(output).toContain("https://acme.test/marketplace.json");
    expect(output).not.toContain("Subdirectory");
  });

  it("lists the subdirectory a git marketplace is read from", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      json({
        marketplaces: [
          {
            ...acme,
            sourceKind: "git",
            source: "git:https://acme.test/repo.git@main",
            subdirectory: "pult",
          },
        ],
      }),
    );

    await runCommand(["marketplace", "list"], register);

    const output = collectLogPayloads(vi.mocked(console.log)).join("\n");
    expect(output).toMatch(/Source\s+Subdirectory\s+Entries/u);
    expect(output).toMatch(
      /git:https:\/\/acme\.test\/repo\.git@main\s+pult\s+2\s/u,
    );
  });

  it("reports a failed refresh and exits non-zero without hiding the rest", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      json({
        results: [
          {
            name: "pult-community",
            ok: true,
            error: null,
            marketplace: official,
          },
          {
            name: "acme-plugins",
            ok: false,
            error: "request failed with HTTP 503",
            marketplace: acme,
          },
        ],
      }),
    );

    await expect(
      runCommand(["marketplace", "refresh"], register),
    ).rejects.toThrow("process.exit:1");

    const output = collectLogPayloads(vi.mocked(console.log)).join("\n");
    expect(output).toContain("Pult Community: 5 entries");
    expect(output).toContain("acme-plugins: refresh failed");
    expect(output).toContain("keeping the last catalog");
  });

  it("exits non-zero for a failed refresh under --json too", async () => {
    const results = [
      { name: "acme-plugins", ok: false, error: "HTTP 503", marketplace: acme },
    ];
    vi.mocked(fetch).mockResolvedValueOnce(json({ results }));

    await expect(
      runCommand(["marketplace", "refresh", "--json"], register),
    ).rejects.toThrow("process.exit:1");

    expect(
      JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0])),
    ).toMatchObject([{ name: "acme-plugins", ok: false, error: "HTTP 503" }]);
  });
});
