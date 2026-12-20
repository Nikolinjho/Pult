import { macEventSoundSchema } from "@pult/desktop-contract";
import { randomUUID } from "node:crypto";
import {
  PluginCliError,
  cliCommand,
  defineCli,
  type PultPluginApi,
} from "@pult/plugin-sdk";
import { z } from "zod";
import {
  ACTIVE_WINDOW_MS,
  addPushSubscriptionInputSchema,
  answerNotificationInputSchema,
  approvalDecisionSchema,
  CLIENT_NOTIFICATION_CHANNEL,
  clientChannelSchema,
  DEFAULT_EVENT_SOUNDS,
  DEFAULT_EXPO_PUSH_URL,
  DEFAULT_FOREGROUND_MODE,
  DEVICE_LABEL_MAX_LENGTH,
  EVENT_SOUNDS_TAG,
  EXPO_PUSH_TOKEN_MAX_LENGTH,
  FOREGROUND_MODE_LABELS,
  foregroundModeSchema,
  macSoundSettingSchema,
  NOTIFICATION_BODY_MAX_LENGTH,
  NOTIFICATION_TITLE_MAX_LENGTH,
  pushNotificationsRpcContract,
  sendNotificationInputSchema,
  sendNotificationRpcContract,
  type AnswerNotificationInput,
  type ClientNotification,
  type DeliveryChannel,
  type PushSubscriptionSummary,
} from "./contract.js";
import {
  createNotificationPreferences,
  describeNotificationSource,
  NOTIFICATION_LEVEL_LABELS,
  notificationLevelSchema,
  ownNotificationLevelSchema,
  type PushNotificationKind,
  type ThreadNotifications,
} from "./preferences.js";
import {
  NotificationAnswerError,
  resolutionForAnswer,
} from "./notification-actions.js";
import { createPresence } from "./presence.js";
import {
  createPushSender,
  SendNotificationError,
  type CreatePushSenderArgs,
  type LastSendOutcome,
} from "./sender.js";
import { createPushSubscriptionStore } from "./subscriptions.js";

interface PushNotificationsPluginOptions {
  coalesceMs?: number;
  createId?: () => string;
  fetch?: CreatePushSenderArgs["fetch"];
  now?: () => number;
}

interface StatusView {
  enabled: true;
  subscriptionCount: number;
  mobileEnabled: boolean;
  webEnabled: boolean;
  desktopEnabled: boolean;
  defaultLevel: string;
  childLevel: string;
  foregroundMode: string;
  skipMobileAtComputer: boolean;
  notificationActions: boolean;
  focusedNow: boolean;
  atComputer: boolean;
  lastDesktopActiveAt: number | null;
  relayUrl: string;
  lastSendOutcome: LastSendOutcome;
}

const JSON_OPTION = {
  type: "boolean",
  description: "Emit machine-readable JSON",
} as const;

function formatSubscriptions(
  subscriptions: readonly PushSubscriptionSummary[],
): string {
  if (subscriptions.length === 0) return "No push devices registered";
  return [
    "ID\tDevice\tPlatform\tLast seen\tToken suffix",
    ...subscriptions.map((subscription) =>
      [
        subscription.id,
        subscription.deviceLabel,
        subscription.platform,
        new Date(subscription.lastSeenAt).toISOString(),
        subscription.tokenSuffix,
      ].join("\t"),
    ),
  ].join("\n");
}

function formatLastOutcome(outcome: LastSendOutcome): string {
  if (outcome.status === "never") return "Never";
  if (outcome.status === "sent") {
    return `Sent ${outcome.sentCount} at ${new Date(outcome.at).toISOString()}`;
  }
  return `Failed at ${new Date(outcome.at).toISOString()}: ${outcome.reason}`;
}

function formatStatus(status: StatusView): string {
  return [
    `Enabled: ${status.enabled}`,
    `Mobile: ${status.mobileEnabled}`,
    `Web: ${status.webEnabled}`,
    `Desktop: ${status.desktopEnabled}`,
    `Default level: ${status.defaultLevel}`,
    `Child thread level: ${status.childLevel}`,
    `When Pult is focused: ${status.foregroundMode}`,
    `Skip phone at the computer: ${status.skipMobileAtComputer}`,
    `Notification actions: ${status.notificationActions}`,
    `Pult focused now: ${status.focusedNow}`,
    `At the computer: ${status.atComputer}${status.lastDesktopActiveAt === null ? "" : ` (desktop active ${new Date(status.lastDesktopActiveAt).toISOString()})`}`,
    `Subscriptions: ${status.subscriptionCount}`,
    `Relay URL: ${status.relayUrl}`,
    `Last send: ${formatLastOutcome(status.lastSendOutcome)}`,
  ].join("\n");
}

function formatThreadNotifications(
  threadId: string,
  row: ThreadNotifications,
): string {
  return `Notifications for ${threadId}: ${row.effective} (${describeNotificationSource(row)})`;
}

function formatSent(channels: readonly DeliveryChannel[]): string {
  return `Sent to ${channels.join(", ")}`;
}

function waitForAbort(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    signal.addEventListener("abort", () => resolve(), { once: true });
  });
}

export function createPushNotificationsPlugin(
  options: PushNotificationsPluginOptions = {},
) {
  return async function pushNotificationsPlugin(
    pult: PultPluginApi,
  ): Promise<void> {
    const settings = pult.settings.define({
      mobileEnabled: {
        type: "boolean",
        label: "Mobile notifications",
        description:
          "Send push messages to your registered phones and tablets.",
        default: true,
      },
      webEnabled: {
        type: "boolean",
        label: "Web notifications",
        description:
          "Show system notifications while pult is open in a browser. Each browser needs notification permission.",
        default: true,
      },
      desktopEnabled: {
        type: "boolean",
        label: "Desktop notifications",
        description:
          "Show system notifications while the Pult desktop app is running.",
        default: true,
      },
      foregroundMode: {
        type: "select",
        label: "When Pult is focused",
        description:
          "Banner and sound skips only the thread you're viewing. Badge and dot only shows no banner. Off also holds web, desktop, and mobile notifications while you're active in Pult.",
        options: [...foregroundModeSchema.options],
        experimental_optionLabels: FOREGROUND_MODE_LABELS,
        default: DEFAULT_FOREGROUND_MODE,
        experimental_schema: foregroundModeSchema,
      },
      skipMobileAtComputer: {
        type: "boolean",
        label: "Don't send to my phone while I'm at the computer",
        description: `Skip mobile and web notifications while a Pult desktop window has been in use within the last ${ACTIVE_WINDOW_MS / 60_000} minutes.`,
        default: false,
      },
      notificationActions: {
        type: "boolean",
        label: "Answer from notifications",
        description:
          "Add Approve, Deny, answer buttons, and Reply to Mac desktop notifications for approvals and single questions.",
        default: true,
      },
      macSound: {
        type: "select",
        label: "Mac notification sound",
        description:
          "Auto uses the background event sounds below. Other choices apply to all notifications.",
        options: [...macSoundSettingSchema.options],
        default: "Auto",
        experimental_schema: macSoundSettingSchema,
      },
      defaultLevel: {
        type: "select",
        label: "Default notifications",
        description:
          "For threads you haven't set. Needs input only skips finished turns.",
        options: [...notificationLevelSchema.options],
        experimental_optionLabels: {
          all: NOTIFICATION_LEVEL_LABELS.all,
          "input-only": NOTIFICATION_LEVEL_LABELS["input-only"],
          muted: NOTIFICATION_LEVEL_LABELS.muted,
        },
        default: "all",
        experimental_schema: notificationLevelSchema,
      },
      childLevel: {
        type: "select",
        label: "Child thread notifications",
        description:
          "For child threads you haven't set. A thread's level also limits its child threads.",
        options: [...ownNotificationLevelSchema.options],
        experimental_optionLabels: {
          inherit: NOTIFICATION_LEVEL_LABELS.inherit,
          all: NOTIFICATION_LEVEL_LABELS.all,
          "input-only": NOTIFICATION_LEVEL_LABELS["input-only"],
          muted: NOTIFICATION_LEVEL_LABELS.muted,
        },
        default: "input-only",
        experimental_schema: ownNotificationLevelSchema,
      },
      expoPushUrl: {
        type: "string",
        label: "Expo push relay URL",
        description: "The Expo push relay endpoint used for mobile delivery.",
        default: DEFAULT_EXPO_PUSH_URL,
        experimental_schema: z.string().url(),
      },
    });
    const preferences = createNotificationPreferences({
      pult,
      getDefaults: async () => {
        const { defaultLevel, childLevel } = await settings.get();
        return {
          defaultLevel: notificationLevelSchema.parse(defaultLevel),
          childLevel: ownNotificationLevelSchema.parse(childLevel),
        };
      },
      publish: (threadIds) =>
        pult.rpc.experimental_invalidate(threadIds.map((id) => `thread:${id}`)),
    });
    const subscriptions = createPushSubscriptionStore(pult, {
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.createId === undefined ? {} : { createId: options.createId }),
    });
    const presence = createPresence(options.now);

    async function getEventSound(kind: PushNotificationKind) {
      const stored = await pult.storage.kv.get<unknown>(`event-sound:${kind}`);
      return (
        macEventSoundSchema.safeParse(stored).data ?? DEFAULT_EVENT_SOUNDS[kind]
      );
    }

    const sender = createPushSender({
      getEventSound,
      pult,
      subscriptions,
      getDeliverySettings: async () => {
        const config = await settings.get();
        return {
          ...config,
          foregroundMode: foregroundModeSchema.parse(config.foregroundMode),
        };
      },
      getPresence: () => presence.snapshot(),
      getExpoPushUrl: async () => (await settings.get()).expoPushUrl,
      getNotificationLevel: (thread) => preferences.effectiveLevel(thread),
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      ...(options.coalesceMs === undefined
        ? {}
        : { coalesceMs: options.coalesceMs }),
      ...(options.now === undefined ? {} : { now: options.now }),
    });

    async function status(): Promise<StatusView> {
      const [
        {
          expoPushUrl,
          mobileEnabled,
          webEnabled,
          desktopEnabled,
          defaultLevel,
          childLevel,
          foregroundMode,
          skipMobileAtComputer,
          notificationActions,
        },
        rows,
      ] = await Promise.all([settings.get(), subscriptions.list()]);
      const { focusedNow, atComputer, lastDesktopActiveAt } =
        presence.snapshot();
      return {
        enabled: true,
        subscriptionCount: rows.length,
        mobileEnabled,
        webEnabled,
        desktopEnabled,
        defaultLevel,
        childLevel,
        foregroundMode,
        skipMobileAtComputer,
        notificationActions,
        focusedNow,
        atComputer,
        lastDesktopActiveAt,
        relayUrl: expoPushUrl,
        lastSendOutcome: sender.getLastOutcome(),
      };
    }

    async function sendTest(channel: "web" | "desktop") {
      const config = await settings.get();
      if (!(channel === "web" ? config.webEnabled : config.desktopEnabled)) {
        throw new Error(`${channel} notifications are disabled`);
      }
      pult.realtime.publish(CLIENT_NOTIFICATION_CHANNEL, {
        id: randomUUID(),
        title: "pult notifications are working",
        body: "You’ll be notified when a thread needs your attention.",
        threadId: null,
        channels: [channel],
        kind: "message",
        eventSound: null,
        actions: null,
      } satisfies ClientNotification);
      return { ok: true as const };
    }

    async function answer({
      threadId,
      interactionId,
      answer: given,
    }: AnswerNotificationInput) {
      const interaction = await pult.sdk.threads.interactions.get({
        threadId,
        interactionId,
      });
      await pult.sdk.threads.interactions.resolve({
        threadId,
        interactionId,
        resolution: resolutionForAnswer(interaction, given),
      });
      return { ok: true as const };
    }

    pult.rpc.register(
      sendNotificationRpcContract,
      {
        "notifications.send": async (input, context) => ({
          ok: true as const,
          channels: await sender.send(input, context.experimental_caller),
        }),
      },
      {
        experimental_discoverable: true,
        experimental_description:
          "Notifications on pult's mobile, web and desktop channels.",
      },
    );

    pult.rpc.register(pushNotificationsRpcContract, {
      "notifications.answer": (input) => answer(input),
      "presence.report": (input) => {
        presence.report(input);
        return { ok: true as const };
      },
      "notifications.test": ({ channel }) => sendTest(channel),
      "notificationSounds.get": async () => ({
        "pending-interaction": await getEventSound("pending-interaction"),
        "turn-finished": await getEventSound("turn-finished"),
        "thread-error": await getEventSound("thread-error"),
      }),
      "notificationSounds.set": async ({ kind, sound }) => {
        await pult.storage.kv.set(`event-sound:${kind}`, sound);
        pult.rpc.experimental_invalidate([EVENT_SOUNDS_TAG]);
        return { ok: true as const };
      },
      "pushSubscriptions.list": async () => ({
        subscriptions: await subscriptions.listSummaries(),
      }),
      "pushSubscriptions.add": (input) => subscriptions.add(input),
      "pushSubscriptions.remove": async ({ id }) => {
        if (!(await subscriptions.remove(id))) {
          throw new Error(`Push subscription not found: ${id}`);
        }
        return { ok: true as const };
      },
      "threadNotifications.keyed": async ({ keys }) => {
        const rows = await preferences.list(keys);
        return Object.fromEntries(
          keys.map((key) => [
            key,
            rows[key] ?? { own: "inherit" as const, ancestorCap: null },
          ]),
        );
      },
      "threadNotifications.list": async ({ threadIds }) => ({
        threads: await preferences.list(threadIds),
      }),
      "threadNotifications.set": ({ threadId, level }) =>
        preferences.set(threadId, level),
    });

    pult.cli.register(
      defineCli({
        name: "push-notifications",
        summary: "Manage mobile, web, and desktop notifications",
        description:
          "Mobile devices receive Expo push messages; web and desktop clients receive system notifications while they are open.",
        commands: {
          test: cliCommand({
            summary:
              "Send a test to connected web or desktop clients with permission",
            positionals: [
              {
                name: "channel",
                description: "Client type to notify: web or desktop",
                required: true,
              },
            ],
            options: { json: JSON_OPTION },
            async run(input) {
              const channel = clientChannelSchema.safeParse(
                input.positionals.channel,
              );
              if (!channel.success) {
                throw new PluginCliError("Use web or desktop", {
                  code: "invalid_channel",
                  hint: "Mobile devices are tested from the phone itself; this command only reaches web and desktop clients.",
                });
              }
              try {
                await sendTest(channel.data);
              } catch (error) {
                throw new PluginCliError(
                  error instanceof Error ? error.message : String(error),
                  {
                    code: "channel_disabled",
                    hint: `Turn it on with \`pult plugin config push-notifications set ${channel.data}Enabled true\`.`,
                  },
                );
              }
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? JSON.stringify({ ok: true, channel: channel.data })
                  : `Test sent to connected ${channel.data} clients with notification permission`,
              };
            },
          }),
          send: cliCommand({
            summary: "Send a notification to every enabled channel",
            description: `Uses the same delivery as thread notifications: connected web and desktop clients with permission, and every registered mobile device. The title is cut to ${NOTIFICATION_TITLE_MAX_LENGTH} characters and the body to ${NOTIFICATION_BODY_MAX_LENGTH}. With --thread, a click opens that thread; otherwise it opens pult.`,
            options: {
              title: {
                type: "string",
                required: true,
                placeholder: "text",
                description: "Notification title",
              },
              body: {
                type: "string",
                placeholder: "text",
                description: "Notification text under the title",
              },
              thread: {
                type: "string",
                placeholder: "thread-id",
                description: "Thread to open when the notification is clicked",
              },
              json: JSON_OPTION,
            },
            async run(input) {
              const parsed = sendNotificationInputSchema.safeParse({
                title: input.options.title,
                ...(input.options.body === undefined
                  ? {}
                  : { body: input.options.body }),
                ...(input.options.thread === undefined
                  ? {}
                  : { threadId: input.options.thread }),
              });
              if (!parsed.success) {
                throw new PluginCliError(
                  parsed.error.issues
                    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
                    .join("; "),
                  { code: "invalid_notification" },
                );
              }
              let channels: DeliveryChannel[];
              try {
                channels = await sender.send(parsed.data, { kind: "client" });
              } catch (error) {
                if (!(error instanceof SendNotificationError)) throw error;
                throw new PluginCliError(
                  error.message,
                  error.code === "thread_not_found"
                    ? { code: error.code }
                    : {
                        code: error.code,
                        hint: "Check the push-sender service in `pult plugin list`.",
                      },
                );
              }
              if (channels.length === 0) {
                throw new PluginCliError(
                  "No channel received the notification",
                  {
                    code: "not_delivered",
                    hint: "Run `pult push-notifications status` to see which channels are on, how many devices are registered, and the last mobile send.",
                  },
                );
              }
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? JSON.stringify({ ok: true, channels })
                  : formatSent(channels),
              };
            },
          }),
          list: cliCommand({
            summary: "List registered push devices",
            options: { json: JSON_OPTION },
            async run(input) {
              const rows = await subscriptions.listSummaries();
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? JSON.stringify({ subscriptions: rows })
                  : formatSubscriptions(rows),
              };
            },
          }),
          add: cliCommand({
            summary: "Register or refresh an Expo push device",
            options: {
              token: {
                type: "string",
                required: true,
                placeholder: "expo-push-token",
                aliases: ["expo-token", "push-token", "expo-push-token"],
                description: `Expo push token the device reported, at most ${EXPO_PUSH_TOKEN_MAX_LENGTH} characters`,
              },
              platform: {
                type: "enum",
                required: true,
                values: ["ios", "android"],
                aliases: ["os"],
                description: "Device operating system",
              },
              label: {
                type: "string",
                required: true,
                placeholder: "device-label",
                aliases: ["device-label", "device", "name"],
                description: `Name shown for the device, at most ${DEVICE_LABEL_MAX_LENGTH} characters`,
              },
              json: JSON_OPTION,
            },
            async run(input) {
              const parsed = addPushSubscriptionInputSchema.safeParse({
                expoPushToken: input.options.token,
                platform: input.options.platform,
                deviceLabel: input.options.label,
              });
              if (!parsed.success) {
                throw new PluginCliError(
                  parsed.error.issues.map((issue) => issue.message).join("; "),
                  { code: "invalid_device" },
                );
              }
              const result = await subscriptions.add(parsed.data);
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? JSON.stringify(result)
                  : `${result.created ? "Registered" : "Refreshed"} push device ${result.id}`,
              };
            },
          }),
          remove: cliCommand({
            summary: "Remove a registered push device",
            positionals: [
              {
                name: "id",
                description:
                  "Subscription id, as `pult push-notifications list` prints it",
                required: true,
              },
            ],
            options: { json: JSON_OPTION },
            async run(input) {
              const id = input.positionals.id;
              if (!(await subscriptions.remove(id))) {
                throw new PluginCliError(`Push subscription not found: ${id}`, {
                  code: "subscription_not_found",
                  hint: "Run `pult push-notifications list` for the registered ids.",
                });
              }
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? JSON.stringify({ id, removed: true })
                  : `Removed push device ${id}`,
              };
            },
          }),
          thread: cliCommand({
            summary: "Show or set a thread's notification level",
            description:
              "Without --level, prints the resolved level and where it comes from. A thread uses its own level, else childLevel if it has a parent, else defaultLevel; every ancestor's own level caps it.",
            positionals: [
              {
                name: "thread",
                description: "Thread id",
                required: true,
              },
            ],
            options: {
              level: {
                type: "enum",
                values: ownNotificationLevelSchema.options,
                description:
                  "Set the thread's own level; inherit clears it so the parent or default applies",
              },
              json: JSON_OPTION,
            },
            async run(input) {
              const threadId = input.positionals.thread;
              let row: ThreadNotifications;
              try {
                if (input.options.level !== undefined) {
                  await preferences.set(threadId, input.options.level);
                }
                row = await preferences.get(threadId);
              } catch (error) {
                throw new PluginCliError(
                  error instanceof Error ? error.message : String(error),
                  { code: "thread_not_found" },
                );
              }
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? JSON.stringify({ threadId, ...row })
                  : formatThreadNotifications(threadId, row),
              };
            },
          }),
          answer: cliCommand({
            summary: "Answer a pending interaction the way a notification button does",
            description:
              "Uses the same path as the Approve, Deny, option, and Reply buttons on desktop notifications. Pass exactly one of --decision, --option, or --reply. Approvals take a decision; a thread's single question takes an option value or a written reply.",
            positionals: [
              { name: "thread", description: "Thread id", required: true },
              {
                name: "interaction",
                description:
                  "Interaction id, as `pult thread interactions list` prints it",
                required: true,
              },
            ],
            options: {
              decision: {
                type: "enum",
                values: approvalDecisionSchema.options,
                description: "Approval decision",
              },
              option: {
                type: "string",
                placeholder: "value",
                description: "Value of the question option to pick",
              },
              reply: {
                type: "string",
                placeholder: "text",
                description: "Written answer to the question",
              },
              json: JSON_OPTION,
            },
            async run(input) {
              const given = [
                input.options.decision === undefined
                  ? null
                  : { kind: "decision", decision: input.options.decision },
                input.options.option === undefined
                  ? null
                  : { kind: "option", value: input.options.option },
                input.options.reply === undefined
                  ? null
                  : { kind: "reply", text: input.options.reply },
              ].filter((entry) => entry !== null);
              const parsed = answerNotificationInputSchema.safeParse({
                threadId: input.positionals.thread,
                interactionId: input.positionals.interaction,
                answer: given[0],
              });
              if (given.length !== 1 || !parsed.success) {
                throw new PluginCliError(
                  "Pass exactly one of --decision, --option, or --reply",
                  { code: "invalid_answer" },
                );
              }
              try {
                await answer(parsed.data);
              } catch (error) {
                throw new PluginCliError(
                  error instanceof Error ? error.message : String(error),
                  {
                    code:
                      error instanceof NotificationAnswerError
                        ? error.code
                        : "answer_failed",
                  },
                );
              }
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? JSON.stringify({ ok: true, ...parsed.data })
                  : `Answered ${parsed.data.interactionId}`,
              };
            },
          }),
          status: cliCommand({
            summary: "Show push delivery status",
            options: { json: JSON_OPTION },
            async run(input) {
              const view = await status();
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? JSON.stringify(view)
                  : formatStatus(view),
              };
            },
          }),
        },
      }),
    );

    pult.events.on("interaction.pending", (payload) => {
      sender.onInteractionPending(payload);
    });
    pult.events.on("thread.idle", (payload) => {
      sender.onThreadIdle(payload);
    });
    pult.events.on("thread.failed", (payload) => {
      sender.onThreadFailed(payload);
    });
    pult.events.on("experimental_thread.read", (payload) => {
      sender.onThreadRead(payload);
    });
    pult.events.on("experimental_thread.parentChanged", ({ thread }) =>
      preferences.publishSubtree(thread.id),
    );
    pult.events.on("thread.unarchived", ({ thread }) =>
      preferences.publishSubtree(thread.id),
    );
    pult.background.service("push-sender", {
      async start(signal) {
        await sender.start();
        try {
          await waitForAbort(signal);
        } finally {
          await sender.stop();
        }
      },
    });
  };
}

export default createPushNotificationsPlugin();
