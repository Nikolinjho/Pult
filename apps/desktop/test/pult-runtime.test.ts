import { describe, expect, it } from "vitest";
import { createPultDesktopEnvironment } from "../src/pult-runtime.js";

describe("локальный профиль Pult", () => {
  it("использует собственный каталог и порты при первом запуске", () => {
    expect(
      createPultDesktopEnvironment({ env: {}, homeDir: "/home/user" }),
    ).toEqual({
      env: {
        PULT_DATA_DIR: "/home/user/.local/share/pult",
        PULT_DESKTOP_USER_DATA_DIR: "/home/user/.local/share/pult/desktop",
        PULT_HOST_DAEMON_AUTO_UPDATE: "0",
        PULT_HOST_DAEMON_PORT: "38987",
        PULT_SERVER_BIND_HOST: "127.0.0.1",
        PULT_SERVER_PORT: "38986",
        PULT_TELEMETRY: "false",
      },
      userDataPath: "/home/user/.local/share/pult/desktop",
    });
  });

  it("игнорирует порты и профиль обычного Pult, унаследованные из launchctl", () => {
    const result = createPultDesktopEnvironment({
      env: {
        PULT_DATA_DIR: "/tmp/pult",
        PULT_DESKTOP_USER_DATA_DIR: "/tmp/pult/profile",
        PULT_SERVER_PORT: "38886",
        PULT_HOST_DAEMON_PORT: "38887",
      },
      homeDir: "/home/user",
    });
    expect(result.env).toMatchObject({
      PULT_DATA_DIR: "/home/user/.local/share/pult",
      PULT_SERVER_PORT: "38986",
      PULT_HOST_DAEMON_PORT: "38987",
    });
    expect(result.userDataPath).toBe("/home/user/.local/share/pult/desktop");
  });

  it("сохраняет профиль тестового запуска и принудительно отключает сетевой listener и телеметрию", () => {
    const result = createPultDesktopEnvironment({
      env: {
        PULT_DATA_DIR: "~/pult-qa",
        PULT_DESKTOP_USER_DATA_DIR: "/tmp/desktop-qa",
        PULT_SERVER_PORT: "40986",
        PULT_HOST_DAEMON_AUTO_UPDATE: "1",
        PULT_HOST_DAEMON_PORT: "40987",
        PULT_SERVER_BIND_HOST: "0.0.0.0",
        PULT_TELEMETRY: "true",
      },
      homeDir: "/home/user",
    });
    expect(result).toMatchObject({
      env: {
        PULT_DATA_DIR: "/home/user/pult-qa",
        PULT_SERVER_PORT: "40986",
        PULT_HOST_DAEMON_AUTO_UPDATE: "0",
        PULT_HOST_DAEMON_PORT: "40987",
        PULT_SERVER_BIND_HOST: "127.0.0.1",
        PULT_TELEMETRY: "false",
      },
      userDataPath: "/tmp/desktop-qa",
    });
  });
});
