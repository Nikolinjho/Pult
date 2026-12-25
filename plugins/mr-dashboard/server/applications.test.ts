import { describe, expect, it } from "vitest";
import type { Source } from "../contract";
import {
  normalizeProjectPath,
  parseRemote,
  remoteProjectPath,
  resolveApplications,
} from "./applications";
import { parseConfig } from "./config-store";

const source: Source = {
  id: "src_a",
  kind: "gitlab",
  host: "https://gitlab.example.com",
  auth: { mode: "token" },
};

describe("определение приложений", () => {
  it("разбирает ssh, scp и https ремоуты", () => {
    expect(parseRemote("git@gitlab.example.com:shop/storefront.git")).toEqual({
      hostname: "gitlab.example.com",
      path: "shop/storefront.git",
    });
    expect(
      parseRemote("ssh://git@gitlab.example.com:2222/backend/api.git"),
    ).toEqual({
      hostname: "gitlab.example.com",
      path: "/backend/api.git",
    });
    expect(
      remoteProjectPath(
        "https://gitlab.example.com/shop/sub/ui-kit.git",
        source,
      ),
    ).toBe("shop/sub/ui-kit");
    expect(
      remoteProjectPath("git@other.example.com:shop/storefront.git", source),
    ).toBeNull();
  });

  it("снимает префикс пути у хоста с относительным корнем", () => {
    const prefixed = { ...source, host: "https://code.example.com/gitlab" };
    expect(
      remoteProjectPath(
        "https://code.example.com/gitlab/shop/storefront.git",
        prefixed,
      ),
    ).toBe("shop/storefront");
  });

  it("отклоняет путь без группы", () => {
    expect(normalizeProjectPath("storefront")).toBeNull();
    expect(normalizeProjectPath("/shop/storefront.git/")).toBe(
      "shop/storefront",
    );
  });

  it("собирает приложения из проектов и дополнительных путей с настройками", () => {
    const config = parseConfig({
      sources: [source],
      applications: {
        "src_a:backend/api": { showInDashboard: false, watchByDefault: true },
      },
      extraPaths: [
        { sourceId: "src_a", projectPath: "shop/ui-kit" },
        { sourceId: "src_gone", projectPath: "shop/lost" },
      ],
    });
    const applications = resolveApplications(
      config,
      [
        {
          id: "proj_1",
          name: "Storefront",
          gitRemoteUrl: "git@gitlab.example.com:shop/storefront.git",
        },
        {
          id: "proj_2",
          name: "API",
          gitRemoteUrl: "https://gitlab.example.com/backend/api",
        },
        {
          id: "proj_3",
          name: "Elsewhere",
          gitRemoteUrl: "git@github.example.com:shop/x.git",
        },
        { id: "proj_4", name: "Local", gitRemoteUrl: null },
      ],
      [
        { sourceId: "src_a", projectPath: "shop/storefront" },
        { sourceId: "src_a", projectPath: "shop/ui-kit" },
        { sourceId: "src_a", projectPath: "tools/release-bot" },
        { sourceId: "src_gone", projectPath: "tools/orphan" },
      ],
    );
    expect(applications).toEqual([
      expect.objectContaining({
        id: "src_a:shop/storefront",
        projectId: "proj_1",
        origin: "project",
        showInDashboard: true,
        watchByDefault: false,
      }),
      expect.objectContaining({
        id: "src_a:backend/api",
        projectId: "proj_2",
        showInDashboard: false,
        watchByDefault: true,
        startThreadOnWatch: false,
      }),
      expect.objectContaining({
        id: "src_a:shop/ui-kit",
        projectId: null,
        origin: "extra",
        name: "ui-kit",
      }),
      expect.objectContaining({
        id: "src_a:tools/release-bot",
        projectId: null,
        origin: "discovered",
        name: "release-bot",
        showInDashboard: true,
        watchByDefault: false,
      }),
    ]);
  });

  it("нормализует сохранённые скрытые стадии и отбрасывает неверный срок сворачивания", () => {
    const config = parseConfig({
      display: {
        hiddenStages: [" Deploy ", "QA", "deploy"],
        collapseOlderThanDays: -3,
      },
    });
    expect(config.display.hiddenStages).toEqual(["deploy", "qa"]);
    expect(config.display.collapseOlderThanDays).toBe(30);
  });

  it("заполняет настройки по умолчанию при повреждённом сохранённом значении", () => {
    const config = parseConfig({
      display: {
        refreshIntervalMinutes: 7,
        openComments: "nowhere",
        confirmStages: "deploy",
        hideMerged: "yes",
      },
      sources: "bad",
    });
    expect(config.display).toEqual({
      showOnThreadRows: true,
      openComments: "pult-diff",
      refreshIntervalMinutes: 2,
      hiddenStages: ["deploy", "verify"],
      collapseOlderThanDays: 30,
      hideMerged: false,
      confirmStages: ["deploy", "production", "release"],
    });
    expect(config.sources).toEqual([]);
  });
});
