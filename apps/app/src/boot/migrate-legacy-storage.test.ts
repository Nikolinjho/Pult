// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("загрузочная миграция localStorage", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  afterEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it("атом темы читает перенесённое bb.theme после загрузочного модуля", async () => {
    localStorage.setItem("bb.theme", "dark");

    await import("./migrate-legacy-storage");
    const { useThemePreference } = await import("@/hooks/useTheme");

    const { result } = renderHook(() => useThemePreference());
    expect(result.current).toBe("dark");
    expect(localStorage.getItem("pult.theme")).toBe("dark");
  });

  it("загрузочный модуль подключён первым импортом main.tsx", () => {
    const source = readFileSync(resolve(__dirname, "../main.tsx"), "utf8");
    const firstImport = source.split("\n").find((line) => /^import\b/.test(line));

    expect(firstImport).toBe('import "./boot/migrate-legacy-storage";');
  });
});
