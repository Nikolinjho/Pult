import { describe, expect, it } from "vitest";
import { LEGACY_ENV_PREFIX } from "@pult/config/legacy-names";
import {
  buildThreadShellEnvironment,
  resolveThreadEnvironment,
} from "./thread-shell-environment.js";

const legacy = (suffix: string): string => `${LEGACY_ENV_PREFIX}${suffix}`;

describe("окружение треда", () => {
  it("дочернее окружение содержит PULT_* и BB_*", () => {
    const env = buildThreadShellEnvironment({
      baseShellEnv: {
        PATH: "/usr/bin",
        PULT_SERVER_URL: "http://127.0.0.1:3334",
      },
      environmentId: "env-1",
      projectId: "project-1",
      threadId: "thread-1",
    });
    expect(env).toMatchObject({
      PULT_SERVER_URL: "http://127.0.0.1:3334",
      [legacy("SERVER_URL")]: "http://127.0.0.1:3334",
      PULT_THREAD_ID: "thread-1",
      [legacy("THREAD_ID")]: "thread-1",
      PULT_PROJECT_ID: "project-1",
      [legacy("PROJECT_ID")]: "project-1",
      PULT_ENVIRONMENT_ID: "env-1",
      [legacy("ENVIRONMENT_ID")]: "env-1",
    });
  });

  it("легаси-двойник следует за переопределённым PULT_-значением", () => {
    const env = buildThreadShellEnvironment({
      baseShellEnv: { [legacy("THREAD_ID")]: "stale-thread" },
      environmentId: "env-1",
      threadId: "thread-1",
    });
    expect(env[legacy("THREAD_ID")]).toBe("thread-1");
  });

  it("вклад плагина в PULT_-переменную получает легаси-двойника", () => {
    const { envVars } = resolveThreadEnvironment({
      baseShellEnv: { PULT_SERVER_URL: "http://127.0.0.1:3334" },
      contributedEnv: [
        {
          name: "PULT_EXAMPLE_TOKEN",
          value: "contributed",
          source: { plugin: "example" },
          reason: "Пример",
        },
      ],
      environmentId: "env-1",
      threadId: "thread-1",
    });
    expect(envVars.PULT_EXAMPLE_TOKEN).toBe("contributed");
    expect(envVars[legacy("EXAMPLE_TOKEN")]).toBe("contributed");
  });
});
