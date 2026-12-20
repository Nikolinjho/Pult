import { describe, expect, it } from "vitest";
import { bridgeServersForProfiles } from "@/lib/shell/shell-servers";
import {
  profileChoices,
  profileKeyAction,
  pullProgress,
  releaseProfile,
} from "./profile-pull";

const servers = bridgeServersForProfiles(
  [
    {
      id: "a",
      mode: "direct",
      label: "Основной",
      createdAt: 0,
      serverUrl: "https://first.example",
    },
    {
      id: "b",
      mode: "connect",
      label: "Запасной",
      createdAt: 1,
      serverUrl:
        "https://login:password@second.example:8443/path?token=value#fragment",
      handle: "alias",
      credential: "private",
    },
    {
      id: "c",
      mode: "direct",
      label: "Локальный",
      createdAt: 2,
      serverUrl: "http://[::1]:4100/local",
    },
  ],
  "a",
);
const [active, second, third] = servers;

describe("Карточка других профилей", () => {
  it("скрыта без альтернатив и не предлагает активный профиль", () => {
    expect(profileChoices([])).toEqual([]);
    expect(profileChoices([active])).toEqual([]);
    expect(profileChoices(servers).map(({ id }) => id)).toEqual(["b", "c"]);
  });

  it("показывает имя и адрес с портом без логина, пароля, пути и данных сеанса", () => {
    expect(profileChoices(servers)).toEqual([
      {
        id: "b",
        name: "Запасной",
        origin: "https://second.example:8443",
        kind: "account",
        active: false,
      },
      {
        id: "c",
        name: "Локальный",
        origin: "http://[::1]:4100",
        kind: "custom",
        active: false,
      },
    ]);
  });

  it("при движении вниз снимает подтверждение даже после пересечения порога", () => {
    const path = [10, -134, -65, -182, -250].map((dy) => pullProgress(dy, 212));
    expect(path).toEqual([0, 134 / 212, 65 / 212, 182 / 212, 1]);
    expect(releaseProfile(second, second, path[2], false)).toBeNull();
    expect(releaseProfile(second, second, path[3], false)).toBe("b");
  });

  it("подтверждает выбранный профиль только от 56% хода при отпускании", () => {
    expect(
      releaseProfile(third, third, pullProgress(-55, 100), false),
    ).toBeNull();
    expect(releaseProfile(third, third, pullProgress(-56, 100), false)).toBe(
      "c",
    );
  });

  it("отменяет прерванный жест и не меняет цель в процессе", () => {
    expect(releaseProfile(null, second, 1, false)).toBeNull();
    expect(
      releaseProfile(second, second, pullProgress(NaN, 212), false),
    ).toBeNull();
    expect(releaseProfile(second, second, 1, true)).toBeNull();
    expect(releaseProfile(second, third, 1, false)).toBeNull();
    expect(
      releaseProfile(second, { ...second, origin: third.origin }, 1, false),
    ).toBeNull();
    expect(releaseProfile(active, active, 1, false)).toBeNull();
  });

  it("разделяет выбор стрелками, просмотр и подтверждение с клавиатуры", () => {
    expect(profileKeyAction("ArrowLeft", false)).toBe("previous");
    expect(profileKeyAction("ArrowRight", true)).toBe("next");
    expect(profileKeyAction("ArrowUp", false)).toBe("preview");
    expect(profileKeyAction("Enter", false)).toBe("preview");
    expect(profileKeyAction("Enter", true)).toBe("confirm");
    expect(profileKeyAction("ArrowDown", true)).toBe("cancel");
    expect(profileKeyAction("Escape", true)).toBe("cancel");
    expect(profileKeyAction("Tab", true)).toBeNull();
  });
});
