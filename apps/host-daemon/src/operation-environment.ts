import { mergeEnvWithLegacyTwins } from "@pult/config/legacy-names";
import { sanitizeInheritedChildProcessEnv } from "@pult/process-utils";
import type { HostDaemonContributedEnvEntry } from "@pult/host-daemon-contract";

export function operationEnvironment(
  entries: readonly HostDaemonContributedEnvEntry[],
  base: NodeJS.ProcessEnv,
  inherited = false,
): NodeJS.ProcessEnv {
  const env = inherited
    ? sanitizeInheritedChildProcessEnv({ env: base })
    : { ...base };
  const overrides: NodeJS.ProcessEnv = {};
  for (const entry of entries) {
    if (typeof entry.value === "string") overrides[entry.name] = entry.value;
    else {
      if (!base.PULT_SERVER_URL)
        throw new Error("Host environment requires PULT_SERVER_URL");
      overrides[entry.name] =
        `${base.PULT_SERVER_URL}${entry.value.serverPath}`;
    }
  }
  return mergeEnvWithLegacyTwins(env, overrides);
}
