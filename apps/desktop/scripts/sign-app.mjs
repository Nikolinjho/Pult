import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

export const SIGNING_CERTIFICATE = "7A4F48EE382D15B704082671A5163EE02342FF7C";

export async function signApp(app, execute = promisify(execFile)) {
  const { stdout } = await execute("/usr/bin/security", [
    "find-identity",
    "-p",
    "codesigning",
  ]);
  if (!stdout.includes(`) ${SIGNING_CERTIFICATE} "`)) return false;
  await execute("/usr/bin/codesign", [
    "--force",
    "--sign",
    SIGNING_CERTIFICATE,
    "--options",
    "runtime",
    "--preserve-metadata=entitlements",
    "--timestamp=none",
    app,
  ]);
  await execute("/usr/bin/codesign", [
    "--verify",
    "--strict",
    `-R=certificate leaf = H"${SIGNING_CERTIFICATE}"`,
    app,
  ]);
  return true;
}

export default async function afterSign({ appOutDir }) {
  const signed = await signApp(join(appOutDir, "Pult.app"));
  process.stdout.write(
    signed
      ? "Signed with the Pult certificate.\n"
      : "The keychain has no Pult certificate. This build keeps an ad-hoc signature, and macOS will ask for permissions again after it is installed.\n",
  );
}
