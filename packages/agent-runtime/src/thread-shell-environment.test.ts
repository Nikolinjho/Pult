import { delimiter } from "node:path";
import { describe, expect, it } from "vitest";
import { buildThreadShellEnvironment } from "./thread-shell-environment.js";

describe("buildThreadShellEnvironment", () => {
  it("ставит каталог защиты git первым в PATH агента", () => {
    const env = buildThreadShellEnvironment({
      baseShellEnv: {
        PATH: ["/opt/tools/bin", "/usr/bin"].join(delimiter),
        PULT_GIT_GUARD_BIN: "/data/git-guard",
      },
      environmentId: "env_alpha",
      threadId: "thr_alpha",
    });
    expect(env.PATH).toBe(
      ["/data/git-guard", "/opt/tools/bin", "/usr/bin"].join(delimiter),
    );
    expect(env.PULT_THREAD_ID).toBe("thr_alpha");
  });

  it("оставляет PATH как есть без каталога защиты", () => {
    const env = buildThreadShellEnvironment({
      baseShellEnv: { PATH: "/usr/bin" },
      environmentId: "env_alpha",
      threadId: "thr_alpha",
    });
    expect(env.PATH).toBe("/usr/bin");
  });
});
