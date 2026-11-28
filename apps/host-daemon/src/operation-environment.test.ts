import { describe, expect, it } from "vitest";
import {
  LEGACY_ENV_PREFIX,
  withLegacyEnvTwins,
} from "@pult/config/legacy-names";
import { operationEnvironment } from "./operation-environment.js";

describe("operation environment", () => {
  it("resolves server-relative values without mutating the daemon environment", () => {
    const base = { PULT_SERVER_URL: "https://server.example" };
    expect(
      operationEnvironment(
        [
          {
            name: "GH_TOKEN",
            value: "secret",
            source: { core: "machine-git" },
            reason: "Git",
          },
          {
            name: "PROXY",
            value: { serverPath: "/proxy" },
            source: { core: "machine-git" },
            reason: "Proxy",
          },
        ],
        base,
      ),
    ).toEqual(
      withLegacyEnvTwins({
        ...base,
        GH_TOKEN: "secret",
        PROXY: "https://server.example/proxy",
      }),
    );
    expect(base).not.toHaveProperty("GH_TOKEN");
  });

  it("легаси-двойник вклада заменяет унаследованное старое значение", () => {
    expect(
      operationEnvironment(
        [
          {
            name: "PULT_EXAMPLE_TOKEN",
            value: "new",
            source: { core: "machine-git" },
            reason: "Пример",
          },
        ],
        { [`${LEGACY_ENV_PREFIX}EXAMPLE_TOKEN`]: "old" },
      ),
    ).toEqual({
      PULT_EXAMPLE_TOKEN: "new",
      [`${LEGACY_ENV_PREFIX}EXAMPLE_TOKEN`]: "new",
    });
  });
});
