import { describe, expect, it, vi } from "vitest";
import { createProfileStore } from "@/lib/profiles/profile-store";
import { createMemorySecureStorage } from "@/lib/profiles/secure-storage";
import { createProfileRoute } from "./profile-route";

async function setup() {
  const storage = createMemorySecureStorage();
  let next = 0;
  const store = createProfileStore({
    storage,
    generateId: () => String(++next),
  });
  const a = await store.addProfile({
    mode: "direct",
    label: "Первый",
    serverUrl: "https://first.example",
  });
  const b = await store.addProfile({
    mode: "direct",
    label: "Второй",
    serverUrl: "https://second.example",
  });
  const profiles = {
    profiles: store.listProfiles(),
    activeProfile: a,
    setActiveProfile: vi.fn(store.setActiveProfile),
  };
  const navigation = { isFocused: vi.fn(() => true), setParams: vi.fn() };
  const setSwitching = vi.fn();
  const route = createProfileRoute(
    { profileId: a.id, path: "/threads/one" },
    a.id,
  );
  return { a, b, store, profiles, navigation, setSwitching, route, storage };
}

describe("Смена профиля на экране ошибки", () => {
  it("не передаёт новому серверу путь из ссылки и не активирует прежний профиль при возврате", async () => {
    const { a, b, store, profiles, navigation, setSwitching, route } =
      await setup();
    await route.open(profiles);
    expect(route.pathFor(a.id)).toBe("/threads/one");
    await route.switchTo(b.id, profiles, navigation, setSwitching);
    expect(navigation.setParams).toHaveBeenCalledWith({
      profileId: undefined,
      path: undefined,
    });
    expect(route.pathFor(b.id)).toBeUndefined();
    await route.open({ ...profiles, activeProfile: b });
    expect(store.getSnapshot().activeProfileId).toBe(b.id);
    expect(profiles.setActiveProfile).toHaveBeenCalledTimes(1);
  });

  it("открывает ссылку на другой сохранённый сервер один раз", async () => {
    const { a, b, profiles } = await setup();
    const route = createProfileRoute(
      { profileId: b.id, path: "/threads/two" },
      a.id,
    );
    expect(route.pathFor(a.id)).toBeUndefined();
    await route.open(profiles);
    await route.open(profiles);
    expect(profiles.setActiveProfile).toHaveBeenCalledExactlyOnceWith(b.id);
    expect(route.pathFor(b.id)).toBe("/threads/two");
  });

  it("игнорирует повторное подтверждение до окончания записи", async () => {
    const { b, profiles, navigation, setSwitching, route } = await setup();
    const confirm = () =>
      route.switchTo(b.id, profiles, navigation, setSwitching);
    await Promise.all([confirm(), confirm()]);
    expect(profiles.setActiveProfile).toHaveBeenCalledExactlyOnceWith(b.id);
    expect(setSwitching.mock.calls).toEqual([[true], [false]]);
  });

  it("не меняет профиль при потере фокуса, удалении цели или выборе текущего сервера", async () => {
    const { a, b, profiles, navigation, setSwitching, route } = await setup();
    navigation.isFocused.mockReturnValueOnce(false);
    for (const id of [b.id, "missing", a.id]) {
      await route.switchTo(id, profiles, navigation, setSwitching);
    }
    expect(profiles.setActiveProfile).not.toHaveBeenCalled();
    expect(navigation.setParams).not.toHaveBeenCalled();
    expect(setSwitching).not.toHaveBeenCalled();
  });

  it("при отказе хранилища сохраняет старый маршрут и разрешает ещё одну попытку", async () => {
    const { a, b, store, profiles, navigation, setSwitching, route, storage } =
      await setup();
    vi.spyOn(storage, "setItem").mockRejectedValueOnce(new Error("locked"));
    const confirm = () =>
      route.switchTo(b.id, profiles, navigation, setSwitching);
    await expect(confirm()).rejects.toThrow("locked");
    expect(store.getSnapshot().activeProfileId).toBe(a.id);
    expect(navigation.setParams).not.toHaveBeenCalled();
    expect(setSwitching).toHaveBeenLastCalledWith(false);
    await confirm();
    expect(store.getSnapshot().activeProfileId).toBe(b.id);
  });
});
