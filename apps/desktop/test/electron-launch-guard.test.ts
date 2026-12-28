import { describe, expect, it, vi } from "vitest";
import { assertElectronCanLaunch } from "../scripts/electron-launch-guard.mjs";

describe("Electron launch guard", () => {
  it("stops the launch when macOS refuses a nested sandbox", () => {
    const probe = () => ({
      status: 71,
      stderr: "sandbox-exec: sandbox_apply: Operation not permitted\n",
    });

    expect(() =>
      assertElectronCanLaunch({ platform: "darwin", probe }),
    ).toThrow(
      "Electron cannot start in a macOS sandbox. Run this command outside the sandbox.",
    );
  });

  it("allows the launch outside a sandbox", () => {
    const probe = () => ({ status: 0, stderr: "" });

    expect(() =>
      assertElectronCanLaunch({ platform: "darwin", probe }),
    ).not.toThrow();
  });

  it("allows the launch when the probe cannot run", () => {
    const probe = () => ({ status: null, stderr: null });

    expect(() =>
      assertElectronCanLaunch({ platform: "darwin", probe }),
    ).not.toThrow();
  });

  it("does not probe on other platforms", () => {
    const probe = vi.fn(() => ({ status: 71, stderr: "sandbox_apply" }));

    assertElectronCanLaunch({ platform: "linux", probe });

    expect(probe).not.toHaveBeenCalled();
  });
});
