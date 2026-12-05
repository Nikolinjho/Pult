import { describe, expect, it } from "vitest";
import { resolveCloudDevViteSettings } from "../../../apps/web/src/server/cloud-dev-vite.ts";
import {
  cloudDevChildEnv,
  cloudDevWebEnv,
  readCloudDevSetting,
} from "../../../scripts/lib/cloud-dev-env.mjs";

const DATABASE_URL = "PULT_CLOUD_DEV_DATABASE_URL";

describe("окружение Cloud dev", () => {
  it("передаёт web переменные PULT_CLOUD_DEV_*, которые читает apps/web", () => {
    const env = cloudDevChildEnv(
      { PATH: "/bin" },
      {
        ...cloudDevWebEnv({
          cloudUrl: "http://pult.localhost:4100",
          serverUrlTemplate: "http://{label}.pult.localhost:4100",
          statePath: "/tmp/cloud-dev",
        }),
        BETTER_AUTH_SECRET: "secret",
      },
    );

    expect(env).toMatchObject({
      PULT_CLOUD_DEV_APP_URL: "http://pult.localhost:4100",
      PULT_CLOUD_DEV_SERVER_URL_TEMPLATE: "http://{label}.pult.localhost:4100",
      PULT_CLOUD_DEV_STATE_PATH: "/tmp/cloud-dev",
      PATH: "/bin",
    });
    expect(resolveCloudDevViteSettings("serve", env)).toMatchObject({
      persistStatePath: "/tmp/cloud-dev",
      vars: { APP_URL: "http://pult.localhost:4100" },
    });
  });

  it("не добавляет переменных сверх переданных", () => {
    const env = cloudDevChildEnv(
      { PULT_DATA_DIR: "/tmp/data" },
      { [DATABASE_URL]: "postgres://current" },
    );

    expect(env).toEqual({
      PULT_DATA_DIR: "/tmp/data",
      [DATABASE_URL]: "postgres://current",
    });
  });

  it("читает настройку по имени без пробелов по краям", () => {
    expect(
      readCloudDevSetting(
        { [DATABASE_URL]: " postgres://current " },
        DATABASE_URL,
      ),
    ).toBe("postgres://current");
    expect(readCloudDevSetting({}, DATABASE_URL)).toBe(undefined);
  });
});
