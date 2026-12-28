import { spawnSync } from "node:child_process";

function probeNestedSandbox() {
  return spawnSync(
    "/usr/bin/sandbox-exec",
    ["-p", "(version 1)(allow default)", "/usr/bin/true"],
    { encoding: "utf8" },
  );
}

export function assertElectronCanLaunch({
  platform = process.platform,
  probe = probeNestedSandbox,
} = {}) {
  if (platform !== "darwin") return;
  const { status, stderr } = probe();
  if (status !== 0 && stderr?.includes("sandbox_apply")) {
    throw new Error(
      "Electron cannot start in a macOS sandbox. Run this command outside the sandbox.",
    );
  }
}
