import { execFile } from "node:child_process";
import { promisify } from "node:util";

export const SIGNING_IDENTITY_NAME = "Pult Local Signing";
const SIGN_TIMEOUT_MS = 120_000;

export async function findSigningIdentity(execute = promisify(execFile)) {
  const { stdout } = await execute("/usr/bin/security", [
    "find-identity",
    "-p",
    "codesigning",
  ]);
  const fingerprints = new Set(
    [...stdout.matchAll(/^\s*\d+\) ([0-9A-F]{40}) "([^"]*)"/gm)]
      .filter(([, , name]) => name === SIGNING_IDENTITY_NAME)
      .map(([, fingerprint]) => fingerprint),
  );
  if (fingerprints.size > 1)
    throw new Error(
      `Keychain has more than one "${SIGNING_IDENTITY_NAME}" certificate. Delete the extra ones and try again.`,
    );
  return [...fingerprints][0] ?? null;
}

export async function signBundle(
  bundle,
  identity,
  execute = promisify(execFile),
) {
  try {
    await execute(
      "/usr/bin/codesign",
      [
        "--force",
        "--sign",
        identity,
        "--options",
        "runtime",
        "--preserve-metadata=entitlements",
        "--timestamp=none",
        bundle,
      ],
      { timeout: SIGN_TIMEOUT_MS },
    );
  } catch (error) {
    throw new Error(
      `Could not sign Pult with "${SIGNING_IDENTITY_NAME}" (${error.stderr?.trim() || error.message}). Nothing was changed.`,
    );
  }
}
