import { describe, expect, it } from "vitest";
import { createPultDesktopEnvironment } from "../src/pult-runtime.js";

describe("локальный профиль Pult", () => {
  it("использует собственный каталог и порты при первом запуске", () => {
    expect(
      createPultDesktopEnvironment({ env: {}, homeDir: "/home/user" }),
    ).toEqual({
      env: {
        BB_DATA_DIR: "/home/user/.local/share/pult",
        BB_DESKTOP_USER_DATA_DIR: "/home/user/.local/share/pult/desktop",
        BB_HOST_DAEMON_AUTO_UPDATE: "0",
        BB_HOST_DAEMON_PORT: "38987",
        BB_SERVER_BIND_HOST: "127.0.0.1",
        BB_SERVER_PORT: "38986",
        BB_TELEMETRY: "false",
      },
      userDataPath: "/home/user/.local/share/pult/desktop",
    });
  });

  it("игнорирует порты и профиль обычного BB, унаследованные из launchctl", () => {
    const result = createPultDesktopEnvironment({
      env: {
        BB_DATA_DIR: "/tmp/bb",
        BB_DESKTOP_USER_DATA_DIR: "/tmp/bb/profile",
        BB_SERVER_PORT: "38886",
        BB_HOST_DAEMON_PORT: "38887",
      },
      homeDir: "/home/user",
    });
    expect(result.env).toMatchObject({
      BB_DATA_DIR: "/home/user/.local/share/pult",
      BB_SERVER_PORT: "38986",
      BB_HOST_DAEMON_PORT: "38987",
    });
    expect(result.userDataPath).toBe("/home/user/.local/share/pult/desktop");
  });

  it("сохраняет профиль тестового запуска и принудительно отключает сетевой listener и телеметрию", () => {
    const result = createPultDesktopEnvironment({
      env: {
        PULT_DATA_DIR: "~/pult-qa",
        PULT_DESKTOP_USER_DATA_DIR: "/tmp/desktop-qa",
        PULT_SERVER_PORT: "40986",
        BB_HOST_DAEMON_AUTO_UPDATE: "1",
        PULT_HOST_DAEMON_PORT: "40987",
        BB_SERVER_BIND_HOST: "0.0.0.0",
        BB_TELEMETRY: "true",
      },
      homeDir: "/home/user",
    });
    expect(result).toMatchObject({
      env: {
        BB_DATA_DIR: "/home/user/pult-qa",
        BB_SERVER_PORT: "40986",
        BB_HOST_DAEMON_AUTO_UPDATE: "0",
        BB_HOST_DAEMON_PORT: "40987",
        BB_SERVER_BIND_HOST: "127.0.0.1",
        BB_TELEMETRY: "false",
      },
      userDataPath: "/tmp/desktop-qa",
    });
  });
});
