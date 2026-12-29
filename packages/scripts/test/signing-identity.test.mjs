import assert from "node:assert/strict";
import { test } from "vitest";
import {
  findSigningIdentity,
  signBundle,
} from "../../../scripts/lib/signing-identity.mjs";

const FIRST = "A".repeat(40);
const SECOND = "B".repeat(40);
const listing =
  (...rows) =>
  async () => ({
    stdout: `Policy: Code Signing\n  Matching identities\n${rows
      .map((row, index) => `  ${index + 1}) ${row}`)
      .join("\n")}\n     ${rows.length} identities found\n`,
  });

test("находит сертификат Pult среди чужих, даже если macOS ему не доверяет", async () => {
  assert.equal(
    await findSigningIdentity(
      listing(
        `${SECOND} "Example Pult Local Signing"`,
        `${FIRST} "Pult Local Signing" (CSSMERR_TP_NOT_TRUSTED)`,
        `${FIRST} "Pult Local Signing"`,
      ),
    ),
    FIRST,
  );
});

test("без сертификата Pult сообщает, что подписывать нечем", async () => {
  assert.equal(
    await findSigningIdentity(listing(`${SECOND} "Example Signing"`)),
    null,
  );
});

test("отказывается выбирать между двумя сертификатами Pult", async () => {
  await assert.rejects(
    findSigningIdentity(
      listing(
        `${FIRST} "Pult Local Signing"`,
        `${SECOND} "Pult Local Signing"`,
      ),
    ),
    /more than one/i,
  );
});

test("объясняет сбой подписи и говорит, что приложение не изменилось", async () => {
  await assert.rejects(
    signBundle("/tmp/Pult.app", FIRST, async () => {
      throw Object.assign(new Error("Command failed"), {
        stderr: "errSecInternalComponent\n",
      });
    }),
    /Pult Local Signing.*errSecInternalComponent.*Nothing was changed/s,
  );
});
