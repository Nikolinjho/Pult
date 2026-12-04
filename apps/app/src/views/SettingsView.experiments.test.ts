import { describe, expect, it } from "vitest";
import { visibleExperimentKeys } from "@/components/settings/experiment-definitions";

describe("visibleExperimentKeys", () => {
  it("hides performance diagnostics when startup permission is absent", () => {
    expect(visibleExperimentKeys(false)).not.toContain(
      "performanceDiagnostics",
    );
  });

  it("скрывает удалённые эксперименты и сохраняет доступ к остальным", () => {
    expect(visibleExperimentKeys(true)).not.toContain("serverMove");
    expect(visibleExperimentKeys(true)).not.toContain("pluginUpdates");
    expect(visibleExperimentKeys(true)).toContain("compactExpiredCache");
  });

  it("shows performance diagnostics when the server was launched with permission", () => {
    expect(visibleExperimentKeys(true)).toContain("performanceDiagnostics");
  });
});
