import type { PluginThreadEventPayloads } from "@pult/plugin-sdk";
import {
  createFakePluginHost,
  makeThreadResponse,
} from "@pult/plugin-sdk/testing";
import { EnvHttpProxyAgent } from "undici";
import { describe, expect, it, vi } from "vitest";
import {
  CLIENT_NOTIFICATION_CHANNEL,
  listPushSubscriptionsOutputSchema,
} from "./contract.js";
import {
  parseStoredNotificationLevel,
  type NotificationLevel,
} from "./preferences.js";
import { createPushNotificationsPlugin } from "./server.js";
import type {
  ExpoAlertPushMessage,
  ExpoPushMessage,
  PushSenderFetch,
} from "./sender.js";

type ThreadResponse = PluginThreadEventPayloads["thread.idle"]["thread"];
type PendingInteraction =
  PluginThreadEventPayloads["interaction.pending"]["interaction"];

const COALESCE_MS = 10;
const EXPO_URL = "http://expo.test/push";

interface FakeExpo {
  fetch: PushSenderFetch;
  requests: ExpoPushMessage[][];
  ticketErrors: Map<string, string>;
  urls: string[];
}

function createFakeExpo(): FakeExpo {
  const requests: ExpoPushMessage[][] = [];
  const ticketErrors = new Map<string, string>();
  const urls: string[] = [];
  const fetch: PushSenderFetch = async (url, init) => {
    urls.push(url);
    expect(init.dispatcher).toBeInstanceOf(EnvHttpProxyAgent);
    const messages = JSON.parse(init.body) as ExpoPushMessage[];
    requests.push(messages);
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          data: messages.map((message) => {
            const error = ticketErrors.get(message.to);
            return error === undefined
              ? { status: "ok", id: `ticket-${message.to}` }
              : { status: "error", details: { error } };
          }),
        }),
    };
  };
  return { fetch, requests, ticketErrors, urls };
}

function alertMessage(
  message: ExpoPushMessage | undefined,
): ExpoAlertPushMessage {
  if (message === undefined || !("title" in message)) {
    throw new Error("Expected an alert push message");
  }
  return message;
}

function pendingQuestion(threadId: string, prompt: string): PendingInteraction {
  return {
    id: `interaction-${threadId}`,
    threadId,
    status: "pending",
    statusReason: null,
    createdAt: 1,
    expiresAt: null,
    resolvedAt: null,
    turnId: `turn-${threadId}`,
    providerId: "codex",
    providerThreadId: `provider-${threadId}`,
    providerRequestId: `request-${threadId}`,
    origin: {
      kind: "provider",
      providerId: "codex",
      providerThreadId: `provider-${threadId}`,
      providerRequestId: `request-${threadId}`,
    },
    payload: {
      kind: "user_question",
      questions: [
        {
          id: "question-1",
          prompt,
          multiSelect: false,
          allowFreeText: true,
          required: true,
        },
      ],
    },
    resolution: null,
  };
}

interface SetupOptions {
  appUrl?: string | null;
  expo?: FakeExpo;
  fetch?: PushSenderFetch;
  now?: () => number;
}

async function setup(options: SetupOptions = {}) {
  const expo = options.expo ?? createFakeExpo();
  const threads = new Map<string, ThreadResponse>();
  const interactions = new Map<string, PendingInteraction[]>();
  const metadata = new Map<string, Record<string, unknown>>();
  const resolved: {
    threadId: string;
    interactionId: string;
    resolution: unknown;
  }[] = [];
  let nextId = 1;
  const listAncestors = vi.fn(
    async ({ threadIds }: { threadIds: readonly string[] }) => ({
      threads: [...new Set(threadIds)].flatMap((threadId) => {
        if (!threads.has(threadId)) return [];
        const ancestorIds: string[] = [];
        let parentId = threads.get(threadId)?.parentThreadId ?? null;
        while (parentId !== null && threads.has(parentId)) {
          ancestorIds.push(parentId);
          parentId = threads.get(parentId)?.parentThreadId ?? null;
        }
        return [{ threadId, ancestorIds }];
      }),
    }),
  );
  const fake = createFakePluginHost({
    pluginId: "push-notifications",
    ...(options.appUrl === undefined ? {} : { appUrl: options.appUrl }),
    settings: { expoPushUrl: EXPO_URL },
    sdk: {
      threads: {
        get: async ({ threadId }) => {
          const thread = threads.get(threadId);
          if (!thread) throw new Error("Thread not found");
          return thread;
        },
        experimental_listAncestors: listAncestors,
        experimental_listDescendants: async ({
          threadIds,
          includeArchived = false,
          includeHidden = false,
        }) => ({
          threads: [...new Set(threadIds)].flatMap((threadId) => {
            if (!threads.has(threadId)) return [];
            const walked: ThreadResponse[] = [];
            for (let index = -1; index < walked.length; index += 1) {
              const parentId = index < 0 ? threadId : walked[index]?.id;
              for (const thread of threads.values()) {
                if (thread.parentThreadId === parentId) walked.push(thread);
              }
            }
            const descendantIds = walked
              .filter(
                (thread) =>
                  (includeArchived || thread.archivedAt === null) &&
                  (includeHidden || thread.visibility === "visible"),
              )
              .map((thread) => thread.id);
            return [{ threadId, descendantIds }];
          }),
        }),
        getPluginMetadata: async ({ threadId }) => {
          if (!threads.has(threadId)) throw new Error("Thread not found");
          return metadata.get(threadId) ?? {};
        },
        updatePluginMetadata: async ({ threadId, set, remove }) => {
          if (!threads.has(threadId)) throw new Error("Thread not found");
          const next = { ...(metadata.get(threadId) ?? {}), ...set };
          for (const key of remove ?? []) delete next[key];
          if (Object.keys(next).length === 0) metadata.delete(threadId);
          else metadata.set(threadId, next);
          return next;
        },
        experimental_listPluginMetadata: async ({ threadIds }) => ({
          threads: threadIds.flatMap((threadId) => {
            const value = metadata.get(threadId);
            return value === undefined ? [] : [{ threadId, metadata: value }];
          }),
        }),
        interactions: {
          list: async ({ threadId }) => interactions.get(threadId) ?? [],
          get: async ({ threadId, interactionId }) => {
            const found = (interactions.get(threadId) ?? []).find(
              (interaction) => interaction.id === interactionId,
            );
            if (!found) throw new Error("Interaction not found");
            return found;
          },
          resolve: async (input) => {
            resolved.push(input);
            const found = (interactions.get(input.threadId) ?? []).find(
              (interaction) => interaction.id === input.interactionId,
            );
            if (!found) throw new Error("Interaction not found");
            return { ...found, status: "resolving" as const };
          },
        },
      },
    },
  });
  await createPushNotificationsPlugin({
    coalesceMs: COALESCE_MS,
    createId: () => `subscription-${nextId++}`,
    fetch: options.fetch ?? expo.fetch,
    ...(options.now === undefined ? {} : { now: options.now }),
  })(fake.pult);

  async function addSubscription(
    expoPushToken = "ExponentPushToken[phone]",
    deviceLabel = "Phone",
    platform: "ios" | "android" = "ios",
  ) {
    return fake.harness.behavior.callRpc("pushSubscriptions.add", {
      expoPushToken,
      platform,
      deviceLabel,
    });
  }

  function setThread(overrides: Partial<ThreadResponse> = {}) {
    const thread = makeThreadResponse({
      id: `thread-${threads.size + 1}`,
      projectId: "project-1",
      status: "idle",
      title: "Fix the flaky test",
      latestAttentionAt: 100,
      ...overrides,
    });
    threads.set(thread.id, thread);
    return thread;
  }

  const service = fake.harness.behavior.runService("push-sender");

  async function stopService() {
    service.controller.abort();
    await service.done;
  }

  async function cleanup() {
    await stopService();
    await fake.harness.lifecycle.dispose();
  }

  function storedLevel(threadId: string): NotificationLevel | null {
    return parseStoredNotificationLevel(metadata.get(threadId) ?? {});
  }

  function moveThread(threadId: string, parentThreadId: string | null) {
    const thread = threads.get(threadId);
    if (!thread) throw new Error("Thread not found");
    threads.set(threadId, { ...thread, parentThreadId });
  }

  async function setLevel(threadId: string, level: string) {
    return fake.harness.behavior.callRpc("threadNotifications.set", {
      threadId,
      level,
    });
  }

  async function getLevel(threadId: string) {
    const result = await fake.harness.behavior.runCli([
      "thread",
      threadId,
      "--json",
    ]);
    const { threadId: _threadId, ...row } = JSON.parse(result.stdout);
    if (result.exitCode !== 0) throw new Error(row.error.message);
    return row;
  }

  async function listLevels(threadIds: readonly string[]) {
    return fake.harness.behavior.callRpc("threadNotifications.list", {
      threadIds,
    });
  }

  function signals(channel: string) {
    return fake.harness.realtimeSignals.filter(
      (signal) => signal.channel === channel,
    );
  }

  return {
    ...fake,
    addSubscription,
    cleanup,
    clientSignals: () => signals(CLIENT_NOTIFICATION_CHANNEL),
    expo,
    getLevel,
    interactions,
    resolved,
    listAncestors,
    listLevels,
    setLevel,
    setThread,
    stopService,
    storedLevel,
    moveThread,
    threads,
  };
}

async function waitForCoalesce(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, COALESCE_MS * 4));
}

describe("RPC и CLI подписок", () => {
  it("обновляет подписку по токену, скрывает токены в списке и возвращает ошибки RPC", async () => {
    const host = await setup();
    try {
      await expect(host.addSubscription()).resolves.toEqual({
        id: "subscription-1",
        created: true,
      });
      await expect(
        host.addSubscription("ExponentPushToken[phone]", "New phone name"),
      ).resolves.toEqual({ id: "subscription-1", created: false });

      const listed = await host.harness.behavior.callRpc(
        "pushSubscriptions.list",
        {},
      );
      expect(listed).toEqual({
        subscriptions: [
          expect.objectContaining({
            id: "subscription-1",
            deviceLabel: "New phone name",
            tokenSuffix: "phone]",
          }),
        ],
      });
      expect(JSON.stringify(listed)).not.toContain("ExponentPushToken");

      await expect(
        host.harness.behavior.callRpc("pushSubscriptions.add", {
          expoPushToken: "token",
          platform: "windows",
          deviceLabel: "PC",
        }),
      ).rejects.toMatchObject({ code: "invalid_input" });
      await expect(
        host.harness.behavior.callRpc("pushSubscriptions.remove", {
          id: "missing",
        }),
      ).rejects.toMatchObject({
        code: "handler_error",
        message: "Push subscription not found: missing",
      });
      await expect(
        host.harness.behavior.callRpc("pushSubscriptions.remove", {
          id: "subscription-1",
        }),
      ).resolves.toEqual({ ok: true });
    } finally {
      await host.cleanup();
    }
  });

  it("поддерживает добавление, удаление, список и статус", async () => {
    const host = await setup();
    try {
      await expect(
        host.harness.behavior.runCli([
          "add",
          "--platform",
          "ios",
          "--label",
          "Phone",
          "--token",
          "ExponentPushToken[phone]",
        ]),
      ).resolves.toMatchObject({
        exitCode: 0,
        stdout: "Registered push device subscription-1",
      });
      const list = await host.harness.behavior.runCli(["list", "--json"]);
      expect(JSON.parse(list.stdout)).toEqual({
        subscriptions: [
          expect.objectContaining({
            id: "subscription-1",
            tokenSuffix: "phone]",
          }),
        ],
      });
      expect(list.stdout).not.toContain("ExponentPushToken");
      const status = await host.harness.behavior.runCli(["status", "--json"]);
      expect(JSON.parse(status.stdout)).toEqual({
        enabled: true,
        mobileEnabled: true,
        webEnabled: true,
        desktopEnabled: true,
        defaultLevel: "all",
        childLevel: "input-only",
        foregroundMode: "full",
        skipMobileAtComputer: false,
        notificationActions: true,
        focusedNow: false,
        atComputer: false,
        lastDesktopActiveAt: null,
        subscriptionCount: 1,
        relayUrl: EXPO_URL,
        lastSendOutcome: { status: "never" },
      });
      await expect(
        host.harness.behavior.runCli(["remove", "subscription-1"]),
      ).resolves.toMatchObject({
        exitCode: 0,
        stdout: "Removed push device subscription-1",
      });
    } finally {
      await host.cleanup();
    }
  });

  it("документирует ограничения и возвращает ошибки в формате JSON", async () => {
    const host = await setup();
    try {
      const help = (await host.harness.behavior.runCli(["add", "--help"]))
        .stdout;
      expect(help).toContain("pult push-notifications add");
      expect(help).toContain("at most 512 characters");

      const badPlatform = await host.harness.behavior.runCli([
        "add",
        "--token",
        "ExponentPushToken[watch]",
        "--platform",
        "watchos",
        "--label",
        "Watch",
      ]);
      expect(badPlatform.exitCode).toBe(1);
      expect(badPlatform.stderr).toContain(
        "invalid value 'watchos' for --platform. Expected one of: ios, android",
      );

      const guessed = await host.harness.behavior.runCli([
        "add",
        "--expo-token",
        "ExponentPushToken[tablet]",
        "--os",
        "android",
        "--device",
        "Tablet",
        "--json",
      ]);
      expect(guessed.exitCode, guessed.stderr).toBe(0);
      expect(JSON.parse(guessed.stdout)).toEqual({
        id: "subscription-1",
        created: true,
      });

      const envelope = await host.harness.behavior.runCli([
        "remove",
        "missing",
        "--json",
      ]);
      expect(envelope.exitCode).toBe(1);
      expect(JSON.parse(envelope.stdout)).toMatchObject({
        ok: false,
        error: {
          code: "subscription_not_found",
          message: "Push subscription not found: missing",
        },
      });
      expect(envelope.stderr).toContain("Push subscription not found: missing");

      const badChannel = await host.harness.behavior.runCli(["test", "sms"]);
      expect(badChannel.exitCode).toBe(1);
      expect(badChannel.stderr).toContain("Use web or desktop");
    } finally {
      await host.cleanup();
    }
  });
});

describe("Отправка уведомлений", () => {
  it("отправляет результат треда на устройства через выбранный перед отправкой сервер", async () => {
    const host = await setup();
    try {
      await host.addSubscription();
      await host.addSubscription("ExponentPushToken[tablet]", "Tablet");
      const thread = host.setThread();

      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread,
        lastAssistantText: "Done: the timer race is fixed.\nMore details.",
      });
      await host.harness.behavior.setSettings({
        expoPushUrl: "http://expo.test/changed",
      });

      await vi.waitFor(() => expect(host.expo.requests).toHaveLength(1));
      expect(host.expo.urls).toEqual(["http://expo.test/changed"]);
      expect(host.expo.requests[0]).toHaveLength(2);
      expect(host.expo.requests[0]?.[0]).toMatchObject({
        title: "Fix the flaky test",
        body: "Done: the timer race is fixed. More details.",
        data: {
          kind: "turn-finished",
          projectId: "project-1",
          threadId: thread.id,
        },
        sound: "default",
        channelId: "threads",
        priority: "high",
      });
      expect(host.expo.requests[0]?.[0]?.data).not.toHaveProperty("serverUrl");
      expect(
        host.expo.requests[0]?.map((message) => message.data.subscriptionId),
      ).toEqual(["subscription-1", "subscription-2"]);
      await vi.waitFor(async () => {
        const result = await host.harness.behavior.runCli(["status", "--json"]);
        expect(JSON.parse(result.stdout).lastSendOutcome).toMatchObject({
          status: "sent",
          sentCount: 2,
        });
      });
    } finally {
      await host.cleanup();
    }
  });

  it("превращает первый абзац в текст и подставляет названия тредов", async () => {
    const host = await setup();
    try {
      await host.addSubscription();
      host.setThread({ id: "thr_aedn9u3q8i", title: "Fix scroll jumps" });
      host.setThread({
        id: "thr_23456789ab",
        title:
          "Compare draft renderings across several viewport sizes",
      });
      const thread = host.setThread({ title: "Draft review" });

      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread,
        lastAssistantText: [
          "## Summary",
          "",
          "@thread:thr_aedn9u3q8i fixed **[#4793](https://forge.example/issues/4793)**",
          "as `9579549809`; thr_8quy6y32b5 and snake_case_name remain.",
          "Then see @thread:thr_23456789ab.",
          "",
          "Second paragraph.",
        ].join("\n"),
      });

      await vi.waitFor(() => expect(host.expo.requests).toHaveLength(1));
      expect(host.expo.requests[0]?.[0]).toMatchObject({
        title: "Draft review",
        body: "“Fix scroll jumps” fixed #4793 as 9579549809; thr_8quy6y32b5 and snake_case_name remain. Then see “Compare draft renderings across several…”.",
      });
    } finally {
      await host.cleanup();
    }
  });

  it("пропускает директивы, таблицы и JSON в предпросмотре", async () => {
    const host = await setup();
    try {
      await host.addSubscription();
      const previews = {
        Directive: [
          '::page{id="2d98aecf" version="e4d24dd2" display="inline"}',
          "",
          "Pick one icon and press Ship.",
        ],
        Table: [
          "## Result",
          "",
          "| Step | Before | After |",
          "|---|---|---|",
          "| Template | Unset | Set |",
          "The deployment did not change.",
        ],
        Json: [
          "{",
          '  "ok": true,',
          '  "enrolled": 9',
          "}",
          "",
          "All nine people are enrolled.",
        ],
        "Directive only": ['::page{id="2d98aecf" version="e4d24dd2"}'],
      };
      for (const [title, lines] of Object.entries(previews)) {
        await host.harness.behavior.emitThreadEvent("thread.idle", {
          thread: host.setThread({ title }),
          lastAssistantText: lines.join("\n"),
        });
      }

      await vi.waitFor(() => expect(host.expo.requests).toHaveLength(4));
      const bodies = Object.fromEntries(
        host.expo.requests.map((request) => [
          alertMessage(request[0]).title,
          alertMessage(request[0]).body,
        ]),
      );
      expect(bodies).toEqual({
        Directive: "Pick one icon and press Ship.",
        Table: "The deployment did not change.",
        Json: "All nine people are enrolled.",
        "Directive only": "Finished and waiting for you",
      });
    } finally {
      await host.cleanup();
    }
  });

  it("добавляет настроенный публичный адрес сервера", async () => {
    const host = await setup({ appUrl: "https://pult.example.test" });
    try {
      await host.addSubscription();
      const thread = host.setThread();

      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread,
        lastAssistantText: "Done",
      });

      await vi.waitFor(() => expect(host.expo.requests).toHaveLength(1));
      expect(host.expo.requests[0]?.[0]?.data).toEqual({
        subscriptionId: "subscription-1",
        kind: "turn-finished",
        projectId: "project-1",
        serverUrl: "https://pult.example.test",
        threadId: thread.id,
      });
    } finally {
      await host.cleanup();
    }
  });

  it("пропускает прочитанные, скрытые, архивные и устаревшие события с учётом уровня дочернего треда", async () => {
    let now = 1_000;
    const host = await setup({ now: () => now });
    try {
      await host.addSubscription();
      const child = host.setThread({ parentThreadId: "parent-1" });
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread: child,
        lastAssistantText: "Child done",
      });

      const read = host.setThread({ id: "thread-read" });
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread: read,
        lastAssistantText: "Read done",
      });
      host.threads.set(read.id, {
        ...read,
        latestAttentionAt: now + 1,
        lastReadAt: now + 1,
      });

      const stale = host.setThread({ id: "thread-stale" });
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread: stale,
        lastAssistantText: "Stale done",
      });
      host.threads.set(stale.id, { ...stale, status: "active" });

      const hidden = host.setThread({ id: "thread-hidden" });
      await host.harness.behavior.emitThreadEvent("thread.failed", {
        thread: hidden,
        error: "Failed",
      });
      host.threads.set(hidden.id, {
        ...hidden,
        status: "error",
        visibility: "hidden",
      });

      const archived = host.setThread({ id: "thread-archived" });
      await host.harness.behavior.emitThreadEvent("thread.failed", {
        thread: archived,
        error: "Failed",
      });
      host.threads.set(archived.id, {
        ...archived,
        status: "error",
        archivedAt: now,
      });
      now += 2;
      await waitForCoalesce();
      expect(host.expo.requests).toEqual([]);
      expect(host.clientSignals()).toEqual([]);
    } finally {
      await host.cleanup();
    }
  });

  it("объединяет события и повторно проверяет приоритетный запрос ввода", async () => {
    const host = await setup();
    try {
      await host.addSubscription();
      const thread = host.setThread({ status: "active", title: "Release" });
      const interaction = pendingQuestion(
        thread.id,
        "Ship to staging or production?",
      );
      host.interactions.set(thread.id, [interaction]);

      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread: { ...thread, status: "idle" },
        lastAssistantText: "Done",
      });
      await host.harness.behavior.emitThreadEvent("interaction.pending", {
        thread,
        interaction,
      });

      await vi.waitFor(() => expect(host.expo.requests).toHaveLength(1));
      expect(host.expo.requests[0]).toEqual([
        expect.objectContaining({
          title: "Release",
          body: "Ship to staging or production?",
          data: expect.objectContaining({ kind: "pending-interaction" }),
        }),
      ]);

      expect(host.clientSignals()).toMatchObject([
        { payload: { kind: "pending-interaction", eventSound: "TwoNotes" } },
      ]);
      const answered = host.setThread({ id: "thread-answered" });
      const answeredInteraction = pendingQuestion(answered.id, "Continue?");
      host.interactions.set(answered.id, [answeredInteraction]);
      await host.harness.behavior.emitThreadEvent("interaction.pending", {
        thread: answered,
        interaction: answeredInteraction,
      });
      host.interactions.set(answered.id, []);
      await waitForCoalesce();
      expect(host.expo.requests).toHaveLength(1);
    } finally {
      await host.cleanup();
    }
  });

  it("снимает доставленные уведомления на всех клиентах после прочтения", async () => {
    const host = await setup({
      appUrl: "https://pult.example.com",
    });
    try {
      await host.addSubscription();
      await host.addSubscription(
        "ExponentPushToken[pixel]",
        "Pixel",
        "android",
      );
      const notified = host.setThread();
      const quiet = host.setThread();
      const dismissals = () =>
        host.harness.realtimeSignals.filter(
          (signal) => signal.channel === "notification-dismiss",
        );

      await host.harness.behavior.emitThreadEvent("experimental_thread.read", {
        thread: notified,
      });
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread: notified,
        lastAssistantText: "Done",
      });
      await vi.waitFor(() => expect(host.expo.requests).toHaveLength(1));

      const read = { ...notified, lastReadAt: 200 };
      await host.harness.behavior.emitThreadEvent("experimental_thread.read", {
        thread: read,
      });
      await vi.waitFor(() => expect(host.expo.requests).toHaveLength(2));
      expect(host.expo.requests[1]).toEqual(
        [
          ["ExponentPushToken[phone]", "subscription-1"],
          ["ExponentPushToken[pixel]", "subscription-2"],
        ].map(([to, subscriptionId]) => ({
          to,
          data: {
            kind: "dismiss",
            threadId: notified.id,
            subscriptionId,
            serverUrl: "https://pult.example.com",
          },
          _contentAvailable: true,
          priority: "normal",
        })),
      );
      expect(dismissals().map((signal) => signal.payload)).toEqual([
        { threadId: notified.id },
      ]);

      await host.harness.behavior.emitThreadEvent("experimental_thread.read", {
        thread: read,
      });
      await host.harness.behavior.emitThreadEvent("experimental_thread.read", {
        thread: { ...quiet, lastReadAt: 200 },
      });
      await waitForCoalesce();
      expect(host.expo.requests).toHaveLength(2);
      expect(dismissals()).toHaveLength(1);
    } finally {
      await host.cleanup();
    }
  });

  it("закрывает прочитанное уведомление, доставленное только в браузер и приложение", async () => {
    const host = await setup();
    try {
      const thread = host.setThread();
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread,
        lastAssistantText: "Done",
      });
      await vi.waitFor(() => expect(host.clientSignals()).toHaveLength(1));

      await host.harness.behavior.emitThreadEvent("experimental_thread.read", {
        thread: { ...thread, lastReadAt: 200 },
      });
      await vi.waitFor(() =>
        expect(
          host.harness.realtimeSignals
            .filter((signal) => signal.channel === "notification-dismiss")
            .map((signal) => signal.payload),
        ).toEqual([{ threadId: thread.id }]),
      );
      expect(host.expo.requests).toHaveLength(0);
    } finally {
      await host.cleanup();
    }
  });

  it("группирует устройства и удаляет отозванные подписки", async () => {
    const host = await setup();
    try {
      for (let index = 0; index < 101; index += 1) {
        await host.addSubscription(
          `ExponentPushToken[device-${index}]`,
          `Device ${index}`,
        );
      }
      host.expo.ticketErrors.set(
        "ExponentPushToken[device-100]",
        "DeviceNotRegistered",
      );
      const thread = host.setThread({ status: "error" });
      await host.harness.behavior.emitThreadEvent("thread.failed", {
        thread,
        error: "Provider exited with code 1\nStack",
      });

      await vi.waitFor(() => expect(host.expo.requests).toHaveLength(2));
      expect(host.expo.requests.map((batch) => batch.length)).toEqual([100, 1]);
      await vi.waitFor(async () => {
        const listed = listPushSubscriptionsOutputSchema.parse(
          await host.harness.behavior.callRpc("pushSubscriptions.list", {}),
        );
        expect(listed.subscriptions).toHaveLength(100);
      });
      expect(JSON.stringify(host.harness.logEntries)).not.toContain(
        "ExponentPushToken",
      );
    } finally {
      await host.cleanup();
    }
  });

  it("ограничивает частоту сообщений о сетевых ошибках и выводит только идентификаторы", async () => {
    let now = 10_000;
    const host = await setup({
      now: () => now,
      fetch: async () => {
        throw new Error("ECONNREFUSED with ExponentPushToken[secret]");
      },
    });
    try {
      await host.addSubscription();
      const trigger = async (id: string) => {
        const thread = host.setThread({ id, status: "error" });
        await host.harness.behavior.emitThreadEvent("thread.failed", {
          thread,
          error: "Provider failed",
        });
        await waitForCoalesce();
      };

      await trigger("thread-first");
      now += 3_599_999;
      await trigger("thread-second");
      now += 1;
      await trigger("thread-third");

      const warnings = host.harness.logEntries.filter(
        (entry) =>
          entry.level === "warn" &&
          entry.message.startsWith("Expo push request failed"),
      );
      expect(warnings).toHaveLength(2);
      expect(warnings[0]?.message).toContain("subscription-1");
      expect(JSON.stringify(host.harness.logEntries)).not.toContain(
        "ExponentPushToken",
      );
    } finally {
      await host.cleanup();
    }
  });
});

describe("Доставка в браузер и приложение", () => {
  it("доставляет уведомление без звука при сбое чтения настройки", async () => {
    const host = await setup();
    try {
      const read = host.pult.storage.kv.get;
      vi.spyOn(host.pult.storage.kv, "get").mockImplementation((key) => {
        if (key === "event-sound:turn-finished") {
          return Promise.reject(new Error("unavailable"));
        }
        return read(key);
      });
      const thread = host.setThread();
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread,
        lastAssistantText: "Done",
      });
      await vi.waitFor(() =>
        expect(host.clientSignals()).toMatchObject([
          { payload: { kind: "turn-finished", eventSound: "Silent" } },
        ]),
      );
    } finally {
      await host.cleanup();
    }
  });

  it("сохраняет звук каждого события отдельно и оставляет мобильный звук системным", async () => {
    const host = await setup();
    try {
      const { behavior } = host.harness;
      await host.addSubscription();
      expect(await behavior.callRpc("notificationSounds.get", {})).toEqual({
        "pending-interaction": "TwoNotes",
        "turn-finished": "Chime",
        "thread-error": "Descending",
      });
      await Promise.all([
        behavior.callRpc("notificationSounds.set", {
          kind: "turn-finished",
          sound: "Silent",
        }),
        behavior.callRpc("notificationSounds.set", {
          kind: "thread-error",
          sound: "Chime",
        }),
      ]);
      for (const input of [
        { kind: "message", sound: "Silent" },
        { kind: "thread-error", sound: "unknown" },
      ]) {
        await expect(
          behavior.callRpc("notificationSounds.set", input),
        ).rejects.toMatchObject({ code: "invalid_input" });
      }
      expect(await behavior.callRpc("notificationSounds.get", {})).toEqual({
        "pending-interaction": "TwoNotes",
        "turn-finished": "Silent",
        "thread-error": "Chime",
      });
      const done = host.setThread();
      const failed = host.setThread({ status: "error" });
      await behavior.emitThreadEvent("thread.idle", {
        thread: done,
        lastAssistantText: "Done",
      });
      await behavior.emitThreadEvent("thread.failed", {
        thread: failed,
        error: "Stopped",
      });
      await vi.waitFor(() => expect(host.expo.requests).toHaveLength(2));
      expect(host.clientSignals().map(({ payload }) => payload)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            threadId: done.id,
            kind: "turn-finished",
            eventSound: "Silent",
          }),
          expect.objectContaining({
            threadId: failed.id,
            kind: "thread-error",
            eventSound: "Chime",
          }),
        ]),
      );
      expect(
        host.expo.requests.flat().map((entry) => alertMessage(entry).sound),
      ).toEqual(["default", "default"]);
    } finally {
      await host.cleanup();
    }
  });

  it("доставляет без мобильной подписки и сразу учитывает настройки каналов", async () => {
    const host = await setup();
    try {
      const thread = host.setThread();
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread,
        lastAssistantText: "Done",
      });
      await waitForCoalesce();
      expect(host.clientSignals()).toEqual([
        {
          channel: "notification",
          payload: expect.objectContaining({
            title: thread.title,
            body: "Done",
            threadId: thread.id,
            channels: ["web", "desktop"],
          }),
        },
      ]);
      await host.addSubscription();
      await host.harness.behavior.setSettings({
        mobileEnabled: false,
        webEnabled: false,
      });
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread,
        lastAssistantText: "Desktop only",
      });
      await waitForCoalesce();
      expect(host.clientSignals().at(-1)?.payload).toMatchObject({
        channels: ["desktop"],
      });
      expect(host.expo.requests).toHaveLength(0);
      await host.harness.behavior.setSettings({ desktopEnabled: false });
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread,
        lastAssistantText: "Disabled",
      });
      await waitForCoalesce();
      expect(host.clientSignals()).toHaveLength(2);
    } finally {
      await host.cleanup();
    }
  });

  it("направляет проверки из CLI и RPC только в выбранный включённый канал", async () => {
    const host = await setup();
    try {
      expect(await host.harness.behavior.runCli(["test", "web"])).toMatchObject(
        { exitCode: 0 },
      );
      expect(host.clientSignals().at(-1)?.payload).toMatchObject({
        channels: ["web"],
        threadId: null,
        kind: "message",
        eventSound: null,
      });
      await host.harness.behavior.callRpc("notifications.test", {
        channel: "desktop",
      });
      expect(host.clientSignals().at(-1)?.payload).toMatchObject({
        channels: ["desktop"],
      });
      await host.harness.behavior.setSettings({ desktopEnabled: false });
      expect(
        await host.harness.behavior.runCli(["test", "desktop"]),
      ).toMatchObject({ exitCode: 1 });
      await expect(
        host.harness.behavior.callRpc("notifications.test", {
          channel: "desktop",
        }),
      ).rejects.toThrow("disabled");
      await expect(
        host.harness.behavior.callRpc("notifications.test", { channel: "ios" }),
      ).rejects.toMatchObject({ code: "invalid_input" });
      expect(host.clientSignals()).toHaveLength(2);
    } finally {
      await host.cleanup();
    }
  });
});

describe("Пользовательские уведомления", () => {
  it("публикует для других плагинов метод notifications.send", async () => {
    const host = await setup();
    try {
      const published =
        host.harness.registrations.experimental_publishedRpcMethods;
      expect(published.map((entry) => entry.method)).toEqual([
        "notifications.send",
      ]);
      expect(published[0]?.inputSchema).toMatchObject({
        required: ["title"],
        additionalProperties: false,
      });
    } finally {
      await host.cleanup();
    }
  });

  it("доставляет уведомление без треда во все каналы", async () => {
    const host = await setup({ appUrl: "https://pult.example.test" });
    try {
      await host.addSubscription();
      const result = await host.harness.behavior.callRpc(
        "notifications.send",
        { title: `  ${"Urgent ".repeat(20)}`, body: "Production is down" },
        { experimental_caller: { kind: "plugin", pluginId: "attention" } },
      );

      expect(result).toEqual({
        ok: true,
        channels: ["web", "desktop", "mobile"],
      });
      expect(host.clientSignals()).toEqual([
        {
          channel: "notification",
          payload: expect.objectContaining({
            title: expect.stringMatching(/^Urgent .*…$/u),
            body: "Production is down",
            threadId: null,
            kind: "message",
            eventSound: null,
            channels: ["web", "desktop"],
          }),
        },
      ]);
      expect(host.expo.requests).toHaveLength(1);
      const message = alertMessage(host.expo.requests[0]?.[0]);
      expect(message.title).toHaveLength(80);
      expect(message).toMatchObject({
        to: "ExponentPushToken[phone]",
        body: "Production is down",
        channelId: "threads",
      });
      expect(message?.data).toEqual({
        subscriptionId: "subscription-1",
        kind: "message",
        serverUrl: "https://pult.example.test",
      });
      expect(
        host.harness.logEntries.some((entry) =>
          entry.message.includes("from plugin attention"),
        ),
      ).toBe(true);
      const status = await host.harness.behavior.runCli(["status", "--json"]);
      expect(JSON.parse(status.stdout).lastSendOutcome).toMatchObject({
        status: "sent",
        sentCount: 1,
      });
    } finally {
      await host.cleanup();
    }
  });

  it("возвращает только принявшие уведомление каналы", async () => {
    const host = await setup();
    try {
      await host.addSubscription();
      await host.harness.behavior.setSettings({ webEnabled: false });
      host.expo.ticketErrors.set(
        "ExponentPushToken[phone]",
        "MessageRateExceeded",
      );
      await expect(
        host.harness.behavior.callRpc("notifications.send", { title: "One" }),
      ).resolves.toEqual({ ok: true, channels: ["desktop"] });
      expect(host.expo.requests).toHaveLength(1);
      expect(host.clientSignals().at(-1)?.payload).toMatchObject({
        body: "",
        channels: ["desktop"],
      });

      host.expo.ticketErrors.clear();
      await host.harness.behavior.setSettings({
        desktopEnabled: false,
        mobileEnabled: false,
      });
      await expect(
        host.harness.behavior.callRpc("notifications.send", { title: "Two" }),
      ).resolves.toEqual({ ok: true, channels: [] });
      expect(host.expo.requests).toHaveLength(1);
      expect(host.clientSignals()).toHaveLength(1);

      const cli = await host.harness.behavior.runCli([
        "send",
        "--title",
        "Three",
        "--json",
      ]);
      expect(cli.exitCode).toBe(1);
      expect(JSON.parse(cli.stdout)).toMatchObject({
        ok: false,
        error: { code: "not_delivered" },
      });

      await host.harness.behavior.setSettings({ mobileEnabled: true });
      await expect(
        host.harness.behavior.runCli(["send", "--title", "Four", "--json"]),
      ).resolves.toMatchObject({
        exitCode: 0,
        stdout: JSON.stringify({ ok: true, channels: ["mobile"] }),
      });
      expect(host.expo.requests.at(-1)?.[0]?.data).toEqual({
        subscriptionId: "subscription-1",
        kind: "message",
      });
    } finally {
      await host.cleanup();
    }
  });

  it("открывает указанный тред и отклоняет отсутствующий или удалённый", async () => {
    const host = await setup();
    try {
      await host.addSubscription();
      const thread = host.setThread({ projectId: "project-7" });
      const deleted = host.setThread({ deletedAt: 5 });

      const cli = await host.harness.behavior.runCli([
        "send",
        "--title",
        "Review ready",
        "--body",
        "PR #12 needs you",
        "--thread",
        thread.id,
      ]);
      expect(cli).toMatchObject({
        exitCode: 0,
        stdout: "Sent to web, desktop, mobile",
      });
      expect(host.clientSignals().at(-1)?.payload).toMatchObject({
        title: "Review ready",
        threadId: thread.id,
      });
      expect(host.expo.requests[0]?.[0]?.data).toEqual({
        subscriptionId: "subscription-1",
        kind: "message",
        projectId: "project-7",
        threadId: thread.id,
      });

      for (const threadId of ["thread-missing", deleted.id]) {
        await expect(
          host.harness.behavior.callRpc("notifications.send", {
            title: "Lost",
            threadId,
          }),
        ).rejects.toMatchObject({
          code: "handler_error",
          message: `Thread not found: ${threadId}`,
        });
      }
      const missing = await host.harness.behavior.runCli([
        "send",
        "--title",
        "Lost",
        "--thread",
        "thread-missing",
        "--json",
      ]);
      expect(JSON.parse(missing.stdout)).toMatchObject({
        error: { code: "thread_not_found" },
      });
      expect(host.clientSignals()).toHaveLength(1);
      expect(host.expo.requests).toHaveLength(1);
    } finally {
      await host.cleanup();
    }
  });

  it("отклоняет пустой заголовок и прекращает отправку после остановки", async () => {
    const host = await setup();
    try {
      await expect(
        host.harness.behavior.callRpc("notifications.send", { title: "   " }),
      ).rejects.toMatchObject({ code: "invalid_input" });
      const blank = await host.harness.behavior.runCli([
        "send",
        "--title",
        " ",
      ]);
      expect(blank.exitCode).toBe(1);

      await host.stopService();
      await expect(
        host.harness.behavior.callRpc("notifications.send", { title: "Late" }),
      ).rejects.toThrow("Push notifications are not running");
      expect(host.clientSignals()).toHaveLength(0);
    } finally {
      await host.cleanup();
    }
  });
});

describe("Уровни уведомлений тредов", () => {
  it.each([
    {
      name: "потомок без настройки наследует уровень дочерних тредов",
      grandparent: "inherit",
      parent: "inherit",
      worker: "inherit",
      childLevel: "input-only",
      expected: {
        parent: { effective: "input-only", source: "child-default" },
        worker: { effective: "input-only", source: "child-default" },
      },
    },
    {
      name: "собственный уровень потомка заменяет уровень по умолчанию",
      grandparent: "inherit",
      parent: "inherit",
      worker: "all",
      childLevel: "input-only",
      expected: {
        parent: { effective: "input-only", source: "child-default" },
        worker: { effective: "all", source: "self" },
      },
    },
    {
      name: "разрешение родителя не повышает уровень потомка",
      grandparent: "inherit",
      parent: "all",
      worker: "inherit",
      childLevel: "input-only",
      expected: {
        parent: { effective: "all", source: "self" },
        worker: { effective: "input-only", source: "child-default" },
      },
    },
    {
      name: "заглушённый родитель заглушает потомка",
      grandparent: "inherit",
      parent: "muted",
      worker: "inherit",
      childLevel: "input-only",
      expected: {
        parent: { effective: "muted", source: "self" },
        worker: { effective: "muted", source: "parent" },
      },
    },
    {
      name: "заглушённый предок ограничивает всю ветку",
      grandparent: "muted",
      parent: "all",
      worker: "inherit",
      childLevel: "input-only",
      expected: {
        parent: { effective: "muted", source: "parent" },
        worker: { effective: "muted", source: "ancestor" },
      },
    },
    {
      name: "потомок учитывает запрет предка при собственном разрешении",
      grandparent: "muted",
      parent: "inherit",
      worker: "all",
      childLevel: "all",
      expected: {
        parent: { effective: "muted", source: "parent" },
        worker: { effective: "muted", source: "ancestor" },
      },
    },
  ])("$name", async ({ grandparent, parent, worker, childLevel, expected }) => {
    const host = await setup();
    try {
      await host.harness.behavior.setSettings({ childLevel });
      const root = host.setThread({ id: "root" });
      const middle = host.setThread({ id: "middle", parentThreadId: root.id });
      const leaf = host.setThread({ id: "leaf", parentThreadId: middle.id });
      await host.setLevel(leaf.id, worker);
      await host.setLevel(middle.id, parent);
      await host.setLevel(root.id, grandparent);
      await expect(host.getLevel(middle.id)).resolves.toEqual({
        own: parent,
        ...expected.parent,
      });
      await expect(host.getLevel(leaf.id)).resolves.toEqual({
        own: worker,
        ...expected.worker,
      });
    } finally {
      await host.cleanup();
    }
  });

  it("хранит собственный уровень треда и вычисляет ограничения по текущим предкам", async () => {
    const host = await setup();
    try {
      const root = host.setThread({ id: "root" });
      const child = host.setThread({ id: "child", parentThreadId: root.id });
      const grandchild = host.setThread({
        id: "grandchild",
        parentThreadId: child.id,
      });
      const other = host.setThread({ id: "other" });

      await host.setLevel(root.id, "muted");
      expect(host.storedLevel(root.id)).toBe("muted");
      expect(host.storedLevel(child.id)).toBeNull();
      expect(host.storedLevel(grandchild.id)).toBeNull();
      expect(host.storedLevel(other.id)).toBeNull();
      await expect(host.getLevel(grandchild.id)).resolves.toEqual({
        own: "inherit",
        effective: "muted",
        source: "ancestor",
      });

      await host.setLevel(child.id, "all");
      expect(host.storedLevel(child.id)).toBe("all");
      await expect(host.getLevel(child.id)).resolves.toEqual({
        own: "all",
        effective: "muted",
        source: "parent",
      });
      await expect(host.getLevel(grandchild.id)).resolves.toEqual({
        own: "inherit",
        effective: "muted",
        source: "ancestor",
      });

      await host.setLevel(root.id, "inherit");
      expect(host.storedLevel(root.id)).toBeNull();
      await expect(host.getLevel(child.id)).resolves.toEqual({
        own: "all",
        effective: "all",
        source: "self",
      });
      await expect(host.getLevel(grandchild.id)).resolves.toEqual({
        own: "inherit",
        effective: "input-only",
        source: "child-default",
      });

      await host.setLevel(child.id, "inherit");
      expect(host.storedLevel(child.id)).toBeNull();

      await host.harness.behavior.setSettings({ defaultLevel: "muted" });
      await expect(host.getLevel(root.id)).resolves.toEqual({
        own: "inherit",
        effective: "muted",
        source: "global",
      });
      await host.harness.behavior.setSettings({ childLevel: "inherit" });
      await expect(host.getLevel(grandchild.id)).resolves.toEqual({
        own: "inherit",
        effective: "muted",
        source: "global",
      });

      await expect(host.getLevel("missing")).rejects.toThrow(
        "Thread not found",
      );
      await expect(host.setLevel("missing", "muted")).rejects.toThrow(
        "Thread not found",
      );
    } finally {
      await host.cleanup();
    }
  });

  it("учитывает перенос к другому родителю и освобождение из архивной ветки", async () => {
    const host = await setup();
    try {
      const muted = host.setThread({ id: "muted" });
      const loud = host.setThread({ id: "loud" });
      const worker = host.setThread({ id: "worker", parentThreadId: muted.id });
      const subWorker = host.setThread({
        id: "sub-worker",
        parentThreadId: worker.id,
        status: "active",
      });
      await host.setLevel(muted.id, "muted");
      await host.setLevel(loud.id, "all");
      await expect(host.getLevel(subWorker.id)).resolves.toMatchObject({
        effective: "muted",
        source: "ancestor",
      });

      host.moveThread(worker.id, loud.id);
      await expect(host.getLevel(subWorker.id)).resolves.toEqual({
        own: "inherit",
        effective: "input-only",
        source: "child-default",
      });
      const question = pendingQuestion(subWorker.id, "Ship it?");
      host.interactions.set(subWorker.id, [question]);
      await host.harness.behavior.emitThreadEvent("interaction.pending", {
        thread: host.threads.get(subWorker.id)!,
        interaction: question,
      });
      await waitForCoalesce();
      expect(host.clientSignals().map((signal) => signal.payload)).toEqual([
        expect.objectContaining({ threadId: subWorker.id, body: "Ship it?" }),
      ]);

      host.moveThread(worker.id, muted.id);
      await expect(host.getLevel(subWorker.id)).resolves.toMatchObject({
        effective: "muted",
        source: "ancestor",
      });
      host.moveThread(worker.id, null);
      await expect(host.getLevel(worker.id)).resolves.toEqual({
        own: "inherit",
        effective: "all",
        source: "global",
      });
      await expect(host.getLevel(subWorker.id)).resolves.toEqual({
        own: "inherit",
        effective: "input-only",
        source: "child-default",
      });
    } finally {
      await host.cleanup();
    }
  });

  it("обновляет поддерево при смене родителя", async () => {
    const host = await setup();
    try {
      const muted = host.setThread({ id: "muted" });
      const worker = host.setThread({ id: "worker" });
      const subWorker = host.setThread({
        id: "sub-worker",
        parentThreadId: worker.id,
      });
      host.setThread({ id: "other" });
      await host.setLevel(muted.id, "muted");

      host.moveThread(worker.id, muted.id);
      await host.harness.behavior.emitThreadEvent(
        "experimental_thread.parentChanged",
        { thread: host.threads.get(worker.id)!, previousParentThreadId: null },
      );
      const capped = {
        own: "inherit",
        ancestorCap: { level: "muted", threadId: muted.id },
      };
      await expect(host.listLevels([worker.id, subWorker.id])).resolves.toEqual(
        { threads: { [worker.id]: capped, [subWorker.id]: capped } },
      );
    } finally {
      await host.cleanup();
    }
  });

  it("обновляет доступных потомков и восстановленный из архива тред", async () => {
    const host = await setup();
    try {
      const root = host.setThread({ id: "root" });
      const archived = host.setThread({
        id: "archived",
        parentThreadId: root.id,
        archivedAt: 1,
      });
      const worker = host.setThread({
        id: "worker",
        parentThreadId: archived.id,
      });
      host.setThread({
        id: "hidden",
        parentThreadId: root.id,
        visibility: "hidden",
      });
      const capped = {
        own: "inherit",
        ancestorCap: { level: "muted", threadId: root.id },
      };

      await host.setLevel(root.id, "muted");
      await expect(host.listLevels([root.id, worker.id])).resolves.toEqual({
        threads: {
          [root.id]: { own: "muted", ancestorCap: null },
          [worker.id]: capped,
        },
      });

      const unarchived = { ...archived, archivedAt: null };
      host.threads.set(archived.id, unarchived);
      await host.harness.behavior.emitThreadEvent("thread.unarchived", {
        thread: unarchived,
      });
      await expect(host.listLevels([archived.id, worker.id])).resolves.toEqual({
        threads: { [archived.id]: capped, [worker.id]: capped },
      });
    } finally {
      await host.cleanup();
    }
  });

  it("получает уровни одним запросом и обновляет поддерево после записи", async () => {
    const host = await setup();
    try {
      const root = host.setThread({ id: "root" });
      host.setThread({ id: "child", parentThreadId: root.id });
      host.setThread({ id: "other" });

      await host.setLevel(root.id, "muted");
      const capped = {
        own: "inherit",
        ancestorCap: { level: "muted", threadId: root.id },
      };
      await expect(
        host.listLevels(["root", "child", "other"]),
      ).resolves.toEqual({
        threads: { root: { own: "muted", ancestorCap: null }, child: capped },
      });
      await host.setLevel(root.id, "inherit");
      await expect(
        host.listLevels(["root", "child", "other"]),
      ).resolves.toEqual({ threads: {} });
    } finally {
      await host.cleanup();
    }
  });

  it("возвращает записи всех запрошенных тредов, включая архивные", async () => {
    const host = await setup();
    try {
      const archived = host.setThread({ id: "archived", archivedAt: 1 });
      const plain = host.setThread({ id: "plain" });
      host.setThread({ id: "unrequested" });
      await host.setLevel(archived.id, "muted");
      await host.setLevel("unrequested", "all");
      await expect(
        host.listLevels([archived.id, plain.id, "missing"]),
      ).resolves.toEqual({
        threads: { archived: { own: "muted", ancestorCap: null } },
      });
      await expect(host.listLevels([])).rejects.toMatchObject({
        code: "invalid_input",
      });
    } finally {
      await host.cleanup();
    }
  });

  it("показывает и меняет уровни через CLI", async () => {
    const host = await setup();
    try {
      const root = host.setThread({ id: "root" });
      const child = host.setThread({ id: "child", parentThreadId: root.id });
      const grandchild = host.setThread({
        id: "grandchild",
        parentThreadId: child.id,
      });
      await expect(
        host.harness.behavior.runCli(["thread", root.id]),
      ).resolves.toMatchObject({
        exitCode: 0,
        stdout: "Notifications for root: all (default)",
      });
      await expect(
        host.harness.behavior.runCli(["thread", root.id, "--level", "muted"]),
      ).resolves.toMatchObject({
        exitCode: 0,
        stdout: "Notifications for root: muted (set on this thread)",
      });
      await expect(
        host.harness.behavior.runCli(["thread", child.id, "--level", "all"]),
      ).resolves.toMatchObject({
        exitCode: 0,
        stdout: "Notifications for child: muted (limited by parent)",
      });
      await expect(
        host.harness.behavior.runCli(["thread", grandchild.id]),
      ).resolves.toMatchObject({
        exitCode: 0,
        stdout: "Notifications for grandchild: muted (limited by an ancestor)",
      });
      const inherited = await host.harness.behavior.runCli([
        "thread",
        child.id,
        "--json",
      ]);
      expect(JSON.parse(inherited.stdout)).toEqual({
        threadId: "child",
        own: "all",
        effective: "muted",
        source: "parent",
      });
      const invalid = await host.harness.behavior.runCli([
        "thread",
        child.id,
        "--level",
        "loud",
      ]);
      expect(invalid.exitCode).toBe(1);
      expect(invalid.stderr).toContain("invalid value 'loud' for --level");
      const missing = await host.harness.behavior.runCli([
        "thread",
        "missing",
        "--json",
      ]);
      expect(missing.exitCode).toBe(1);
      expect(JSON.parse(missing.stdout)).toMatchObject({
        ok: false,
        error: { code: "thread_not_found" },
      });
    } finally {
      await host.cleanup();
    }
  });

  it("проверяет итоговый уровень при отправке", async () => {
    const host = await setup();
    try {
      const muted = host.setThread({ id: "muted", status: "active" });
      await host.setLevel(muted.id, "muted");
      const mutedQuestion = pendingQuestion(muted.id, "Continue?");
      host.interactions.set(muted.id, [mutedQuestion]);
      await host.harness.behavior.emitThreadEvent("interaction.pending", {
        thread: muted,
        interaction: mutedQuestion,
      });

      const quiet = host.setThread({ id: "quiet" });
      await host.setLevel(quiet.id, "input-only");
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread: quiet,
        lastAssistantText: "Finished quietly",
      });
      await waitForCoalesce();
      expect(host.clientSignals()).toEqual([]);

      host.threads.set(quiet.id, { ...quiet, status: "active" });
      const quietQuestion = pendingQuestion(quiet.id, "Deploy now?");
      host.interactions.set(quiet.id, [quietQuestion]);
      await host.harness.behavior.emitThreadEvent("interaction.pending", {
        thread: quiet,
        interaction: quietQuestion,
      });
      await waitForCoalesce();
      expect(host.clientSignals().map((signal) => signal.payload)).toEqual([
        expect.objectContaining({ threadId: quiet.id, body: "Deploy now?" }),
      ]);

      const failing = host.setThread({ id: "failing", status: "error" });
      await host.setLevel(failing.id, "input-only");
      await host.harness.behavior.emitThreadEvent("thread.failed", {
        thread: failing,
        error: "Provider crashed",
      });

      const inheritedQuiet = host.setThread({
        id: "inherited-quiet",
        parentThreadId: quiet.id,
        status: "active",
      });
      const inheritedQuestion = pendingQuestion(inheritedQuiet.id, "Merge?");
      host.interactions.set(inheritedQuiet.id, [inheritedQuestion]);
      await host.harness.behavior.emitThreadEvent("interaction.pending", {
        thread: inheritedQuiet,
        interaction: inheritedQuestion,
      });
      await waitForCoalesce();
      expect(host.clientSignals().map((signal) => signal.payload)).toEqual([
        expect.objectContaining({ threadId: quiet.id }),
        expect.objectContaining({
          threadId: failing.id,
          body: "Provider crashed",
        }),
        expect.objectContaining({
          threadId: inheritedQuiet.id,
          body: "Merge?",
        }),
      ]);

      await host.harness.behavior.setSettings({ defaultLevel: "input-only" });
      const plain = host.setThread({ id: "plain" });
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread: plain,
        lastAssistantText: "Done",
      });
      await waitForCoalesce();
      expect(host.clientSignals()).toHaveLength(3);
    } finally {
      await host.cleanup();
    }
  });

  it("при выключенных уведомлениях по умолчанию учитывает выбранные ветки и ограничения потомков", async () => {
    const host = await setup();
    try {
      await host.harness.behavior.setSettings({ defaultLevel: "muted" });
      const plain = host.setThread({ id: "plain" });
      const chosen = host.setThread({ id: "chosen" });
      await host.setLevel(chosen.id, "all");
      const chosenWorker = host.setThread({
        id: "chosen-worker",
        parentThreadId: chosen.id,
      });
      for (const thread of [plain, chosen, chosenWorker]) {
        await host.harness.behavior.emitThreadEvent("thread.idle", {
          thread,
          lastAssistantText: `${thread.id} done`,
        });
      }
      await waitForCoalesce();
      expect(host.clientSignals().map((signal) => signal.payload)).toEqual([
        expect.objectContaining({ threadId: chosen.id }),
      ]);

      const plainWorker = host.setThread({
        id: "plain-worker",
        parentThreadId: plain.id,
      });
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread: plainWorker,
        lastAssistantText: "Worker done",
      });
      await waitForCoalesce();
      expect(host.clientSignals()).toHaveLength(1);

      await host.harness.behavior.setSettings({ childLevel: "all" });
      await host.harness.behavior.emitThreadEvent("thread.idle", {
        thread: plainWorker,
        lastAssistantText: "Worker done again",
      });
      await waitForCoalesce();
      expect(host.clientSignals().at(-1)?.payload).toMatchObject({
        threadId: plainWorker.id,
        body: "Worker done again",
      });
    } finally {
      await host.cleanup();
    }
  });
});

function interactionFields(threadId: string) {
  return {
    id: `interaction-${threadId}`,
    threadId,
    status: "pending" as const,
    statusReason: null,
    createdAt: 1,
    expiresAt: null,
    resolvedAt: null,
    turnId: `turn-${threadId}`,
    providerId: "codex",
    providerThreadId: `provider-${threadId}`,
    providerRequestId: `request-${threadId}`,
    origin: {
      kind: "provider" as const,
      providerId: "codex",
      providerThreadId: `provider-${threadId}`,
      providerRequestId: `request-${threadId}`,
    },
    resolution: null,
  };
}

function pendingApproval(
  threadId: string,
  subject: "command" | "plan" = "command",
): PendingInteraction {
  return {
    ...interactionFields(threadId),
    id: `approval-${threadId}`,
    payload: {
      kind: "approval",
      reason: null,
      availableDecisions: ["deny", "allow_for_session", "allow_once"],
      subject:
        subject === "plan"
          ? { kind: "plan", itemId: "item-1", plan: "Ship it", planFilePath: null }
          : {
              kind: "command",
              itemId: "item-1",
              command: "pnpm test",
              cwd: null,
              actions: [],
              sessionGrant: {
                network: null,
                fileSystem: { read: [], write: ["/workspace"] },
              },
            },
    },
  };
}

function choiceQuestion(threadId: string, count = 1): PendingInteraction {
  return {
    ...interactionFields(threadId),
    payload: {
      kind: "user_question",
      questions: Array.from({ length: count }, (_, index) => ({
        id: `question-${index + 1}`,
        prompt: "Which database?",
        multiSelect: false,
        allowFreeText: true,
        required: true,
        options: [
          { value: "sqlite", label: "SQLite" },
          { value: "postgres", label: "Postgres" },
        ],
      })),
    },
  };
}

describe("Действия в уведомлениях", () => {
  async function notifyPending(
    host: Awaited<ReturnType<typeof setup>>,
    interaction: PendingInteraction,
    thread: ThreadResponse,
  ) {
    host.interactions.set(thread.id, [interaction]);
    await host.harness.behavior.emitThreadEvent("interaction.pending", {
      thread,
      interaction,
    });
    await vi.waitFor(() => expect(host.clientSignals()).toHaveLength(1));
    return host.clientSignals()[0]?.payload;
  }

  it.each([
    ["ru", "Разрешить до конца хода", "На всю сессию", "Отказать"],
    ["en", "Allow until end of turn", "Allow for entire session", "Deny"],
    [null, "Allow until end of turn", "Allow for entire session", "Deny"],
  ] as const)(
    "передаёт срок разрешения в уведомление с языком интерфейса %s",
    async (language, turn, session, deny) => {
      const host = await setup();
      try {
        host.harness.sdk.stub("system.uiPreferences.list", async () => {
          if (language === null) throw new Error("offline");
          return {
            preferences: {
              "appearance.language": { value: language, revision: 1 },
            },
          };
        });
        const thread = host.setThread();
        const interaction: PendingInteraction = {
          ...interactionFields(thread.id),
          payload: {
            kind: "approval",
            reason: null,
            availableDecisions: ["deny", "allow_for_session", "allow_once"],
            subject: {
              kind: "permission_grant",
              itemId: "grant",
              toolName: null,
              allowOnceScope: "turn",
              permissions: { network: { enabled: true }, fileSystem: null },
            },
          },
        };
        const payload = await notifyPending(host, interaction, thread);
        expect(payload).toMatchObject({
          kind: "pending-interaction",
          eventSound: "TwoNotes",
          actions: {
            buttons: [
              { label: turn, answer: { decision: "allow_once" } },
              { label: session, answer: { decision: "allow_for_session" } },
              { label: deny, answer: { decision: "deny" } },
            ],
          },
        });
        expect(host.harness.sdk.callsTo("system.uiPreferences.list")).toHaveLength(1);
      } finally {
        await host.cleanup();
      }
    },
  );

  it("добавляет решения одобрения в порядке основного действия", async () => {
    const host = await setup();
    try {
      const thread = host.setThread();
      const payload = await notifyPending(
        host,
        pendingApproval(thread.id),
        thread,
      );
      expect(payload).toMatchObject({
        actions: {
          interactionId: `approval-${thread.id}`,
          buttons: [
            { label: "Allow once", answer: { kind: "decision", decision: "allow_once" } },
            { label: "Allow for session", answer: { kind: "decision", decision: "allow_for_session" } },
            { label: "Deny", answer: { kind: "decision", decision: "deny" } },
          ],
          reply: null,
        },
      });
    } finally {
      await host.cleanup();
    }
  });

  it("сводит одобрение плана к двум кнопкам", async () => {
    const host = await setup();
    try {
      const thread = host.setThread();
      const payload = await notifyPending(
        host,
        pendingApproval(thread.id, "plan"),
        thread,
      );
      expect(payload).toMatchObject({
        actions: {
          buttons: [
            { label: "Approve plan", answer: { decision: "allow_once" } },
            { label: "Keep planning", answer: { decision: "deny" } },
          ],
        },
      });
    } finally {
      await host.cleanup();
    }
  });

  it("предлагает варианты и ответ текстом для одного вопроса", async () => {
    const host = await setup();
    try {
      const thread = host.setThread();
      const payload = await notifyPending(host, choiceQuestion(thread.id), thread);
      expect(payload).toMatchObject({
        actions: {
          buttons: [
            { label: "SQLite", answer: { kind: "option", value: "sqlite" } },
            { label: "Postgres", answer: { kind: "option", value: "postgres" } },
          ],
          reply: { placeholder: "Reply" },
        },
      });
    } finally {
      await host.cleanup();
    }
  });

  it.each([
    { name: "нескольких вопросов", count: 2, enabled: true },
    { name: "выключенной настройки", count: 1, enabled: false },
  ])("не добавляет действия для $name", async ({ count, enabled }) => {
    const host = await setup();
    try {
      await host.harness.behavior.setSettings({ notificationActions: enabled });
      const thread = host.setThread();
      const payload = await notifyPending(
        host,
        choiceQuestion(thread.id, count),
        thread,
      );
      expect(payload).toMatchObject({ actions: null });
    } finally {
      await host.cleanup();
    }
  });

  it("отвечает на одобрение через общий путь разрешения взаимодействий", async () => {
    const host = await setup();
    try {
      const thread = host.setThread();
      const approval = pendingApproval(thread.id);
      host.interactions.set(thread.id, [approval]);
      await expect(
        host.harness.behavior.callRpc("notifications.answer", {
          threadId: thread.id,
          interactionId: approval.id,
          answer: { kind: "decision", decision: "allow_for_session" },
        }),
      ).resolves.toEqual({ ok: true });
      expect(host.resolved).toEqual([
        {
          threadId: thread.id,
          interactionId: approval.id,
          resolution: {
            decision: "allow_for_session",
            grantedPermissions: {
              network: null,
              fileSystem: { read: [], write: ["/workspace"] },
            },
          },
        },
      ]);
    } finally {
      await host.cleanup();
    }
  });

  it("отвечает на вопрос вариантом и текстом", async () => {
    const host = await setup();
    try {
      const thread = host.setThread();
      const question = choiceQuestion(thread.id);
      host.interactions.set(thread.id, [question]);
      for (const answer of [
        { kind: "option", value: "postgres" },
        { kind: "reply", text: "  Use the staging copy  " },
      ]) {
        await host.harness.behavior.callRpc("notifications.answer", {
          threadId: thread.id,
          interactionId: question.id,
          answer,
        });
      }
      expect(host.resolved.map((entry) => entry.resolution)).toEqual([
        {
          kind: "user_answer",
          answers: { "question-1": { selected: ["postgres"] } },
        },
        {
          kind: "user_answer",
          answers: {
            "question-1": { selected: [], freeText: "Use the staging copy" },
          },
        },
      ]);
    } finally {
      await host.cleanup();
    }
  });

  it("отклоняет чужие решения, неизвестные варианты и уже решённые взаимодействия", async () => {
    const host = await setup();
    try {
      const thread = host.setThread();
      const approval = pendingApproval(thread.id);
      const question = choiceQuestion(thread.id);
      const done = { ...pendingApproval(thread.id), id: "done", status: "resolved" as const };
      host.interactions.set(thread.id, [approval, question, done]);
      const call = (interactionId: string, answer: unknown) =>
        host.harness.behavior.callRpc("notifications.answer", {
          threadId: thread.id,
          interactionId,
          answer,
        });
      await expect(call(approval.id, { kind: "option", value: "sqlite" })).rejects.toThrow(
        "Use one of",
      );
      await expect(call(question.id, { kind: "option", value: "mysql" })).rejects.toThrow(
        "Pick one of",
      );
      await expect(call(question.id, { kind: "decision", decision: "deny" })).rejects.toThrow();
      await expect(call("done", { kind: "decision", decision: "deny" })).rejects.toThrow(
        "already resolved",
      );
      await expect(call(question.id, { kind: "reply", text: "   " })).rejects.toThrow();
      expect(host.resolved).toEqual([]);
    } finally {
      await host.cleanup();
    }
  });

  it("отвечает из CLI и требует ровно один вариант ответа", async () => {
    const host = await setup();
    try {
      const thread = host.setThread();
      const approval = pendingApproval(thread.id);
      host.interactions.set(thread.id, [approval]);
      const missing = await host.harness.behavior.runCli([
        "answer",
        thread.id,
        approval.id,
        "--json",
      ]);
      expect(missing.exitCode).not.toBe(0);
      const both = await host.harness.behavior.runCli([
        "answer",
        thread.id,
        approval.id,
        "--decision",
        "deny",
        "--reply",
        "no",
      ]);
      expect(both.exitCode).not.toBe(0);
      const ok = await host.harness.behavior.runCli([
        "answer",
        thread.id,
        approval.id,
        "--decision",
        "deny",
      ]);
      expect(ok).toMatchObject({ exitCode: 0, stdout: `Answered ${approval.id}` });
      expect(host.resolved.map((entry) => entry.resolution)).toEqual([
        { decision: "deny" },
      ]);
    } finally {
      await host.cleanup();
    }
  });
});

describe("Присутствие за компьютером", () => {
  async function finishTurn(host: Awaited<ReturnType<typeof setup>>) {
    const thread = host.setThread();
    await host.harness.behavior.emitThreadEvent("thread.idle", {
      thread,
      lastAssistantText: "Done",
    });
    await waitForCoalesce();
    return thread;
  }

  function report(
    host: Awaited<ReturnType<typeof setup>>,
    channel: "web" | "desktop",
    focused: boolean,
  ) {
    return host.harness.behavior.callRpc("presence.report", {
      clientId: `${channel}-client`,
      channel,
      focused,
    });
  }

  it("в режиме Off ничего не отправляет, пока Pult в фокусе, а явную отправку пропускает", async () => {
    let now = 1_000;
    const host = await setup({ now: () => now });
    try {
      await host.addSubscription();
      await host.harness.behavior.setSettings({ foregroundMode: "off" });
      await report(host, "web", true);
      await finishTurn(host);
      expect(host.clientSignals()).toHaveLength(0);
      expect(host.expo.requests).toHaveLength(0);
      await expect(
        host.harness.behavior.callRpc("notifications.send", { title: "Manual" }),
      ).resolves.toMatchObject({ channels: ["web", "desktop", "mobile"] });

      now += 2 * 60 * 1_000;
      await finishTurn(host);
      expect(host.clientSignals()).toHaveLength(2);
      expect(host.expo.requests).toHaveLength(2);
    } finally {
      await host.cleanup();
    }
  });

  it.each(["full", "quiet"])(
    "в режиме %s не придерживает доставку на сервере",
    async (foregroundMode) => {
      const host = await setup();
      try {
        await host.harness.behavior.setSettings({ foregroundMode });
        await report(host, "desktop", true);
        await finishTurn(host);
        expect(host.clientSignals()).toHaveLength(1);
      } finally {
        await host.cleanup();
      }
    },
  );

  it("не шлёт на телефон и в браузер две минуты после активности в приложении", async () => {
    let now = 1_000;
    const host = await setup({ now: () => now });
    try {
      await host.addSubscription();
      await host.harness.behavior.setSettings({ skipMobileAtComputer: true });
      await report(host, "desktop", true);
      now += 30_000;
      await report(host, "desktop", false);
      now += 60_000;
      await finishTurn(host);
      expect(host.clientSignals().at(-1)?.payload).toMatchObject({
        channels: ["desktop"],
      });
      expect(host.expo.requests).toHaveLength(0);
      const status = await host.harness.behavior.runCli(["status", "--json"]);
      expect(JSON.parse(status.stdout)).toMatchObject({
        atComputer: true,
        focusedNow: false,
        lastDesktopActiveAt: 31_000,
      });

      now += 60_000;
      await finishTurn(host);
      expect(host.clientSignals().at(-1)?.payload).toMatchObject({
        channels: ["web", "desktop"],
      });
      expect(host.expo.requests).toHaveLength(1);
    } finally {
      await host.cleanup();
    }
  });

  it("не считает активность браузера присутствием за компьютером и не действует без настройки", async () => {
    const host = await setup();
    try {
      await host.addSubscription();
      await report(host, "desktop", true);
      await finishTurn(host);
      expect(host.expo.requests).toHaveLength(1);
      await host.harness.behavior.setSettings({ skipMobileAtComputer: true });
      await host.harness.behavior.callRpc("presence.report", {
        clientId: "desktop-client",
        channel: "web",
        focused: true,
      });
      await finishTurn(host);
      expect(host.expo.requests).toHaveLength(2);
    } finally {
      await host.cleanup();
    }
  });
});
