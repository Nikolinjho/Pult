import { getThread } from "@pult/db";
import type { Thread } from "@pult/domain";
import { ApiError } from "../../errors.js";
import type { LoggedPendingInteractionWorkSessionDeps } from "../../types.js";
import { resolveThreadHostCommandEnvironment } from "./thread-command-environment.js";
import { stopThreadForCurrentState } from "./thread-lifecycle.js";

export async function stopThreadOnRequest(
  deps: LoggedPendingInteractionWorkSessionDeps,
  thread: Thread,
): Promise<Thread> {
  const environment = resolveThreadHostCommandEnvironment({
    db: deps.db,
    thread,
  });
  await stopThreadForCurrentState(deps, thread, environment);
  const stopped = getThread(deps.db, thread.id);
  if (stopped === null) {
    throw new ApiError(404, "thread_not_found", "Thread not found");
  }
  if (stopped.status === "active" || stopped.status === "starting") {
    throw new ApiError(
      409,
      "thread_stop_unfinished",
      `Thread ${thread.id} is still ${stopped.status}; the stop did not finish`,
    );
  }
  return stopped;
}
