import {
  PultHttpError,
  PultRequestTimeoutError,
  ThreadWaitTimeoutError,
  ThreadWaitUnreachableError,
  createNodePultSdk,
  type PultSdk,
  type CreateNodePultSdkArgs,
} from "@pult/sdk/node";
import type {
  PultRealtimeSubscribeArgs,
  PultRealtimeSocket,
  PultRealtimeSocketFactory,
  PultRealtimeSocketMessageEvent,
  ThreadGetResult,
  ThreadStatusArgs,
} from "@pult/sdk/node";

export {
  PultHttpError,
  PultRequestTimeoutError,
  ThreadWaitTimeoutError,
  ThreadWaitUnreachableError,
};
export type * from "@pult/sdk/node";
export type {
  GitBranchSelection,
  JsonValue,
  PermissionMode,
  PromptInput,
  PromptTextMention,
  ReasoningLevel,
  ServiceTier,
  ThreadStatus,
} from "@pult/sdk/node";
export type {
  CreateExecutionInputSources,
  EnvironmentArgs,
  ExistingThreadExecutionInputSources,
  UnmanagedBranchSpec,
  WorkspaceArgs,
} from "@pult/sdk/node";
export type { CallerExecutionInputSource as ExecutionInputSource } from "@pult/sdk/node";

export type PULTSdkOptions = CreateNodePultSdkArgs;
export type PULTSdkRealtimeSubscribeArgs = PultRealtimeSubscribeArgs;
export type PULTSdkRealtimeSocket = PultRealtimeSocket;
export type PULTSdkRealtimeSocketFactory = PultRealtimeSocketFactory;
export type PULTSdkRealtimeSocketMessageEvent = PultRealtimeSocketMessageEvent;
export type PULTSdkStatusArea = PultSdk["status"];
export type PULTSdkSkillsArea = PultSdk["skills"];
export type PULTSdkTerminalsArea = PultSdk["terminals"];
export type PULTSdkThread = ThreadGetResult;
export type PULTSdkThreadsArea = PultSdk["threads"];
export type ThreadIdArgs = ThreadStatusArgs;
export type PultHttpErrorConstructor = typeof PultHttpError;
export type PultRequestTimeoutErrorConstructor = typeof PultRequestTimeoutError;
export type ThreadWaitTimeoutErrorConstructor = typeof ThreadWaitTimeoutError;
export type ThreadWaitUnreachableErrorConstructor =
  typeof ThreadWaitUnreachableError;

export class PULTSdk implements PultSdk {
  readonly environments: PultSdk["environments"];
  readonly experimental_desktopBrowsers: PultSdk["experimental_desktopBrowsers"];
  readonly experimental_promptHistory: PultSdk["experimental_promptHistory"];
  readonly experimental_server: PultSdk["experimental_server"];
  readonly files: PultSdk["files"];
  readonly guide: PultSdk["guide"];
  readonly hosts: PultSdk["hosts"];
  readonly plugins: PultSdk["plugins"];
  readonly projects: PultSdk["projects"];
  readonly providers: PultSdk["providers"];
  readonly remoteAccess: PultSdk["remoteAccess"];
  readonly skills: PultSdk["skills"];
  readonly status: PultSdk["status"];
  readonly system: PultSdk["system"];
  readonly terminals: PultSdk["terminals"];
  readonly theme: PultSdk["theme"];
  readonly threadSections: PultSdk["threadSections"];
  readonly threads: PultSdk["threads"];
  readonly subscribe: PultSdk["subscribe"];

  constructor(options: PULTSdkOptions = {}) {
    const sdk = createNodePultSdk(options);
    this.environments = sdk.environments;
    this.experimental_desktopBrowsers = sdk.experimental_desktopBrowsers;
    this.experimental_promptHistory = sdk.experimental_promptHistory;
    this.experimental_server = sdk.experimental_server;
    this.files = sdk.files;
    this.guide = sdk.guide;
    this.hosts = sdk.hosts;
    this.plugins = sdk.plugins;
    this.projects = sdk.projects;
    this.providers = sdk.providers;
    this.remoteAccess = sdk.remoteAccess;
    this.skills = sdk.skills;
    this.status = sdk.status;
    this.system = sdk.system;
    this.terminals = sdk.terminals;
    this.theme = sdk.theme;
    this.threadSections = sdk.threadSections;
    this.threads = sdk.threads;
    this.subscribe = sdk.subscribe;
  }
}

export function createPULTSdk(options: PULTSdkOptions = {}): PULTSdk {
  return new PULTSdk(options);
}
