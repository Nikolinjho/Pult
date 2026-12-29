import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  SIGNING_IDENTITY_NAME,
  findSigningIdentity,
  signBundle,
} from "./lib/signing-identity.mjs";

const run = promisify(execFile);
const KEYCHAIN = join(homedir(), "Library/Keychains/login.keychain-db");
const CERTIFICATE_CONFIG = `[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = ${SIGNING_IDENTITY_NAME}
[ext]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
`;

async function createIdentity(dir) {
  const config = join(dir, "certificate.cnf");
  const key = join(dir, "key.pem");
  const certificate = join(dir, "certificate.pem");
  const container = join(dir, "identity.p12");
  const password = randomUUID();
  const env = { ...process.env, PULT_SIGNING_PASSWORD: password };
  await writeFile(config, CERTIFICATE_CONFIG);
  await run(
    "/usr/bin/openssl",
    [
      ...["req", "-x509", "-newkey", "rsa:2048", "-days", "3650"],
      ...["-config", config, "-keyout", key, "-out", certificate],
      ...["-passout", "env:PULT_SIGNING_PASSWORD"],
    ],
    { env },
  );
  await run(
    "/usr/bin/openssl",
    [
      ...["pkcs12", "-export", "-name", SIGNING_IDENTITY_NAME],
      ...["-inkey", key, "-in", certificate, "-out", container],
      ...["-passin", "env:PULT_SIGNING_PASSWORD"],
      ...["-passout", "env:PULT_SIGNING_PASSWORD"],
    ],
    { env },
  );
  await run("/usr/bin/security", [
    ...["import", container, "-k", KEYCHAIN, "-P", password],
    ...["-x", "-T", "/usr/bin/codesign"],
  ]);
}

async function main() {
  if (process.platform !== "darwin")
    throw new Error("Pult signing requires macOS.");
  const dir = await mkdtemp(join(tmpdir(), "pult-signing-"));
  try {
    const existing = await findSigningIdentity();
    if (!existing) await createIdentity(dir);
    const identity = existing ?? (await findSigningIdentity());
    if (!identity)
      throw new Error(`Keychain has no "${SIGNING_IDENTITY_NAME}" key.`);
    process.stdout.write(
      `${existing ? "Found" : "Created"} "${SIGNING_IDENTITY_NAME}" ${identity}.\nIf macOS asks for access to the key, enter your login password and choose Always Allow.\n`,
    );
    const sample = join(dir, "sample");
    await copyFile("/usr/bin/true", sample);
    await signBundle(sample, identity);
    process.stdout.write("Test signature succeeded.\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
