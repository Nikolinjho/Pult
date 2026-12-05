import { ApiError } from "./errors.js";
import { serve } from "@hono/node-server";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ServerConfig } from "@pult/config/server";
import { isLoopbackHostname } from "@pult/config/loopback";
import { toOptionalString } from "@pult/config/strings";
import { isProcessRunning } from "@pult/config/verified-process-stop";
import { createLogger, logLegacyNameUsage } from "@pult/logger";
import {
  getAppSettings,
  getDisabledProviderIds,
  listRunningThreads,
  setAppSettings,
} from "@pult/db";
import { initDb } from "./db.js";
import {
  runPostDbRenameSteps,
  runPreDbRenameSteps,
} from "./services/data-migration/pult-rename-migration.js";
import { assertServerDatabaseSelection } from "./database-selection.js";
import { createApp } from "./server.js";
import { PendingInteractionLifecycle } from "./services/interactions/pending-interactions.js";
import { createMachineAuthService } from "./services/machine-auth.js";
import { resolveBuiltinSkillsRootPath } from "./services/skills/builtin-skills-copy.js";
import { SkillTreeRegistry } from "./services/skills/injected-skills.js";
import { PluginHostArtifactRegistry } from "./services/plugins/plugin-host-artifact-registry.js";
import { createProviderNativeRootsCache } from "./services/providers/native-roots.js";
import { createProviderLiveCommandsCache } from "./services/providers/provider-live-commands.js";
import { createAiServiceRegistry } from "./services/ai/ai-service-registry.js";
import { createNoopTelemetryService } from "./services/system/telemetry.js";
import type { ScheduledAppUpdateService } from "./services/system/app-update-schedule.js";
import {
  createAppVersionService,
  type AppVersionService,
} from "./services/system/app-version.js";
import { resolveAppRepository } from "./services/system/app-repository.js";
import { releaseSendsHeldAcrossRestart } from "./services/system/app-update-send-hold.js";
import { createPultAppManagedConfigReloader } from "./services/system/pult-app-managed-config.js";
import { startGatedPerformanceDiagnostics } from "./services/system/performance-diagnostics.js";
import { createGatedQueryPlanObserver } from "./services/system/query-plan-audit.js";
import { startGatedWalCheckpointer } from "./services/system/wal-checkpoint-experiment.js";
import { startEventLoopStallMonitor } from "./services/system/event-loop-stall-monitor.js";
import {
  startSemanticIndexer,
  type SemanticIndexer,
} from "./services/history-search/indexer.js";
import {
  runPeriodicSweeps,
  runStartupRecoverySweep,
} from "./services/system/periodic-sweeps.js";
import { installProviderModelCatalogPrewarm } from "./services/providers/provider-model-catalog-prewarm.js";
import { installProviderCliStatusPrewarm } from "./services/system/provider-cli-status-prewarm.js";
import { installHostDerivedStateBaseline } from "./services/hosts/host-derived-state.js";
import {
  createProviderRegistryService,
  type ProviderRegistryService,
} from "./services/providers/provider-registry.js";
import type { PluginService } from "./services/plugins/plugin-service.js";
import { TerminalSessionLifecycle } from "./services/terminals/terminal-session-lifecycle.js";
import { createLifecycleDedupers } from "./lifecycle-dedupers.js";
import type { ServerLogger, ServerRuntimeConfig } from "./types.js";
import { NotificationHub } from "./ws/hub.js";
import { createIngressController } from "./services/remote-access/ingress.js";
import { startDaemonLivenessChecks } from "./ws/daemon-protocol.js";
import { startDefaultBranchRefreshSchedule } from "./services/projects/default-branch-refresh.js";
import { WatchInterestCoordinator } from "./ws/watch-interests.js";
import { HostSharedPortCoordinator } from "./ws/host-shared-ports.js";
import { disconnectImportedDaemonSessions } from "./internal/session-owner-side-effects.js";
import {
  applyServerImportAtBoot,
  refuseInterruptedServerImport,
  repairLastServerMoveHostName,
} from "./services/server-move/pending-boot.js";
import { isServerMoveFrozen } from "./services/server-move/freeze-state.js";
import { reconcileServerMoveRunAtBoot } from "./services/server-move/reconcile.js";
import {
  retireServerProcess as retireProcessWithDeadline,
  SERVER_RETIRE_FORCE_EXIT_MS,
} from "./services/server-move/retire.js";
import {
  PluginToolCallRegistry,
  setPluginToolCallRegistry,
} from "./services/plugins/plugin-tool-calls.js";

interface StartHttpListenerArgs {
  fetch: Parameters<typeof serve>[0]["fetch"];
  serverConfig: Pick<ServerConfig, "PULT_SERVER_BIND_HOST" | "PULT_SERVER_PORT">;
}

function assertLocalBindHost(host: string): void {
  if (!isLoopbackHostname(host)) {
    throw new Error(
      "Pult only listens on loopback. Use an authenticated private proxy for other devices.",
    );
  }
}

export function startHttpListener(args: StartHttpListenerArgs) {
  assertLocalBindHost(args.serverConfig.PULT_SERVER_BIND_HOST);
  return serve({
    hostname: args.serverConfig.PULT_SERVER_BIND_HOST,
    port: args.serverConfig.PULT_SERVER_PORT,
    fetch: args.fetch,
  });
}

export interface StartServerPluginsArgs {
  logger: Pick<ServerLogger, "error">;
  pluginService: Pick<PluginService, "start">;
  providerRegistry: Pick<ProviderRegistryService, "markRegistrationsSettled">;
}

export function startServerPlugins(
  args: StartServerPluginsArgs,
): Promise<void> {
  return args.pluginService
    .start()
    .catch((error: unknown) => {
      args.logger.error({ err: error }, "Plugin startup failed");
    })
    .finally(() => {
      args.providerRegistry.markRegistrationsSettled();
    });
}

export async function runServer(serverConfig: ServerConfig): Promise<void> {
  assertLocalBindHost(serverConfig.PULT_SERVER_BIND_HOST);
  assertServerDatabaseSelection(
    serverConfig.PULT_DATA_DIR,
    serverConfig.databasePath,
  );
  const logger = createLogger({
    component: "server",
    dataDir: serverConfig.PULT_DATA_DIR,
  });
  logLegacyNameUsage(logger);
  await refuseInterruptedServerImport({
    dataDir: serverConfig.PULT_DATA_DIR,
    logger,
  });
  await runPreDbRenameSteps({
    dataDir: serverConfig.PULT_DATA_DIR,
    logger,
    isOtherProcessAlive: (pid) =>
      pid !== process.pid && pid !== process.ppid && isProcessRunning(pid),
  });
  let diagnosticsEnabled = () => false;
  const db = initDb(serverConfig.databasePath, {
    slowQueryThresholdMs: () => (diagnosticsEnabled() ? 25 : 100),
    slowQueryDiagnosticsEnabled: () => diagnosticsEnabled(),
    queryPlanObserver: createGatedQueryPlanObserver({
      databasePath: serverConfig.databasePath,
      enabled: () => serverConfig.PULT_QUERY_PLAN_AUDIT || diagnosticsEnabled(),
      logger,
    }),
    dataDir: serverConfig.PULT_DATA_DIR,
    logger,
  });
  await runPostDbRenameSteps({ dataDir: serverConfig.PULT_DATA_DIR, logger });
  const serverImport = await applyServerImportAtBoot({
    dataDir: serverConfig.PULT_DATA_DIR,
    db,
    logger,
    now: Date.now(),
  });
  const pendingServerMove = serverImport.pendingMove;
  if (pendingServerMove === null) {
    await repairLastServerMoveHostName({
      dataDir: serverConfig.PULT_DATA_DIR,
      db,
      logger,
    });
  }
  if (serverConfig.PULT_SKIP_ONBOARDING) {
    const settings = getAppSettings(db);
    if (settings.onboardingCompletedAt === null) {
      setAppSettings(db, {
        ...settings,
        onboardingCompletedAt: new Date().toISOString(),
      });
    }
  }
  const serverMoveRun =
    pendingServerMove === null
      ? await reconcileServerMoveRunAtBoot({
          dataDir: serverConfig.PULT_DATA_DIR,
          logger,
          now: Date.now(),
        })
      : null;
  const hub = new NotificationHub();
  const walCheckpointer = startGatedWalCheckpointer({ db, hub, logger });
  walCheckpointer.attach(db.$client);
  const watchInterests = new WatchInterestCoordinator({ db, hub });
  const sharedPorts = new HostSharedPortCoordinator({
    db,
    hub,
    connectTransportEnabled: false,
  });
  const lifecycleDedupers = createLifecycleDedupers();
  const appUrl = toOptionalString(serverConfig.PULT_APP_URL);

  const selfDir = dirname(fileURLToPath(import.meta.url));
  const appDir = resolve(selfDir, "../../app");
  const appDistDir = join(appDir, "dist");
  const isProduction = process.env.NODE_ENV === "production";
  const staticDir =
    isProduction && existsSync(appDistDir) ? appDistDir : undefined;
  const runtimeConfig: ServerRuntimeConfig = {
    appVersion: serverConfig.PULT_APP_VERSION,
    builtinSkillsRootPath: resolveBuiltinSkillsRootPath(),
    marketplaceUrl: serverConfig.PULT_MARKETPLACE_URL,
    customModels: [],
    dataDir: serverConfig.PULT_DATA_DIR,
    featureFlags: serverConfig.featureFlags,
    hostDaemonPort: serverConfig.PULT_HOST_DAEMON_PORT,
    inheritedSkillsRootPaths: serverConfig.PULT_INHERITED_SKILLS_ROOTS,
    isDevelopment: !isProduction,
    performanceDiagnosticsAvailable: serverConfig.PULT_PERF_DIAGNOSTICS,
    serverPort: serverConfig.PULT_SERVER_PORT,
    sharedSkillRoots: { user: [], project: [] },
  };

  const providerRegistry = createProviderRegistryService({
    deferRegistrationsSettled: true,
    readUserProviderPreferences: () => {
      const settings = getAppSettings(db);
      return {
        providerOrder: settings.providerOrder,
        disabledProviderIds: getDisabledProviderIds(db),
        defaultProviderId: settings.defaultProviderId,
      };
    },
  });

  if (appUrl !== undefined) {
    runtimeConfig.appUrl = appUrl;
  }
  if (serverConfig.PULT_DEV_APP_PORT !== undefined) {
    runtimeConfig.devAppPort = serverConfig.PULT_DEV_APP_PORT;
  }
  if (serverConfig.PULT_SERVER_LAUNCH_ID !== undefined) {
    runtimeConfig.launchId = serverConfig.PULT_SERVER_LAUNCH_ID;
  }
  const terminalSessions = new TerminalSessionLifecycle({
    config: runtimeConfig,
    db,
    hub,
    logger,
  });
  const pultAppManagedConfig = await createPultAppManagedConfigReloader({
    config: runtimeConfig,
    hub,
    logger,
  });

  const telemetry = createNoopTelemetryService();

  const machineAuth = await createMachineAuthService({
    dataDir: serverConfig.PULT_DATA_DIR,
    db,
    logger,
  });
  await machineAuth.ensureReady();
  const skillTreeRegistry = new SkillTreeRegistry();
  const pluginHostArtifacts = new PluginHostArtifactRegistry();
  const providerNativeRoots = createProviderNativeRootsCache();
  const providerLiveCommands = createProviderLiveCommandsCache();
  const aiServices = createAiServiceRegistry({
    onStatusChange: () => hub.notifySystem(["config-changed"]),
  });
  const pendingInteractions = new PendingInteractionLifecycle({
    config: runtimeConfig,
    db,
    hub,
    lifecycleDedupers,
    logger,
    machineAuth,
    providerRegistry,
    pluginHostArtifacts,
    aiServices,
    skillTreeRegistry,
    telemetry,
    terminalSessions,
  });
  pendingInteractions.start();
  setPluginToolCallRegistry(new PluginToolCallRegistry({ logger }));

  const appVersion: AppVersionService = createAppVersionService({
    config: runtimeConfig,
    installKind: serverConfig.PULT_APP_INSTALL_KIND ?? null,
    logger,
    repository: resolveAppRepository(),
    sourceCommit: serverConfig.PULT_APP_SOURCE_COMMIT ?? null,
  });
  const noAppUpdate = async (): Promise<never> => {
    throw new ApiError(
      409,
      "app_update_unsupported",
      "Pult updates are installed manually.",
    );
  };
  const appUpdate: ScheduledAppUpdateService = {
    async getStatus() {
      return {
        activity: { phase: "idle" },
        autoUpdate: false,
        available: null,
        availableSkipped: false,
        blocked: null,
        current: {
          commit: serverConfig.PULT_APP_SOURCE_COMMIT ?? null,
          version: runtimeConfig.appVersion,
        },
        lastResult: null,
        runningThreadCount: listRunningThreads(db).length,
        scheduled: null,
        support: { kind: "unsupported", reason: "unmanaged" },
      };
    },
    acknowledgeResult: noAppUpdate,
    apply: noAppUpdate,
    cancelScheduled: noAppUpdate,
    schedule: noAppUpdate,
    setAutoUpdate: noAppUpdate,
    dispose() {},
  };
  const {
    app,
    closeWebSockets,
    injectWebSocket,
    pluginService,
    remoteAccess,
    serverMove,
  } =
    createApp(
      {
        appUpdate,
        appVersion,
        pultAppManagedConfig,
        cliCommand: null,
        config: runtimeConfig,
        db,
        hub,
        lifecycleDedupers,
        logger,
        machineAuth,
        pendingInteractions,
        providerRegistry,
        pluginHostArtifacts,
        providerNativeRoots,
        providerLiveCommands,
        aiServices,
        skillTreeRegistry,
        telemetry,
        terminalSessions,
        watchInterests,
        sharedPorts,
        walCheckpointer,
      },
      {
        serverMove: {
          appSurface: serverConfig.PULT_APP_SURFACE,
          bindHost: serverConfig.PULT_SERVER_BIND_HOST,
          manualImportPending: serverImport.manualImportPending,
          pending: pendingServerMove,
          restoredRun: serverMoveRun,
          retireProcess: retireServerProcess,
        },
        staticDir,
        localOnly: true,
        performanceDiagnosticsEnabled: () => diagnosticsEnabled(),
      },
    );
  disconnectImportedDaemonSessions(
    {
      config: runtimeConfig,
      db,
      hub,
      lifecycleDedupers,
      logger,
      machineAuth,
      pendingInteractions,
      providerRegistry,
      pluginHostArtifacts,
      aiServices,
      skillTreeRegistry,
      telemetry,
      terminalSessions,
    },
    { sessions: serverImport.importedDaemonSessions },
  );
  const performanceDiagnostics = await startGatedPerformanceDiagnostics({
    allowed: serverConfig.PULT_PERF_DIAGNOSTICS,
    codeOwners: () => pluginService.listCodeOwners(),
    dataDir: serverConfig.PULT_DATA_DIR,
    db,
    hub,
    logger,
  });
  diagnosticsEnabled = performanceDiagnostics.isEnabled;
  const eventLoopStallMonitor = startEventLoopStallMonitor({
    logger,
    thresholdMs: () => (diagnosticsEnabled() ? 100 : 500),
  });
  const stopDaemonLivenessChecks = startDaemonLivenessChecks({
    config: runtimeConfig,
    db,
    hub,
    lifecycleDedupers,
    logger,
    machineAuth,
    pendingInteractions,
    providerRegistry,
    pluginHostArtifacts,
    aiServices,
    sharedPorts,
    skillTreeRegistry,
    telemetry,
    terminalSessions,
  });

  const sweepDeps = {
    config: runtimeConfig,
    db,
    hub,
    lifecycleDedupers,
    logger,
    machineAuth,
    pendingInteractions,
    providerRegistry,
    pluginHostArtifacts,
    aiServices,
    skillTreeRegistry,
    pluginSchedules: pluginService,
    plugins: pluginService,
    telemetry,
    terminalSessions,
    walCheckpointer,
  };
  const providerModelCatalogPrewarm =
    pendingServerMove === null
      ? installProviderModelCatalogPrewarm(sweepDeps)
      : null;
  const providerCliStatusPrewarm =
    pendingServerMove === null
      ? installProviderCliStatusPrewarm(sweepDeps)
      : null;
  const hostDerivedStateBaseline =
    pendingServerMove === null
      ? installHostDerivedStateBaseline(sweepDeps)
      : null;
  if (pendingServerMove === null) {
    releaseSendsHeldAcrossRestart(sweepDeps);
    await runStartupRecoverySweep(sweepDeps).catch((error) => {
      logger.error({ err: error }, "Startup recovery sweep failed");
    });
  }

  const server = startHttpListener({
    fetch: app.fetch,
    serverConfig,
  });
  injectWebSocket(server);

  logger.info(
    {
      bindHost: serverConfig.PULT_SERVER_BIND_HOST,
      port: serverConfig.PULT_SERVER_PORT,
      dataDir: serverConfig.PULT_DATA_DIR,
    },
    "Server listening",
  );
  await remoteAccess.attachIngress(
    createIngressController({ fetch: app.fetch, injectWebSocket }),
  );
  pluginService.bindSdk({
    baseUrl: `http://127.0.0.1:${serverConfig.PULT_SERVER_PORT}`,
  });
  let sweepInterval: ReturnType<typeof setInterval> | null = null;
  let defaultBranchRefreshSchedule: { stop: () => void } | null = null;
  let semanticIndexer: SemanticIndexer | null = null;
  if (pendingServerMove === null) {
    telemetry.capture({ name: "app_started" });
    if (serverMoveRun?.kind === "completed") {
      logger.info(
        { moveId: serverMoveRun.run.status.moveId },
        "This server already moved before it restarted; retiring without starting plugins",
      );
      providerRegistry.markRegistrationsSettled();
    } else {
      void startServerPlugins({
        logger,
        pluginService,
        providerRegistry,
      }).finally(() => {
        void serverMove.handlePluginsStarted();
      });
    }
    semanticIndexer = startSemanticIndexer(
      { aiServices, db, logger },
      { paused: () => isServerMoveFrozen(db) },
    );
    sweepInterval = setInterval(() => {
      if (!isServerMoveFrozen(db)) {
        void runPeriodicSweeps(sweepDeps);
      }
    }, 10_000);
    sweepInterval.unref();
    defaultBranchRefreshSchedule = startDefaultBranchRefreshSchedule(sweepDeps);
  } else {
    logger.info(
      { moveId: pendingServerMove.moveId },
      "Server started in pending move mode; waiting for the target machine to activate it",
    );
  }

  let shutdownPromise: Promise<void> | null = null;
  const runShutdown = (): Promise<void> => {
    if (shutdownPromise) {
      return shutdownPromise;
    }
    shutdownPromise = (async () => {
      hub.stopClientChangeNotifications();
      serverMove.dispose();
      appUpdate.dispose();
      providerModelCatalogPrewarm?.stop();
      providerCliStatusPrewarm?.stop();
      hostDerivedStateBaseline?.stop();
      eventLoopStallMonitor.stop();
      await performanceDiagnostics.stop();
      stopDaemonLivenessChecks();
      if (sweepInterval !== null) {
        clearInterval(sweepInterval);
      }
      defaultBranchRefreshSchedule?.stop();
      semanticIndexer?.stop();
      if (pendingServerMove === null) {
        await pluginService.stop().catch((error: unknown) => {
          logger.warn({ err: error }, "Plugin shutdown failed");
        });
      }
      const closeServer = new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
      await remoteAccess.detachIngress();
      await closeWebSockets();
      await closeServer;
      await walCheckpointer.stop();
    })();
    return shutdownPromise;
  };

  function retireServerProcess(): void {
    logger.info({}, "Server moved to another machine; shutting down");
    retireProcessWithDeadline({
      exit: (code) => process.exit(code),
      forceExitAfterMs: SERVER_RETIRE_FORCE_EXIT_MS,
      shutdown: runShutdown,
    });
  }

  process.on("uncaughtException", (error: unknown) => {
    if (pluginService.handleUncaughtException(error)) return;
    const message =
      error instanceof Error ? (error.stack ?? error.message) : String(error);
    process.stderr.write(`${message}\n`);
    process.exit(1);
  });

  process.once("SIGINT", () => {
    void runShutdown().finally(() => process.exit(0));
  });
  process.once("SIGTERM", () => {
    void runShutdown().finally(() => process.exit(0));
  });
}
