import { describe, expect, it } from "vitest";
import { LEGACY_ENV_PREFIX } from "../../../packages/config/src/legacy-names.ts";
import { resolveCloudDevViteSettings } from "../../../apps/web/src/server/cloud-dev-vite.ts";
import {
  cloudDevChildEnv,
  cloudDevWebEnv,
  readCloudDevSetting,
} from "../../../scripts/lib/cloud-dev-env.mjs";

const DATABASE_URL = "PULT_CLOUD_DEV_DATABASE_URL";
const legacy = (suffix) => `${LEGACY_ENV_PREFIX}${suffix}`;

describe("окружение Cloud dev", () => {
  it("передаёт web легаси-имена переменных, которые читает apps/web", () => {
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
      [legacy("CLOUD_DEV_APP_URL")]: "http://pult.localhost:4100",
      [legacy("CLOUD_DEV_SERVER_URL_TEMPLATE")]:
        "http://{label}.pult.localhost:4100",
      [legacy("CLOUD_DEV_STATE_PATH")]: "/tmp/cloud-dev",
      PATH: "/bin",
    });
    expect(resolveCloudDevViteSettings("serve", env)).toMatchObject({
      persistStatePath: "/tmp/cloud-dev",
      vars: { APP_URL: "http://pult.localhost:4100" },
    });
  });

  it("добавляет легаси-двойников только для PULT_CLOUD_DEV_*", () => {
    const env = cloudDevChildEnv(
      { PULT_DATA_DIR: "/tmp/data" },
      { [DATABASE_URL]: "postgres://current" },
    );

    expect(env).toEqual({
      PULT_DATA_DIR: "/tmp/data",
      [DATABASE_URL]: "postgres://current",
      [legacy("CLOUD_DEV_DATABASE_URL")]: "postgres://current",
    });
  });

  it("читает настройки только по текущему имени", () => {
    expect(
      readCloudDevSetting(
        { [legacy("CLOUD_DEV_DATABASE_URL")]: " postgres://legacy " },
        DATABASE_URL,
      ),
    ).toBe(undefined);
    expect(
      readCloudDevSetting(
        { [DATABASE_URL]: " postgres://current " },
        DATABASE_URL,
      ),
    ).toBe("postgres://current");
  });
});
