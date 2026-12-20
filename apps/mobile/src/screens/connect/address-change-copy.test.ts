import { describe, expect, it } from "vitest";
import { describeAddressChange } from "./address-change-copy";

const saved = {
  serverUrl: "https://west.example.test",
  apexUrl: "https://example.test",
};
const proposed = {
  serverUrl: "https://east.other.test",
  apexUrl: "https://other.test",
};

describe("Подтверждение новых адресов", () => {
  it.each(["ru", "en"] as const)(
    "показывает оба изменения и оба действия (%s)",
    (language) => {
      const copy = describeAddressChange(
        { saved, proposed, source: "qr" },
        language,
      );
      expect(copy.rows.map((row) => row.value)).toEqual([
        saved.serverUrl,
        proposed.serverUrl,
        saved.apexUrl,
        proposed.apexUrl,
      ]);
      expect(copy.unchanged).toBeNull();
      expect(copy.confirm).toBe(
        language === "ru"
          ? "Подтвердить новые адреса"
          : "Confirm new addresses",
      );
      expect(copy.cancel).toBe(
        language === "ru" ? "Оставить прежние" : "Keep current addresses",
      );
      for (const text of [
        copy.message,
        copy.title,
        ...copy.rows.map((row) => row.label),
      ]) {
        expect(/[а-я]/iu.test(text)).toBe(language === "ru");
      }
    },
  );

  it("отмечает прежний ретранслятор при смене сервера", () => {
    const copy = describeAddressChange(
      {
        saved,
        proposed: { ...saved, serverUrl: "https://lab.example.test" },
        source: "qr",
      },
      "ru",
    );
    expect(copy.unchanged).toBe("Ретранслятор тот же");
    expect(copy.rows.map((row) => row.label)).toEqual([
      "Сохранённый сервер",
      "Сервер из QR-кода",
    ]);
  });

  it("отмечает прежний сервер при смене ретранслятора", () => {
    const copy = describeAddressChange(
      {
        saved,
        proposed: { ...saved, apexUrl: proposed.apexUrl },
        source: "qr",
      },
      "en",
    );
    expect(copy.unchanged).toBe("Same server");
    expect(copy.rows.map((row) => row.label)).toEqual([
      "Saved relay",
      "Relay from QR code",
    ]);
  });

  it("отличает адрес из ответа от адреса из QR-кода и предупреждает об использованном коде", () => {
    const copy = describeAddressChange(
      { saved, proposed, source: "relay" },
      "ru",
    );
    expect(copy.message).toContain("Код уже использован");
    expect(JSON.stringify(copy)).not.toContain("QR");
  });
});
