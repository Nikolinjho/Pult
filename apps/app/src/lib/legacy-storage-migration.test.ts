// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrateLegacyLocalStorage } from "./legacy-storage-migration";

describe("migrateLegacyLocalStorage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("копирует bb.theme в pult.theme", () => {
    localStorage.setItem("bb.theme", "dark");

    migrateLegacyLocalStorage(localStorage);

    expect(localStorage.getItem("pult.theme")).toBe("dark");
    expect(localStorage.getItem("bb.theme")).toBe("dark");
  });

  it("копирует ключи с двоеточием в pult:", () => {
    localStorage.setItem("bb:sidebar", "open");

    migrateLegacyLocalStorage(localStorage);

    expect(localStorage.getItem("pult:sidebar")).toBe("open");
  });

  it("не перезаписывает существующий pult.*", () => {
    localStorage.setItem("bb.theme", "dark");
    localStorage.setItem("pult.theme", "light");

    const copied = migrateLegacyLocalStorage(localStorage);

    expect(localStorage.getItem("pult.theme")).toBe("light");
    expect(copied).toBe(0);
  });

  it("возвращает число скопированных ключей", () => {
    localStorage.setItem("bb.theme", "dark");
    localStorage.setItem("bb:sidebar", "open");
    localStorage.setItem("bb.faviconColor", "blue");
    localStorage.setItem("pult.faviconColor", "red");
    localStorage.setItem("other.key", "x");

    expect(migrateLegacyLocalStorage(localStorage)).toBe(2);
    expect(localStorage.getItem("pult.other.key")).toBeNull();
  });

  it("переводит старый id плагина в ключе на текущий", () => {
    localStorage.setItem("bb.bb--provider-usage.selected-machine.v1", "host_a");
    localStorage.setItem("bb.bb-guide.preferences.v1", "{}");
    localStorage.setItem("bb.third-party.preferences.v1", "[]");

    migrateLegacyLocalStorage(localStorage);

    expect(
      localStorage.getItem("pult.pult--provider-usage.selected-machine.v1"),
    ).toBe("host_a");
    expect(localStorage.getItem("pult.pult-guide.preferences.v1")).toBe("{}");
    expect(localStorage.getItem("pult.third-party.preferences.v1")).toBe("[]");
    expect(
      localStorage.getItem("pult.bb--provider-usage.selected-machine.v1"),
    ).toBeNull();
  });

  it("не падает, когда хранилище недоступно", () => {
    const blocked = {
      get length(): number {
        throw new Error("blocked");
      },
    } as unknown as Storage;

    expect(migrateLegacyLocalStorage(blocked)).toBe(0);
  });
});
