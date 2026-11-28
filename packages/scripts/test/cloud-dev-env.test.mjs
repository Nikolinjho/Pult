import { describe, expect, it } from "vitest";
import { legacyEnvName } from "../../../packages/config/src/legacy-names.ts";
import { resolveCloudDevViteSettings } from "../../../apps/web/src/server/cloud-dev-vite.ts";
import {
  cloudDevChildEnv,
  cloudDevWebEnv,
  readCloudDevSetting,
} from "../../../scripts/lib/cloud-dev-env.mjs";

const DATABASE_URL = "PULT_CLOUD_DEV_DATABASE_URL";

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
      [legacyEnvName("PULT_CLOUD_DEV_APP_URL")]: "http://pult.localhost:4100",
      [legacyEnvName("PULT_CLOUD_DEV_SERVER_URL_TEMPLATE")]:
        "http://{label}.pult.localhost:4100",
      [legacyEnvName("PULT_CLOUD_DEV_STATE_PATH")]: "/tmp/cloud-dev",
      PATH: "/bin",
    });
    expect(resolveCloudDevViteSettings("serve", env)).toMatchObject({
      persistStatePath: "/tmp/cloud-dev",
      vars: { APP_URL: "http://pult.localhost:4100" },
    });
  });

  it("читает адрес базы по легаси-имени, если текущее не задано", () => {
    const legacy = legacyEnvName(DATABASE_URL);
    expect(
      readCloudDevSetting({ [legacy]: " postgres://legacy " }, DATABASE_URL),
    ).toBe("postgres://legacy");
    expect(
      readCloudDevSetting(
        { [DATABASE_URL]: "postgres://current", [legacy]: "postgres://legacy" },
        DATABASE_URL,
      ),
    ).toBe("postgres://current");
    expect(readCloudDevSetting({}, DATABASE_URL)).toBe(undefined);
  });
});
