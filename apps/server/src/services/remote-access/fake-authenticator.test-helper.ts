import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

type CborInput =
  | number
  | string
  | Uint8Array
  | CborInput[]
  | Map<CborInput, CborInput>;

function head(major: number, length: number): Buffer {
  if (length < 24) return Buffer.from([(major << 5) | length]);
  if (length < 256) return Buffer.from([(major << 5) | 24, length]);
  if (length < 65536) {
    const buffer = Buffer.alloc(3);
    buffer[0] = (major << 5) | 25;
    buffer.writeUInt16BE(length, 1);
    return buffer;
  }
  const buffer = Buffer.alloc(5);
  buffer[0] = (major << 5) | 26;
  buffer.writeUInt32BE(length, 1);
  return buffer;
}

export function encodeCbor(value: CborInput): Buffer {
  if (typeof value === "number") {
    return value >= 0 ? head(0, value) : head(1, -1 - value);
  }
  if (typeof value === "string") {
    const bytes = Buffer.from(value, "utf8");
    return Buffer.concat([head(3, bytes.length), bytes]);
  }
  if (value instanceof Uint8Array) {
    return Buffer.concat([head(2, value.length), Buffer.from(value)]);
  }
  if (Array.isArray(value)) {
    return Buffer.concat([head(4, value.length), ...value.map(encodeCbor)]);
  }
  const parts: Buffer[] = [head(5, value.size)];
  for (const [key, item] of value) {
    parts.push(encodeCbor(key), encodeCbor(item));
  }
  return Buffer.concat(parts);
}

const sha256 = (data: Uint8Array | string) =>
  createHash("sha256").update(data).digest();

export interface FakeAuthenticatorOptions {
  userVerified?: boolean;
}

export class FakeAuthenticator {
  readonly credentialId = randomBytes(16);
  private readonly keys = generateKeyPairSync("ec", { namedCurve: "P-256" });
  signCount = 0;

  constructor(private readonly options: FakeAuthenticatorOptions = {}) {}

  get credentialIdText(): string {
    return this.credentialId.toString("base64url");
  }

  private authData(rpId: string, attested: boolean): Buffer {
    const flags = 0x01 | (this.options.userVerified === false ? 0 : 0x04) | (attested ? 0x40 : 0);
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.signCount);
    const parts: Buffer[] = [sha256(rpId), Buffer.from([flags]), counter];
    if (attested) {
      const jwk = this.keys.publicKey.export({ format: "jwk" });
      const cose = new Map<CborInput, CborInput>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, Buffer.from(jwk.x as string, "base64url")],
        [-3, Buffer.from(jwk.y as string, "base64url")],
      ]);
      const idLength = Buffer.alloc(2);
      idLength.writeUInt16BE(this.credentialId.length);
      parts.push(Buffer.alloc(16), idLength, this.credentialId, encodeCbor(cose));
    }
    return Buffer.concat(parts);
  }

  register(args: { challenge: string; origin: string; rpId: string }) {
    const clientDataJson = Buffer.from(
      JSON.stringify({
        type: "webauthn.create",
        challenge: args.challenge,
        origin: args.origin,
        crossOrigin: false,
      }),
    );
    const attestationObject = encodeCbor(
      new Map<CborInput, CborInput>([
        ["fmt", "none"],
        ["attStmt", new Map()],
        ["authData", this.authData(args.rpId, true)],
      ]),
    );
    return {
      credentialId: this.credentialIdText,
      clientDataJson: clientDataJson.toString("base64url"),
      attestationObject: attestationObject.toString("base64url"),
    };
  }

  assert(args: { challenge: string; origin: string; rpId: string }) {
    this.signCount += 1;
    const clientDataJson = Buffer.from(
      JSON.stringify({
        type: "webauthn.get",
        challenge: args.challenge,
        origin: args.origin,
      }),
    );
    const authenticatorData = this.authData(args.rpId, false);
    const signature = sign(
      "sha256",
      Buffer.concat([authenticatorData, sha256(clientDataJson)]),
      this.keys.privateKey,
    );
    return {
      credentialId: this.credentialIdText,
      clientDataJson: clientDataJson.toString("base64url"),
      authenticatorData: authenticatorData.toString("base64url"),
      signature: signature.toString("base64url"),
    };
  }
}
