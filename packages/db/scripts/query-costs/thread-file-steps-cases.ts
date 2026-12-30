import { threadScope } from "@pult/domain";
import {
  getStoredThreadEventAtSequence,
  getThreadFileStepOutcome,
  listOverlappingThreadFileTurns,
  listRootTurnsStarted,
  listThreadFileSteps,
  pruneThreadFileSteps,
  recordThreadFileStep,
  THREAD_FILE_STEP_RETENTION_MS,
} from "../../src/data/thread-file-steps.js";
import { threadFileSteps } from "../../src/schema.js";
import { registerCostGroup, scaled, type QueryCostCase } from "./case.js";

const STEPS = "packages/db/src/data/thread-file-steps.ts";
const RECORDED_STEPS = 20_000;
const STEPS_PER_BATCH = 500;
const FOLDERS = 200;
const PRUNE_BATCH = 100;
const HOUR_MS = 60 * 60_000;
const HOST_ID = "host_query_costs";

const CASES: readonly QueryCostCase[] = [
  {
    name: `${STEPS}#recordThreadFileStep`,
    run: (db, fixture) =>
      db.transaction((tx) =>
        recordThreadFileStep(tx, {
          environmentId: fixture.environmentId,
          sequence: 1,
          event: {
            type: "turn/files/recorded",
            threadId: fixture.liveTurn.threadId,
            scope: threadScope(),
            targetTurnId: fixture.liveTurn.turnId,
            cwd: "/tmp/orchard",
            before: "before",
            after: "after",
            changedFiles: 1,
            startedAt: Date.now(),
            completedAt: Date.now(),
          },
        }),
      ),
  },
  {
    name: `${STEPS}#listThreadFileSteps`,
    run: (db, fixture) =>
      listThreadFileSteps(db, { threadId: fixture.liveTurn.threadId }),
  },
  {
    name: `${STEPS}#getThreadFileStepOutcome`,
    run: (db) => getThreadFileStepOutcome(db, { id: 1 }),
  },
  {
    name: `${STEPS}#listOverlappingThreadFileTurns`,
    run: (db) =>
      listOverlappingThreadFileTurns(db, {
        hostId: HOST_ID,
        cwd: "/tmp/folder-1",
        exceptThreadId: "thr_missing",
        startedAt: Date.now() - HOUR_MS,
        completedAt: Date.now(),
      }),
  },
  {
    name: `${STEPS}#getStoredThreadEventAtSequence`,
    run: (db, fixture) =>
      getStoredThreadEventAtSequence(db, {
        threadId: fixture.liveTurn.threadId,
        sequence: 1,
      }),
  },
  {
    name: `${STEPS}#listRootTurnsStarted`,
    growsWith: {
      history:
        "Lists every root turn of the thread once, because a turn can be restored only if all later turns have a snapshot",
    },
    run: (db, fixture) =>
      listRootTurnsStarted(db, { threadId: fixture.liveTurn.threadId }),
  },
  {
    name: `${STEPS}#pruneThreadFileSteps`,
    run: (db) =>
      pruneThreadFileSteps(db, {
        completedBefore: Date.now() - THREAD_FILE_STEP_RETENTION_MS,
        limit: PRUNE_BATCH,
      }),
  },
];

export const THREAD_FILE_STEPS_COST_GROUP = registerCostGroup({
  name: "thread-file-steps",
  seed: (db, fixture, scale) => {
    const steps = scaled(RECORDED_STEPS, scale);
    const now = Date.now();
    for (let start = 0; start < steps; start += STEPS_PER_BATCH) {
      db.insert(threadFileSteps)
        .values(
          Array.from(
            { length: Math.min(STEPS_PER_BATCH, steps - start) },
            (_, offset) => {
              const index = start + offset;
              const completedAt = now - index * HOUR_MS;
              return {
                threadId: fixture.neighborThreadIds[0] ?? fixture.threadId,
                hostId: HOST_ID,
                sequence: index,
                kind: "turn" as const,
                turnId: `turn_files_${index}`,
                cwd: `/tmp/folder-${index % FOLDERS}`,
                beforeCommit: "before",
                afterCommit: "after",
                changedFiles: 1,
                startedAt: completedAt - 1,
                completedAt,
              };
            },
          ),
        )
        .run();
    }
    return undefined;
  },
  cases: CASES,
});
