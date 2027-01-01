import type { PultPluginApi } from "@pult/plugin-sdk";
import { listRunningAutomationRuns, migrations } from "./data.js";
import { createHostWakeCheck } from "./host-wake.js";
import { ingestLegacyImport } from "./legacy-import.js";
import { pluginDataDirFromDb } from "./path.js";
import { automationRpcContract, createRpcHandlers } from "./rpc.js";
import {
  errorMessage,
  reconcileRunningAutomationRuns,
  settleAutomationRunsForThread,
} from "./run.js";
import { registerAutomationCli } from "./cli.js";
import { createScriptRunScope } from "./script-runner.js";
import { createAutomationService } from "./service.js";
import { sleep, sweepDueAutomations, SWEEP_INTERVAL_MS } from "./sweep.js";

export default async function plugin(pult: PultPluginApi) {
  const db = pult.storage.database();
  pult.storage.migrate(db, migrations);
  const pluginDataDir = pluginDataDirFromDb(db);
  await ingestLegacyImport({ pult, db, pluginDataDir });
  const scriptRuns = createScriptRunScope();
  pult.onDispose(() => scriptRuns.stop());

  const service = createAutomationService({
    pult,
    db,
    pluginDataDir,
    scriptRuns,
  });

  pult.rpc.register(automationRpcContract, createRpcHandlers(service));
  registerAutomationCli({ pult, service });

  pult.events.on("experimental_thread.settled", (event) => {
    settleAutomationRunsForThread(pult, db, event);
  });

  const isHostAwake = createHostWakeCheck({ log: pult.log });
  pult.background.service("automation-sweep", {
    async start(signal) {
      let uncheckedRuns: ReadonlySet<string> = new Set(
        listRunningAutomationRuns(db).map((run) => run.id),
      );
      let serverHostId: string | null = null;
      while (!signal.aborted) {
        try {
          if (uncheckedRuns.size > 0) {
            uncheckedRuns = await reconcileRunningAutomationRuns(
              pult,
              db,
              uncheckedRuns,
            );
          }
          serverHostId ??= (await pult.sdk.system.config()).primaryHostId;
          await sweepDueAutomations(pult, db, {
            pluginDataDir,
            serverHostId,
            scriptRuns,
            isHostAwake,
          });
        } catch (error) {
          pult.log.error(`Automation sweep failed: ${errorMessage(error)}`);
        }
        await sleep(SWEEP_INTERVAL_MS, signal);
      }
    },
  });
}
