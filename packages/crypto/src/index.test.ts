import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decrypt, encrypt, keyringFromEnv, rewrap, type Keyring } from "./index.ts";

const k1 = randomBytes(32);
const k2 = randomBytes(32);
const ring1: Keyring = { current: 1, keys: new Map([[1, k1]]) };
const ring2: Keyring = { current: 2, keys: new Map([[1, k1], [2, k2]]) };

describe("chiffrement d'enveloppe", () => {
  it("chiffre puis déchiffre", () => {
    const env = encrypt("s3cr3t", ring1, "ovh:WRITE");
    expect(Buffer.from(env.ciphertext).toString("utf8")).not.toContain("s3cr3t");
    expect(decrypt(env, ring1, "ovh:WRITE")).toBe("s3cr3t");
  });

  it("deux chiffrements du même secret diffèrent (IV et DEK aléatoires)", () => {
    const a = encrypt("x", ring1, "a");
    const b = encrypt("x", ring1, "a");
    expect(Buffer.from(a.ciphertext).equals(Buffer.from(b.ciphertext))).toBe(false);
  });

  it("refuse une AAD différente (permutation de lignes)", () => {
    const env = encrypt("s", ring1, "ovh:WRITE");
    expect(() => decrypt(env, ring1, "ovh:READ")).toThrow();
  });

  it("refuse un chiffré altéré", () => {
    const env = encrypt("s", ring1, "a");
    const tampered = Buffer.from(env.ciphertext);
    tampered[0] = (tampered[0] ?? 0) ^ 1;
    expect(() => decrypt({ ...env, ciphertext: tampered }, ring1, "a")).toThrow();
  });

  it("rotation : rewrap vers la v2, lisible sans la v1", () => {
    const env = encrypt("s", ring1, "a");
    const rotated = rewrap(env, ring2, "a");
    expect(rotated.keyVersion).toBe(2);
    expect(rotated.ciphertext).toBe(env.ciphertext);
    expect(decrypt(rotated, { current: 2, keys: new Map([[2, k2]]) }, "a")).toBe("s");
  });

  it("keyringFromEnv valide la taille des clés", () => {
    expect(() => keyringFromEnv({ ENCRYPTION_MASTER_KEY: "abc" })).toThrow();
    const ring = keyringFromEnv({
      ENCRYPTION_MASTER_KEY: k2.toString("base64"),
      ENCRYPTION_KEY_VERSION: "2",
      ENCRYPTION_PREVIOUS_KEYS: `1:${k1.toString("base64")}`,
    });
    expect(ring.current).toBe(2);
    expect(ring.keys.size).toBe(2);
  });
});
