import {
  ConnectListError,
  ConnectMachineRedeemError,
} from "@pult/connect-client";
import { describe, expect, it, vi } from "vitest";
import { createProfileStore } from "@/lib/profiles/profile-store";
import { createMemorySecureStorage } from "@/lib/profiles/secure-storage";
import {
  parseConnectPairingPayload,
  resolveEnrollmentTarget,
  scannedEnrollmentInput,
} from "./connect-payload";
import { describeEnrollmentError } from "./enrollment";
import { pairDevice, type AddressChange } from "./pair-device";

const saved = {
  serverUrl: "https://north.relay.example.test",
  apexUrl: "https://relay.example.test",
};
const nextServer = "https://south.relay.example.test";
const otherRelay = "https://gate.example.test:8443";
const otherServer = "https://east.gate.example.test:8443";
const code = "TEST-CODE";

function fromScan(record: object | string) {
  const scan = parseConnectPairingPayload(
    typeof record === "string" ? record : JSON.stringify({ code, ...record }),
  );
  if (!scan) throw new Error("Недопустимый QR-код");
  const target = resolveEnrollmentTarget(
    scannedEnrollmentInput(scan, {
      server: saved.serverUrl,
      apexUrl: "",
    }),
  );
  if (!target.ok) throw new Error(target.message);
  return target;
}

async function setup(serverUrl = saved.serverUrl) {
  const storage = createMemorySecureStorage();
  let sequence = 0;
  const store = createProfileStore({
    storage,
    generateId: () => String(++sequence),
  });
  await store.addProfile({
    mode: "direct",
    label: "Desk",
    serverUrl: "https://desk.example.test",
  });
  const profile = await store.addProfile({
    mode: "connect",
    serverUrl:
      "https://user:pass@north.relay.example.test:443/path?private=1#fragment",
    handle: "north",
    label: "Lab",
    credential: "previous",
  });
  if (profile.mode !== "connect") throw new Error("Неверный тип профиля");
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      credential: "replacement",
      machineId: "phone",
      serverUrl,
    }),
  );
  const controller = new AbortController();
  const confirm = vi
    .fn<(change: AddressChange) => Promise<boolean>>()
    .mockResolvedValue(false);
  const options = {
    store,
    deviceName: "Phone",
    source: "qr" as const,
    profile,
    confirm,
    signal: controller.signal,
    onProgress: vi.fn(),
  };
  return { options, store, profile, confirm, fetchImpl, controller, storage };
}

describe("Повторная привязка телефона", () => {
  it.each([
    ["сервер", { serverUrl: nextServer }, { ...saved, serverUrl: nextServer }],
    ["ретранслятор", { apex: otherRelay }, { ...saved, apexUrl: otherRelay }],
    [
      "оба адреса",
      { serverUrl: otherServer },
      { serverUrl: otherServer, apexUrl: otherRelay },
    ],
    [
      "протокол",
      { serverUrl: "http://north.relay.example.test" },
      {
        serverUrl: "http://north.relay.example.test",
        apexUrl: "http://relay.example.test",
      },
    ],
    [
      "порт",
      { apex: saved.apexUrl + ":9443" },
      { ...saved, apexUrl: saved.apexUrl + ":9443" },
    ],
  ] as const)(
    "при изменении адресов (%s) отмена сохраняет профили и не расходует код",
    async (_, input, proposed) => {
      const { options, store, confirm, fetchImpl, storage } = await setup();
      const before = store.getSnapshot();
      const entries = new Map(storage.entries);
      expect(
        await pairDevice({ ...options, target: fromScan(input) }, fetchImpl),
      ).toBeNull();
      expect(confirm).toHaveBeenCalledExactlyOnceWith({
        source: "qr",
        saved,
        proposed,
      });
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(options.onProgress).not.toHaveBeenCalled();
      expect(store.getSnapshot()).toBe(before);
      expect(storage.entries).toEqual(entries);
    },
  );

  it("ждёт решения, показывает только адреса и после подтверждения обновляет исходный профиль один раз", async () => {
    const { options, store, profile, confirm, fetchImpl } = await setup(
      "https://user:pass@south.relay.example.test/part?private=yes#fragment",
    );
    const decision = Promise.withResolvers<boolean>();
    confirm.mockReturnValueOnce(decision.promise);
    const target = fromScan({
      serverUrl:
        "https://name:pass@south.relay.example.test/path?private=1#fragment",
      apex: "https://name:pass@relay.example.test:443/path?private=2#fragment",
      expiresAt: 4_000_000_000_000,
    });
    const pending = pairDevice({ ...options, target }, fetchImpl);
    expect(confirm).toHaveBeenCalledExactlyOnceWith({
      saved,
      proposed: { ...saved, serverUrl: nextServer },
      source: "qr",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(store.getSnapshot().activeProfileId).not.toBe(profile.id);
    decision.resolve(true);
    decision.resolve(true);
    const result = await pending;
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
      saved.apexUrl + "/api/connect/redeem-machine",
      expect.objectContaining({ method: "POST" }),
    );
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(result?.credential.serverUrl).toBe(nextServer);
    expect(store.getSnapshot().activeProfileId).toBe(profile.id);
    expect(store.listProfiles()).toHaveLength(2);
    expect(store.listProfiles()[1]).toEqual({
      ...profile,
      serverUrl: nextServer,
      handle: "south",
      credential: "replacement",
    });
  });

  it.each([
    code,
    {
      serverUrl: "https://NORTH.RELAY.EXAMPLE.TEST:443/",
      apexUrl: saved.apexUrl + "/",
    },
  ])(
    "не просит подтверждения для прежних адресов и кода без адресов",
    async (scan) => {
      const { options, profile, confirm, fetchImpl } = await setup();
      const result = await pairDevice(
        { ...options, target: fromScan(scan) },
        fetchImpl,
      );
      expect(confirm).not.toHaveBeenCalled();
      expect(result?.profileId).toBe(profile.id);
    },
  );

  it("при первой привязке создаёт новый профиль без подтверждения", async () => {
    const { options, store, confirm, fetchImpl } = await setup(otherServer);
    const result = await pairDevice(
      {
        ...options,
        target: fromScan({ serverUrl: otherServer }),
        profile: null,
      },
      fetchImpl,
    );
    expect(confirm).not.toHaveBeenCalled();
    expect(store.listProfiles()).toHaveLength(3);
    expect(result?.credential.serverUrl).toBe(otherServer);
    expect(store.getSnapshot().activeProfileId).toBe(result?.profileId);
  });

  it("для QR без явного ретранслятора вычисляет его по новому серверу вместо адреса из прошлой попытки", () => {
    const input = scannedEnrollmentInput(
      { code, serverUrl: otherServer, apexUrl: null, expiresAt: null },
      { server: saved.serverUrl, apexUrl: saved.apexUrl },
    );
    expect(resolveEnrollmentTarget(input)).toMatchObject({
      ok: true,
      apexUrl: otherRelay,
    });
  });

  it.each([true, false])(
    "проверяет реальный сервер до записи и не обменивает код повторно, решение %s",
    async (accepted) => {
      const { options, store, profile, confirm, fetchImpl } =
        await setup(otherServer);
      confirm.mockResolvedValueOnce(true).mockResolvedValueOnce(accepted);
      const before = store.getSnapshot();
      const result = await pairDevice(
        {
          ...options,
          source: "form",
          target: fromScan({ apexUrl: otherRelay }),
        },
        fetchImpl,
      );
      expect(confirm.mock.calls).toEqual([
        [
          {
            source: "form",
            saved,
            proposed: { ...saved, apexUrl: otherRelay },
          },
        ],
        [
          {
            source: "relay",
            saved,
            proposed: { serverUrl: otherServer, apexUrl: otherRelay },
          },
        ],
      ]);
      expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
        otherRelay + "/api/connect/redeem-machine",
        expect.anything(),
      );
      if (accepted) {
        expect(result?.profileId).toBe(profile.id);
        expect(store.listProfiles()[1]?.serverUrl).toBe(otherServer);
      } else {
        expect(result).toBeNull();
        expect(store.getSnapshot()).toBe(before);
      }
    },
  );

  it("запрашивает подтверждение, если новый сервер стал известен только из ответа", async () => {
    const { options, store, confirm, fetchImpl } = await setup(nextServer);
    const before = store.getSnapshot();
    await pairDevice({ ...options, target: fromScan(code) }, fetchImpl);
    expect(confirm).toHaveBeenCalledExactlyOnceWith({
      source: "relay",
      saved,
      proposed: { ...saved, serverUrl: nextServer },
    });
    expect(store.getSnapshot()).toBe(before);
  });

  it("игнорирует устаревшее подтверждение после изменения профиля", async () => {
    const { options, store, profile, confirm, fetchImpl } =
      await setup(nextServer);
    confirm.mockImplementationOnce(async () => {
      await store.updateProfile(profile.id, { serverUrl: otherServer });
      return true;
    });
    await pairDevice(
      { ...options, target: fromScan({ serverUrl: nextServer }) },
      fetchImpl,
    );
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(store.listProfiles()[1]?.serverUrl).toBe(otherServer);
  });

  it("не меняет профиль после закрытия экрана во время обмена", async () => {
    const { options, store, fetchImpl, controller } = await setup();
    const before = store.getSnapshot();
    const pending = pairDevice(
      { ...options, target: fromScan(code) },
      fetchImpl,
    );
    controller.abort();
    expect(await pending).toBeNull();
    expect(store.getSnapshot()).toBe(before);
  });

  it("отклоняет ответ с сервером вне выбранного ретранслятора", async () => {
    const { options, store, fetchImpl } = await setup(otherServer);
    const before = store.getSnapshot();
    await expect(
      pairDevice({ ...options, target: fromScan(code) }, fetchImpl),
    ).rejects.toMatchObject({ code: "invalid_response" });
    expect(store.getSnapshot()).toBe(before);
  });

  it.each(["ru", "en"] as const)(
    "не показывает содержимое исключений и коды в сообщениях об ошибках (%s)",
    (language) => {
      for (const error of [
        new Error(code),
        new ConnectMachineRedeemError("network", code),
        new ConnectMachineRedeemError("invalid_response", code),
        new ConnectListError("network", code),
      ]) {
        const failure = describeEnrollmentError(error, language);
        expect(failure.message).not.toContain(code);
        expect(/[а-я]/iu.test(failure.message)).toBe(language === "ru");
      }
    },
  );
});
