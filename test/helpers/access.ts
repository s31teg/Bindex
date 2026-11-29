import {
  createHmac,
  createSign,
  generateKeyPairSync,
  type KeyObject,
} from "node:crypto";

/**
 * Cloudflare Access stand-ins for tests: RSA key pairs generated in the test,
 * tokens signed with them, and a certs answer in the shape Cloudflare serves.
 * Nothing here talks to Cloudflare.
 */

export const TEAM = "example-team.cloudflareaccess.com";
export const AUD = "a".repeat(64);
export const OTHER_AUD = "b".repeat(64);

export type TestKey = {
  kid: string;
  publicKey: KeyObject;
  privateKey: KeyObject;
};

export function makeKey(kid: string, modulusLength = 2048): TestKey {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength,
  });
  return { kid, publicKey, privateKey };
}

const b64 = (value: unknown) =>
  Buffer.from(
    typeof value === "string" ? value : JSON.stringify(value),
  ).toString("base64url");

export type TokenOptions = {
  key: TestKey;
  /** Replaces the header's kid; null leaves it out. */
  kid?: string | null;
  alg?: string;
  claims?: Record<string, unknown>;
  /** Seconds since the epoch "now" for the default exp. */
  nowSeconds?: number;
};

/** A token as Access sends it: RS256, iss the team, aud an array, exp an hour ahead. */
export function signToken(options: TokenOptions): string {
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const header: Record<string, unknown> = {
    alg: options.alg ?? "RS256",
    typ: "JWT",
  };
  if (options.kid !== null) header.kid = options.kid ?? options.key.kid;
  const payload = {
    iss: `https://${TEAM}`,
    aud: [AUD],
    sub: "00000000-0000-4000-8000-0000000000aa",
    iat: now,
    nbf: now,
    exp: now + 3600,
    email: "owner@example.com",
    ...options.claims,
  };
  const signingInput = `${b64(header)}.${b64(payload)}`;
  if (header.alg === "RS256") {
    const signature = createSign("RSA-SHA256")
      .update(signingInput)
      .sign(options.key.privateKey)
      .toString("base64url");
    return `${signingInput}.${signature}`;
  }
  // "none" and HMAC algorithms: signed with a made-up secret, or not at all.
  const signature =
    header.alg === "none"
      ? ""
      : createHmac("sha256", "not-a-real-secret")
          .update(signingInput)
          .digest("base64url");
  return `${signingInput}.${signature}`;
}

/** A certs answer: { keys: [JWK, ...] } like https://<team>/cdn-cgi/access/certs. */
export function certsBody(...keys: TestKey[]): string {
  return JSON.stringify({
    keys: keys.map((key) => ({
      ...key.publicKey.export({ format: "jwk" }),
      kid: key.kid,
      alg: "RS256",
      use: "sig",
    })),
    public_cert: { kid: keys[0]?.kid, cert: "not used" },
  });
}

export { b64 as base64url };
