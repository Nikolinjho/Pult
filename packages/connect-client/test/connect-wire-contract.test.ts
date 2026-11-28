import { describe, expect, it } from "vitest";
import { SERVER_CREDENTIAL_HEADER } from "@pult/connect-db";
import { CONNECT_MACHINE_CREDENTIAL_HEADER } from "../src/index.js";

describe("контракт с connect", () => {
  it("шлёт учётные данные машины в заголовке, который читает connect", () => {
    expect(CONNECT_MACHINE_CREDENTIAL_HEADER).toBe(SERVER_CREDENTIAL_HEADER);
  });
});
