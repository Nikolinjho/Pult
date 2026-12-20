import { expect, it, vi } from "vitest";
import {
  createFakePluginHost,
  makeHostResponse,
  makeQueueEntry,
  makeTurnFailedEvent,
} from "@pult/plugin-sdk/testing";
import plugin from "./server.js";
import { usageListMethod, usageFetchMethod } from "./usage-source-contract.js";

it("lists cheaply, fetches only the selected source/provider, preserves failed measurements, and evicts removed resources", async () => {
  let enabled = true;
  let failure = false;
  let hasWork = true;
  const rpc = vi.fn(async ({ pluginId, method, input }) => {
    if (method === usageListMethod)
      return pluginId === "pool"
        ? {
            label: "Account Pooler",
            resources: [
              {
                id: "claude",
                providerId: "claude-code",
                label: "claude@example.com",
                scope: { kind: "shared" },
              },
              {
                id: "personal",
                providerId: "codex",
                label: "personal@example.com",
                scope: { kind: "shared" },
              },
              ...(hasWork
                ? [
                    {
                      id: "work",
                      providerId: "codex",
                      label: "work@example.com",
                      scope: { kind: "shared" },
                    },
                  ]
                : []),
            ],
          }
        : {
            resources: [
              {
                id: "host",
                providerId: "codex",
                label: "Codex",
                scope: { kind: "host", hostId: "host", hostName: "Machine" },
              },
            ],
          };
    if (failure && input.resourceId === "claude") {
      return {
        observedAt: null,
        usage: {
          status: "error",
          message: "Subscription required.",
          accountEmail: null,
          planLabel: null,
        },
      };
    }
    if (failure && input.resourceId === "work")
      throw new Error("Upstream failed");
    return {
      observedAt: 123,
      usage: {
        status: "ok",
        accountEmail: `${input.resourceId}@example.com`,
        planLabel: null,
        windows: [
          {
            id: "week",
            label: "Weekly",
            usedPercent: 42,
            resetsAt: null,
            model: null,
            cost: null,
          },
        ],
      },
    };
  });
  const host = createFakePluginHost({
    pluginId: "provider-usage",
    sdk: {
      system: { config: async () => ({ primaryHostId: null }) },
      hosts: {
        list: async () => [
          makeHostResponse({
            id: "host",
            name: "Machine",
            status: "connected",
          }),
        ],
      },
      providers: {
        list: async () => [
          { id: "codex", displayName: "Codex", logoUrl: "/codex.svg" },
          {
            id: "claude-code",
            displayName: "Claude Code",
            logoUrl: "/claude.svg",
          },
        ],
      },
      plugins: {
        experimental_discoverRpc: async () =>
          enabled
            ? [
                {
                  pluginId: "pool",
                  displayName: "Account Pooler",
                  method: usageListMethod,
                },
                {
                  pluginId: "local",
                  displayName: "Codex",
                  method: usageListMethod,
                },
              ]
            : [],
        callRpc: rpc,
      },
    },
  });
  plugin(host.pult);
  const request = {
    force: false,
    machineIds: null,
    providerIds: [],
    maxAgeMs: 60_000,
  };
  try {
    const listed = await host.harness.behavior.callRpc("getUsage", request);
    expect(listed).toMatchObject({
      machines: [
        { id: "host" },
        {
          id: "source:pool",
          providers: [
            { providerId: "codex", usage: null },
            { providerId: "codex", usage: null },
            { providerId: "claude-code", usage: null },
          ],
        },
      ],
    });
    expect(
      rpc.mock.calls.every(([args]) => args.method === usageListMethod),
    ).toBe(true);
    const target = {
      ...request,
      machineIds: ["source:pool"],
      providerIds: ["codex"],
    };
    await host.harness.behavior.callRpc("getUsage", target);
    expect(
      rpc.mock.calls
        .filter(([args]) => args.method === usageFetchMethod)
        .map(([args]) => [
          args.pluginId,
          args.input.resourceId,
          args.input.refresh,
        ]),
    ).toEqual([
      ["pool", "personal", false],
      ["pool", "work", false],
    ]);
    await host.harness.behavior.callRpc("getUsage", target);
    expect(
      rpc.mock.calls.filter(([args]) => args.method === usageFetchMethod),
    ).toHaveLength(2);
    failure = true;
    expect(
      await host.harness.behavior.callRpc("getUsage", {
        ...target,
        providerIds: ["codex", "claude-code"],
        force: true,
      }),
    ).toMatchObject({
      machines: [
        { id: "host" },
        {
          id: "source:pool",
          error: null,
          providers: [
            { usage: { status: "ok" } },
            {
              usage: { status: "ok" },
              refreshError: "Usage could not be refreshed.",
            },
            { usage: { status: "error", message: "Subscription required." } },
          ],
        },
      ],
    });
    failure = false;
    hasWork = false;
    expect(
      await host.harness.behavior.callRpc("getUsage", {
        ...target,
        force: true,
      }),
    ).toMatchObject({
      machines: [
        { id: "host" },
        {
          id: "source:pool",
          error: null,
          providers: [{ id: "pool:personal" }, { id: "pool:claude" }],
        },
      ],
    });
    await host.harness.behavior.callRpc("getUsage", {
      ...target,
      providerIds: ["claude-code"],
    });
    expect(
      rpc.mock.calls
        .filter(([args]) => args.method === usageFetchMethod)
        .at(-1)?.[0].input.resourceId,
    ).toBe("claude");
    await host.harness.behavior.callRpc("getUsage", {
      ...target,
      machineIds: null,
    });
    expect(
      rpc.mock.calls
        .filter(([args]) => args.method === usageFetchMethod)
        .at(-1)?.[0].pluginId,
    ).toBe("local");
    enabled = false;
    expect(
      await host.harness.behavior.callRpc("getUsage", request),
    ).toMatchObject({ machines: [{ id: "host", providers: [] }] });
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

it("keeps an unconfigured shared group without hosts or measurement requests", async () => {
  const rpc = vi.fn(async () => ({ label: "Account Pooler", resources: [] }));
  const host = createFakePluginHost({
    pluginId: "provider-usage",
    sdk: {
      system: { config: async () => ({ primaryHostId: null }) },
      hosts: { list: async () => [] },
      providers: { list: async () => [] },
      plugins: {
        experimental_discoverRpc: async () => [
          { pluginId: "pool", displayName: "Pool", method: usageListMethod },
        ],
        callRpc: rpc,
      },
    },
  });
  plugin(host.pult);
  try {
    await expect(
      host.harness.behavior.callRpc("getUsage", {
        force: false,
        machineIds: null,
        providerIds: [],
        maxAgeMs: 0,
      }),
    ).resolves.toEqual({
      machines: [
        {
          id: "source:pool",
          displayName: "Account Pooler",
          status: "connected",
          providers: [],
          error: null,
        },
      ],
    });
    expect(rpc).toHaveBeenCalledTimes(1);
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

it("collapses known account observations per machine, preserves unknown identities, and normalizes display labels", async () => {
  const { pult, harness } = createFakePluginHost({
    sdk: {
      system: { config: async () => ({ primaryHostId: null }) },
      hosts: {
        list: async () => [
          makeHostResponse({ id: "host", status: "connected" }),
        ],
      },
      providers: { list: async () => [] },
      plugins: {
        experimental_discoverRpc: async () => [
          { pluginId: "adapter", displayName: "Adapter" },
          { pluginId: "custom", displayName: "Custom" },
        ],
        callRpc: async ({ pluginId, method }) =>
          method === usageListMethod
            ? {
                resources: [
                  {
                    id: "account",
                    providerId: "codex",
                    accountKey: null,
                    label: "same@example.com",
                    scope: { kind: "host", hostId: "host", hostName: "Host" },
                  },
                  {
                    id: "unknown",
                    providerId: "other",
                    accountKey: null,
                    label: "same@example.com",
                    scope: { kind: "host", hostId: "host", hostName: "Host" },
                  },
                ],
              }
            : {
                accountKey: "issuer:account:1",
                observedAt: 123,
                usage: {
                  status: "ok",
                  accountEmail: "same@example.com",
                  planLabel: "max",
                  plan: { id: "max", multiplier: 20 },
                  windows: [
                    {
                      id: "week",
                      kind: "weekly",
                      label: "168 hour window",
                      model: null,
                      resetsAt: null,
                      cost: null,
                      usedPercent: pluginId === "adapter" ? 42 : 81,
                    },
                  ],
                },
              },
      },
    },
  });
  try {
    plugin(pult);
    const snapshot = await harness.behavior.callRpc("getUsage", {
      force: false,
      machineIds: ["host"],
      providerIds: ["codex"],
      maxAgeMs: 0,
    });
    expect(snapshot).toMatchObject({
      machines: [
        {
          providers: [
            {
              id: "adapter:account",
              usage: {
                planLabel: "Max (20x)",
                windows: [{ label: "Weekly limit", usedPercent: 42 }],
              },
            },
            { id: "adapter:unknown", usage: null },
            { id: "custom:unknown", usage: null },
          ],
        },
      ],
    });
    expect(JSON.stringify(snapshot)).not.toContain('"usedPercent":81');
  } finally {
    await harness.lifecycle.dispose();
  }
});

it.each([
  ["Weekly limit", "Weekly limit"],
  ["Current session", "Five-hour limit"],
])(
  "показывает исчерпанный лимит %s один раз для нескольких тредов",
  async (reportedLabel, expectedLabel) => {
    const host = createFakePluginHost({ pluginId: "provider-usage" });
    plugin(host.pult);
    const resetsAt = Date.now() + 10_000;
    try {
      for (const threadId of ["thread-one", "thread-two"]) {
        await host.harness.behavior.emitThreadEvent(
          "turn.failed",
          makeTurnFailedEvent({
            threadId,
            rateLimits: {
              providerId: "codex",
              status: "blocked",
              kind: "subscription-window",
              windows: [
                {
                  providerKey: "primary",
                  label: reportedLabel,
                  status: "blocked",
                  resetsAtMs: resetsAt,
                },
              ],
              reachedReason: "rate_limit_reached",
              overageStatus: null,
              overageReason: null,
            },
          }),
        );
      }
      expect(host.harness.realtimeSignals).toHaveLength(1);
      expect(host.harness.realtimeSignals[0]).toMatchObject({
        channel: "limit-reached",
        payload: {
          providerId: "codex",
          windowLabel: expectedLabel,
          resetsAt,
          usedPercent: 100,
          blocked: true,
        },
      });
    } finally {
      await host.harness.lifecycle.dispose();
    }
  },
);

it("показывает наибольшую пройденную ступень один раз за окно и учитывает сброс", async () => {
  let usedPercent = 10;
  let resetsAt = new Date(Date.now() + 3_600_000).toISOString();
  const source = {
    pluginId: "pool",
    displayName: "Pool",
    method: usageListMethod,
  };
  const host = createFakePluginHost({
    pluginId: "provider-usage",
    settings: { notificationFrequency: "Every 20%" },
    sdk: {
      hosts: { list: async () => [] },
      providers: { list: async () => [] },
      system: { config: async () => ({ primaryHostId: null }) },
      plugins: {
        experimental_discoverRpc: async () => [source],
        callRpc: async ({ method }) =>
          method === usageListMethod
            ? {
                resources: [
                  {
                    id: "codex-account",
                    providerId: "codex",
                    label: "Account",
                    scope: { kind: "shared" },
                  },
                ],
              }
            : {
                observedAt: Date.now(),
                usage: {
                  status: "ok",
                  accountEmail: null,
                  planLabel: null,
                  windows: [
                    {
                      id: "weekly",
                      kind: "weekly",
                      label: "Weekly",
                      usedPercent,
                      resetsAt,
                      model: null,
                      cost: null,
                    },
                  ],
                },
              },
      },
    },
  });
  plugin(host.pult);
  const refresh = () =>
    host.harness.behavior.callRpc("getUsage", {
      force: true,
      machineIds: null,
      providerIds: ["codex"],
      maxAgeMs: 0,
    });
  try {
    for (const percent of [10, 39, 65, 74, 41, 84, 100, 100]) {
      usedPercent = percent;
      await refresh();
    }
    const retryAt = Date.parse(resetsAt) + 30_000;
    await host.harness.behavior.emitThreadEvent(
      "turn.failed",
      makeTurnFailedEvent({
        threadId: "blocked-thread",
        rateLimits: {
          providerId: "codex",
          status: "blocked",
          kind: "subscription-window",
          windows: [
            {
              providerKey: "secondary",
              label: "Weekly limit",
              status: "blocked",
              resetsAtMs: Date.parse(resetsAt),
            },
          ],
          reachedReason: null,
          overageStatus: null,
          overageReason: null,
        },
      }),
    );
    await host.harness.behavior.emitThreadEvent("message.queued", {
      entry: makeQueueEntry({
        threadId: "blocked-thread",
        sendAt: retryAt,
        payload: {
          kind: "retry",
          retryOfTurnRequestId: "request-original",
          attempt: 2,
          reason: "Rate limited",
        },
      }),
    });

    resetsAt = new Date(Date.now() + 7 * 24 * 3_600_000).toISOString();
    usedPercent = 21;
    await refresh();
    const alerts = host.harness.realtimeSignals.filter(
      ({ channel }) => channel === "limit-reached",
    );
    expect(host.harness.realtimeSignals).toContainEqual(
      expect.objectContaining({
        channel: "limit-retry",
        payload: { id: 4, retryAt },
      }),
    );
    expect(alerts.map(({ payload }) => payload)).toEqual(
      [39, 65, 84, 100, 21].map((percent) =>
        expect.objectContaining({
          usedPercent: percent,
          blocked: percent === 100,
        }),
      ),
    );
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

it("сохраняет порог после перезапуска, различает модели и независимо сбрасывает пятичасовой и недельный лимиты", async () => {
  const now = Date.now();
  const hour = 3_600_000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  let fiveHourReset = now + hour;
  const weekReset = now + 168 * hour;
  let fiveHour = 14;
  let opus = 14;
  let sonnet = 0;
  const source = {
    pluginId: "claude",
    displayName: "Claude",
    method: usageListMethod,
  };
  let host = createFakePluginHost({
    pluginId: "provider-usage",
    sdk: {
      hosts: { list: async () => [] },
      providers: { list: async () => [] },
      system: { config: async () => ({ primaryHostId: null }) },
      plugins: {
        experimental_discoverRpc: async () => [source],
        callRpc: async ({ method }) =>
          method === usageListMethod
            ? {
                resources: [
                  {
                    id: "acct",
                    providerId: "claude-code",
                    accountKey: "issuer:1",
                    label: "Claude",
                    scope: { kind: "shared" },
                  },
                ],
              }
            : {
                observedAt: Date.now(),
                usage: {
                  status: "ok",
                  accountEmail: null,
                  planLabel: null,
                  windows: [
                    {
                      id: "five_hour",
                      kind: "five-hour",
                      model: null,
                      usedPercent: fiveHour,
                      resetsAt: new Date(fiveHourReset).toISOString(),
                      label: "Current session",
                      cost: null,
                    },
                    ...(
                      [
                        ["opus", opus],
                        ["sonnet", sonnet],
                      ] as const
                    ).map(([model, usedPercent]) => ({
                      id: String(model),
                      kind: "weekly",
                      model,
                      usedPercent,
                      resetsAt: new Date(weekReset).toISOString(),
                      label: String(model),
                      cost: null,
                    })),
                  ],
                },
              },
      },
    },
  });
  plugin(host.pult);
  const refresh = () =>
    host.harness.behavior.callRpc("getUsage", {
      force: true,
      machineIds: null,
      providerIds: ["claude-code"],
      maxAgeMs: 0,
    });
  const alerts = () =>
    host.harness.realtimeSignals
      .filter(({ channel }) => channel === "limit-reached")
      .map(({ payload }) => payload);
  try {
    await refresh();
    expect(alerts()).toHaveLength(0);
    fiveHour = 15;
    opus = 15;
    await refresh();
    expect(alerts()).toHaveLength(2);
    host = await host.harness.lifecycle.reload(plugin);
    fiveHour = 29;
    opus = 25;
    sonnet = 20;
    fiveHourReset += 1_000;
    await refresh();
    for (fiveHour of [30, 44, 45, 59, 60, 74, 75, 89, 90, 99]) {
      await refresh();
    }
    fiveHour = 100;
    opus = 100;
    await refresh();
    await refresh();
    clock.mockReturnValue(fiveHourReset + 1);
    fiveHourReset += 5 * hour;
    fiveHour = 20;
    await refresh();
    expect(alerts()).toEqual(
      [
        ["Weekly · Sonnet", 20],
        ["Five-hour limit", 30],
        ["Five-hour limit", 45],
        ["Five-hour limit", 60],
        ["Five-hour limit", 75],
        ["Five-hour limit", 90],
        ["Five-hour limit", 100],
        ["Weekly · Opus", 100],
        ["Five-hour limit", 20],
      ].map(([windowLabel, usedPercent]) =>
        expect.objectContaining({
          windowLabel,
          usedPercent,
          blocked: usedPercent === 100,
        }),
      ),
    );
  } finally {
    clock.mockRestore();
    await host.harness.lifecycle.dispose();
  }
});

it("сохраняет исчерпанный недельный лимит без времени сброса при повторных ошибках", async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  const host = createFakePluginHost({ pluginId: "provider-usage" });
  plugin(host.pult);
  const fail = () =>
    host.harness.behavior.emitThreadEvent(
      "turn.failed",
      makeTurnFailedEvent({
        rateLimits: {
          providerId: "claude-code",
          status: "blocked",
          kind: "subscription-window",
          windows: [
            {
              providerKey: "seven_day_opus",
              label: "Weekly Opus limit",
              status: "blocked",
              resetsAtMs: null,
            },
          ],
          reachedReason: null,
          overageStatus: null,
          overageReason: null,
        },
      }),
    );
  try {
    await fail();
    clock.mockReturnValue(now + 24 * 3_600_000);
    await fail();
    expect(
      host.harness.realtimeSignals.filter(
        ({ channel }) => channel === "limit-reached",
      ),
    ).toHaveLength(1);
    clock.mockReturnValue(now + 7 * 24 * 3_600_000);
    await fail();
    expect(
      host.harness.realtimeSignals.filter(
        ({ channel }) => channel === "limit-reached",
      ),
    ).toHaveLength(2);
  } finally {
    clock.mockRestore();
    await host.harness.lifecycle.dispose();
  }
});
