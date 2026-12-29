import { z } from "zod";
import { completedTurnDisplaySchema } from "./completed-turn-display.js";
import { isValidGitBranchName } from "./git-checkout.js";
import {
  defaultToolTimelineDetail,
  toolTimelineDetailSchema,
} from "./tool-timeline-detail.js";

export const MANAGED_BRANCH_PREFIX_MAX_LENGTH = 64;

export const DEFAULT_MANAGED_BRANCH_PREFIX = "pult/";

export const THREAD_TITLE_INSTRUCTIONS_MAX_LENGTH = 2000;

export const threadTitleInstructionsSchema = z
  .string()
  .max(THREAD_TITLE_INSTRUCTIONS_MAX_LENGTH);

export const terminalRendererSchema = z.enum(["xterm", "ghostty"]);
export type TerminalRenderer = z.infer<typeof terminalRendererSchema>;

export const IDLE_PROVIDER_SESSION_TIMEOUT_MINUTES = [
  0, 5, 10, 30, 60,
] as const;

export const idleProviderSessionTimeoutMinutesSchema = z.literal(
  IDLE_PROVIDER_SESSION_TIMEOUT_MINUTES,
);

export const managedBranchPrefixSchema = z
  .string()
  .max(MANAGED_BRANCH_PREFIX_MAX_LENGTH)
  .refine((prefix) => isValidGitBranchName(`${prefix}slug-thr_id`), {
    message: "Prefix must start a valid git branch name",
  });

export const followUpBehaviorValues = ["queue", "steer", "interrupt"] as const;
export const followUpBehaviorSchema = z.enum(followUpBehaviorValues);
export type FollowUpBehavior = z.infer<typeof followUpBehaviorSchema>;

export const appSettingsSchema = z
  .object({
    showKeyboardHints: z.boolean(),
    followUpBehavior: followUpBehaviorSchema,
    terminalCopyOnSelect: z.boolean(),
    terminalRenderer: terminalRendererSchema,
    confirmThreadArchive: z.boolean(),
    showDiagnosticEvents: z.boolean(),
    keepHistoryAfterContextClear: z.boolean(),
    toolTimelineDetail: toolTimelineDetailSchema,
    resumeThreadsAfterRestart: z.boolean(),
    providerOrder: z.array(z.string().min(1)),
    defaultProviderId: z.string().min(1).nullable(),
    providerCompletedTurnDisplay: z.record(
      z.string().min(1),
      completedTurnDisplaySchema,
    ),
    streamerMode: z.boolean(),
    allowFastServiceTier: z.boolean(),
    telemetryEnabled: z.boolean(),
    managedBranchPrefix: managedBranchPrefixSchema,
    threadTitleInstructions: threadTitleInstructionsSchema,
    idleProviderSessionTimeoutMinutes: idleProviderSessionTimeoutMinutesSchema,
    machineServerUrl: z
      .string()
      .url()
      .refine((value) => {
        const url = new URL(value);
        return (
          ["http:", "https:"].includes(url.protocol) &&
          !url.username &&
          !url.password
        );
      })
      .nullable(),
    machineGitCredentialsEnabled: z.boolean(),
    defaultMachineAccess: z.string().min(1).nullable(),
    onboardingCompletedAt: z.string().min(1).nullable(),
    earlyAdopter: z.boolean(),
    releaseCandidates: z.boolean(),
  })
  .strict();
export type AppSettings = z.infer<typeof appSettingsSchema>;

export const defaultAppSettings: AppSettings = {
  showKeyboardHints: true,
  followUpBehavior: "steer",
  terminalCopyOnSelect: true,
  terminalRenderer: "xterm",
  confirmThreadArchive: true,
  showDiagnosticEvents: false,
  keepHistoryAfterContextClear: false,
  toolTimelineDetail: defaultToolTimelineDetail,
  resumeThreadsAfterRestart: false,
  providerOrder: [],
  defaultProviderId: null,
  providerCompletedTurnDisplay: {},
  streamerMode: false,
  allowFastServiceTier: true,
  telemetryEnabled: true,
  managedBranchPrefix: DEFAULT_MANAGED_BRANCH_PREFIX,
  threadTitleInstructions: "",
  idleProviderSessionTimeoutMinutes: 30,
  machineServerUrl: null,
  defaultMachineAccess: null,
  machineGitCredentialsEnabled: true,
  onboardingCompletedAt: null,
  earlyAdopter: false,
  releaseCandidates: false,
};

export const disabledProviderIdsSchema = z.array(z.string().min(1));

export const serverAccessOriginsSchema = z.array(
  z
    .object({
      providerId: z.string().min(1),
      pluginId: z.string().min(1),
      origin: z.string().min(1),
    })
    .strict(),
);

export type ServerAccessOrigin = z.infer<
  typeof serverAccessOriginsSchema
>[number];

export const appSettingsUpdateSchema = z.union([
  appSettingsSchema.extend({
    idleProviderSessionTimeoutMinutes:
      idleProviderSessionTimeoutMinutesSchema.optional(),
    terminalCopyOnSelect: z.boolean().optional(),
    terminalRenderer: terminalRendererSchema.optional(),
    allowFastServiceTier: z.boolean().optional(),
    telemetryEnabled: z.boolean().optional(),
    confirmThreadArchive: z.boolean().optional(),
    keepHistoryAfterContextClear: z.boolean().optional(),
    toolTimelineDetail: toolTimelineDetailSchema.optional(),
    summarizeShellCommands: z.boolean().optional(),
    threadTitleInstructions: threadTitleInstructionsSchema.optional(),
    resumeThreadsAfterRestart: z.boolean().optional(),
    showUnhandledProviderEvents: z.boolean().optional(),
    onboardingCompletedAt: z.string().min(1).nullable().optional(),
    earlyAdopter: z.boolean().optional(),
    releaseCandidates: z.boolean().optional(),
  }),
  appSettingsSchema.omit({ showDiagnosticEvents: true }).extend({
    idleProviderSessionTimeoutMinutes:
      idleProviderSessionTimeoutMinutesSchema.optional(),
    terminalCopyOnSelect: z.boolean().optional(),
    terminalRenderer: terminalRendererSchema.optional(),
    allowFastServiceTier: z.boolean().optional(),
    telemetryEnabled: z.boolean().optional(),
    confirmThreadArchive: z.boolean().optional(),
    keepHistoryAfterContextClear: z.boolean().optional(),
    toolTimelineDetail: toolTimelineDetailSchema.optional(),
    summarizeShellCommands: z.boolean().optional(),
    threadTitleInstructions: threadTitleInstructionsSchema.optional(),
    resumeThreadsAfterRestart: z.boolean().optional(),
    showUnhandledProviderEvents: z.boolean(),
    onboardingCompletedAt: z.string().min(1).nullable().optional(),
    earlyAdopter: z.boolean().optional(),
    releaseCandidates: z.boolean().optional(),
  }),
]);
export type AppSettingsUpdate = z.infer<typeof appSettingsUpdateSchema>;
