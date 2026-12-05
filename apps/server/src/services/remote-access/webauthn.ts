import { createHash, createPublicKey, verify, type JsonWebKey } from "node:crypto";

export type CborValue =
  | number
  | bigint
  | string
  | boolean
  | null
  | undefined
  | Uint8Array
  | CborValue[]
  | Map<CborValue, CborValue>;

export class WebAuthnError extends Error {}

export function decodeCbor(bytes: Uint8Array): {
  value: CborValue;
  length: number;
} {
  let offset = 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  function need(count: number): void {
    if (offset + count > bytes.length) {
      throw new WebAuthnError("CBOR data is truncated");
    }
  }

  function readLength(info: number): number {
    if (info < 24) return info;
    if (info === 24) {
      need(1);
      return bytes[offset++] as number;
    }
    if (info === 25) {
      need(2);
      const value = view.getUint16(offset);
      offset += 2;
      return value;
    }
    if (info === 26) {
      need(4);
      const value = view.getUint32(offset);
      offset += 4;
      return value;
    }
    if (info === 27) {
      need(8);
      const value = view.getBigUint64(offset);
      offset += 8;
      if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new WebAuthnError("CBOR integer is too large");
      }
      return Number(value);
    }
    throw new WebAuthnError("Indefinite-length CBOR is not supported");
  }

  function read(depth: number): CborValue {
    if (depth > 16) throw new WebAuthnError("CBOR nesting is too deep");
    need(1);
    const initial = bytes[offset++] as number;
    const major = initial >> 5;
    const info = initial & 0x1f;
    switch (major) {
      case 0:
        return readLength(info);
      case 1:
        return -1 - readLength(info);
      case 2: {
        const length = readLength(info);
        need(length);
        const value = bytes.slice(offset, offset + length);
        offset += length;
        return value;
      }
      case 3: {
        const length = readLength(info);
        need(length);
        const value = new TextDecoder("utf-8", { fatal: true }).decode(
          bytes.subarray(offset, offset + length),
        );
        offset += length;
        return value;
      }
      case 4: {
        const length = readLength(info);
        const items: CborValue[] = [];
        for (let index = 0; index < length; index += 1) {
          items.push(read(depth + 1));
        }
        return items;
      }
      case 5: {
        const length = readLength(info);
        const map = new Map<CborValue, CborValue>();
        for (let index = 0; index < length; index += 1) {
          const key = read(depth + 1);
          map.set(key, read(depth + 1));
        }
        return map;
      }
      case 6:
        readLength(info);
        return read(depth + 1);
      default:
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22) return null;
        if (info === 23) return undefined;
        throw new WebAuthnError("Unsupported CBOR value");
    }
  }

  const value = read(0);
  return { value, length: offset };
}

function sha256(data: Uint8Array | string): Buffer {
  return createHash("sha256").update(data).digest();
}

function bytesField(map: Map<CborValue, CborValue>, key: number): Buffer {
  const value = map.get(key);
  if (!(value instanceof Uint8Array)) {
    throw new WebAuthnError(`COSE key is missing parameter ${key}`);
  }
  return Buffer.from(value);
}

export function coseToJwk(value: CborValue): JsonWebKey {
  if (!(value instanceof Map)) throw new WebAuthnError("Invalid COSE key");
  const kty = value.get(1);
  const alg = value.get(3);
  if (kty === 2 && alg === -7 && value.get(-1) === 1) {
    return {
      kty: "EC",
      crv: "P-256",
      x: bytesField(value, -2).toString("base64url"),
      y: bytesField(value, -3).toString("base64url"),
    };
  }
  if (kty === 3 && alg === -257) {
    return {
      kty: "RSA",
      n: bytesField(value, -1).toString("base64url"),
      e: bytesField(value, -2).toString("base64url"),
    };
  }
  throw new WebAuthnError("Only ES256 and RS256 passkeys are supported");
}

interface AuthenticatorData {
  rpIdHash: Buffer;
  userPresent: boolean;
  userVerified: boolean;
  signCount: number;
  credential: { id: Buffer; publicKey: JsonWebKey } | null;
}

const FLAG_USER_PRESENT = 0x01;
const FLAG_USER_VERIFIED = 0x04;
const FLAG_ATTESTED_CREDENTIAL = 0x40;

export function parseAuthenticatorData(data: Uint8Array): AuthenticatorData {
  if (data.length < 37) {
    throw new WebAuthnError("Authenticator data is too short");
  }
  const buffer = Buffer.from(data);
  const flags = buffer[32] as number;
  const signCount = buffer.readUInt32BE(33);
  let credential: AuthenticatorData["credential"] = null;
  if ((flags & FLAG_ATTESTED_CREDENTIAL) !== 0) {
    if (buffer.length < 55) {
      throw new WebAuthnError("Attested credential data is truncated");
    }
    const idLength = buffer.readUInt16BE(53);
    const idEnd = 55 + idLength;
    if (buffer.length < idEnd) {
      throw new WebAuthnError("Credential id is truncated");
    }
    const id = buffer.subarray(55, idEnd);
    const decoded = decodeCbor(buffer.subarray(idEnd));
    credential = { id: Buffer.from(id), publicKey: coseToJwk(decoded.value) };
  }
  return {
    rpIdHash: buffer.subarray(0, 32),
    userPresent: (flags & FLAG_USER_PRESENT) !== 0,
    userVerified: (flags & FLAG_USER_VERIFIED) !== 0,
    signCount,
    credential,
  };
}

interface ClientDataExpectation {
  type: "webauthn.create" | "webauthn.get";
  challenge: string;
  origin: string;
}

function checkClientData(
  clientDataJson: Buffer,
  expected: ClientDataExpectation,
): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(clientDataJson.toString("utf8"));
  } catch {
    throw new WebAuthnError("Client data is not JSON");
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new WebAuthnError("Client data is not an object");
  }
  const data = parsed as Record<string, unknown>;
  if (data.type !== expected.type) {
    throw new WebAuthnError("Client data has the wrong type");
  }
  if (data.challenge !== expected.challenge) {
    throw new WebAuthnError("Challenge does not match");
  }
  if (data.origin !== expected.origin) {
    throw new WebAuthnError("Origin does not match");
  }
  if (data.crossOrigin === true) {
    throw new WebAuthnError("Cross-origin ceremonies are not allowed");
  }
}

function checkAuthenticator(
  authData: AuthenticatorData,
  rpId: string,
): void {
  if (!authData.rpIdHash.equals(sha256(rpId))) {
    throw new WebAuthnError("Relying party does not match");
  }
  if (!authData.userPresent || !authData.userVerified) {
    throw new WebAuthnError("The passkey did not verify the user");
  }
}

export interface RegistrationInput {
  credentialId: string;
  clientDataJson: string;
  attestationObject: string;
}

export interface VerifiedRegistration {
  credentialId: string;
  publicKeyJwk: JsonWebKey;
  signCount: number;
}

export function verifyRegistration(
  input: RegistrationInput,
  expected: { challenge: string; origin: string; rpId: string },
): VerifiedRegistration {
  checkClientData(Buffer.from(input.clientDataJson, "base64url"), {
    type: "webauthn.create",
    challenge: expected.challenge,
    origin: expected.origin,
  });
  const attestation = decodeCbor(
    Buffer.from(input.attestationObject, "base64url"),
  ).value;
  if (!(attestation instanceof Map)) {
    throw new WebAuthnError("Attestation is not a map");
  }
  const authDataBytes = attestation.get("authData");
  if (!(authDataBytes instanceof Uint8Array)) {
    throw new WebAuthnError("Attestation has no authenticator data");
  }
  const authData = parseAuthenticatorData(authDataBytes);
  checkAuthenticator(authData, expected.rpId);
  if (authData.credential === null) {
    throw new WebAuthnError("Attestation has no credential");
  }
  const credentialId = authData.credential.id.toString("base64url");
  if (credentialId !== input.credentialId) {
    throw new WebAuthnError("Credential id does not match");
  }
  return {
    credentialId,
    publicKeyJwk: authData.credential.publicKey,
    signCount: authData.signCount,
  };
}

export interface AssertionInput {
  credentialId: string;
  clientDataJson: string;
  authenticatorData: string;
  signature: string;
}

export function verifyAssertion(
  input: AssertionInput,
  credential: { publicKeyJwk: JsonWebKey; signCount: number },
  expected: { challenge: string; origin: string; rpId: string },
): { signCount: number } {
  const clientDataJson = Buffer.from(input.clientDataJson, "base64url");
  checkClientData(clientDataJson, {
    type: "webauthn.get",
    challenge: expected.challenge,
    origin: expected.origin,
  });
  const authDataBytes = Buffer.from(input.authenticatorData, "base64url");
  const authData = parseAuthenticatorData(authDataBytes);
  checkAuthenticator(authData, expected.rpId);
  const key = createPublicKey({ key: credential.publicKeyJwk, format: "jwk" });
  const signed = Buffer.concat([authDataBytes, sha256(clientDataJson)]);
  const signature = Buffer.from(input.signature, "base64url");
  const valid =
    credential.publicKeyJwk.kty === "EC"
      ? verify("sha256", signed, { key, dsaEncoding: "der" }, signature)
      : verify("sha256", signed, key, signature);
  if (!valid) throw new WebAuthnError("Passkey signature is invalid");
  if (
    credential.signCount > 0 &&
    authData.signCount > 0 &&
    authData.signCount <= credential.signCount
  ) {
    throw new WebAuthnError("Passkey counter went backwards");
  }
  return { signCount: authData.signCount };
}
