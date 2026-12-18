import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Chiffrement d'enveloppe AES-256-GCM.
 * Chaque secret a sa propre clé de données (DEK), elle-même chiffrée par la clé maîtresse (KEK)
 * de version `keyVersion`. La rotation ne re-chiffre que la DEK (`rewrap`).
 * L'AAD lie le chiffré à son contexte (ex. "ovh:WRITE") : impossible de permuter deux lignes en base.
 */

export interface Envelope {
  ciphertext: Uint8Array;
  iv: Uint8Array;
  authTag: Uint8Array;
  wrappedDek: Uint8Array;
  dekIv: Uint8Array;
  dekAuthTag: Uint8Array;
  keyVersion: number;
}

export interface Keyring {
  current: number;
  keys: ReadonlyMap<number, Buffer>;
}

const ALGO = "aes-256-gcm";

function seal(key: Buffer, data: Buffer, aad: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const out = Buffer.concat([cipher.update(data), cipher.final()]);
  return { out, iv, tag: cipher.getAuthTag() };
}

function open(key: Buffer, data: Uint8Array, iv: Uint8Array, tag: Uint8Array, aad: string) {
  const decipher = createDecipheriv(ALGO, key, iv);
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

function kek(keyring: Keyring, version: number): Buffer {
  const key = keyring.keys.get(version);
  if (!key) throw new Error(`Clé maîtresse version ${version} absente du trousseau`);
  return key;
}

export function encrypt(plaintext: string, keyring: Keyring, aad: string): Envelope {
  const dek = randomBytes(32);
  try {
    const data = seal(dek, Buffer.from(plaintext, "utf8"), aad);
    const wrap = seal(kek(keyring, keyring.current), dek, `dek:${aad}`);
    return {
      ciphertext: data.out,
      iv: data.iv,
      authTag: data.tag,
      wrappedDek: wrap.out,
      dekIv: wrap.iv,
      dekAuthTag: wrap.tag,
      keyVersion: keyring.current,
    };
  } finally {
    dek.fill(0);
  }
}

export function decrypt(env: Envelope, keyring: Keyring, aad: string): string {
  const dek = open(kek(keyring, env.keyVersion), env.wrappedDek, env.dekIv, env.dekAuthTag, `dek:${aad}`);
  try {
    return open(dek, env.ciphertext, env.iv, env.authTag, aad).toString("utf8");
  } finally {
    dek.fill(0);
  }
}

/** Rotation : re-chiffre la DEK avec la clé maîtresse courante. Le chiffré du secret ne change pas. */
export function rewrap(env: Envelope, keyring: Keyring, aad: string): Envelope {
  if (env.keyVersion === keyring.current) return env;
  const dek = open(kek(keyring, env.keyVersion), env.wrappedDek, env.dekIv, env.dekAuthTag, `dek:${aad}`);
  try {
    const wrap = seal(kek(keyring, keyring.current), dek, `dek:${aad}`);
    return { ...env, wrappedDek: wrap.out, dekIv: wrap.iv, dekAuthTag: wrap.tag, keyVersion: keyring.current };
  } finally {
    dek.fill(0);
  }
}

function parseKey(b64: string, label: string): Buffer {
  const key = Buffer.from(b64, "base64");
  if (key.length !== 32) throw new Error(`${label} doit faire 32 octets en base64`);
  return key;
}

/**
 * ENCRYPTION_MASTER_KEY + ENCRYPTION_KEY_VERSION = clé courante.
 * ENCRYPTION_PREVIOUS_KEYS="1:base64,2:base64" = anciennes clés, le temps d'une rotation.
 */
export function keyringFromEnv(env: Record<string, string | undefined> = process.env): Keyring {
  const master = env.ENCRYPTION_MASTER_KEY;
  const current = Number(env.ENCRYPTION_KEY_VERSION ?? "1");
  if (!master) throw new Error("ENCRYPTION_MASTER_KEY manquante");
  if (!Number.isInteger(current) || current < 1) throw new Error("ENCRYPTION_KEY_VERSION invalide");
  const keys = new Map<number, Buffer>([[current, parseKey(master, "ENCRYPTION_MASTER_KEY")]]);
  for (const pair of (env.ENCRYPTION_PREVIOUS_KEYS ?? "").split(",").filter(Boolean)) {
    const [v, b64] = pair.split(":");
    const version = Number(v);
    if (!Number.isInteger(version) || !b64 || version === current) throw new Error("ENCRYPTION_PREVIOUS_KEYS invalide");
    keys.set(version, parseKey(b64, `clé v${version}`));
  }
  return { current, keys };
}
