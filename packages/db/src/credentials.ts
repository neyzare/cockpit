import { decrypt, encrypt, keyringFromEnv, rewrap, type Keyring } from "@cockpit/crypto";
import { providerSecretSchemas, type Provider, type ProviderSecret } from "@cockpit/core";
import type { PrismaClient } from "./generated/client.ts";

type Usage = "READ" | "WRITE";
const aad = (provider: string, usage: Usage) => `${provider}:${usage}`;

let ring: Keyring | null = null;
const keyring = () => (ring ??= keyringFromEnv());

export async function saveCredential<P extends Provider>(db: PrismaClient, provider: P, usage: Usage, label: string, secret: ProviderSecret<P>, scopes: string[] = []) {
  const parsed = providerSecretSchemas[provider].parse(secret);
  const env = encrypt(JSON.stringify(parsed), keyring(), aad(provider, usage));
  const data = {
    label, scopes,
    ciphertext: Buffer.from(env.ciphertext), iv: Buffer.from(env.iv), authTag: Buffer.from(env.authTag),
    wrappedDek: Buffer.from(env.wrappedDek), dekIv: Buffer.from(env.dekIv), dekAuthTag: Buffer.from(env.dekAuthTag),
    keyVersion: env.keyVersion, lastTestedAt: null, lastTestOk: null,
  };
  return db.providerCredential.upsert({
    where: { provider_usage: { provider, usage } },
    create: { provider, usage, ...data },
    update: data,
    select: { id: true, provider: true, usage: true, label: true },
  });
}

/** Déchiffre un secret. Ne JAMAIS renvoyer le résultat vers le client (taint côté web). */
export async function loadCredential<P extends Provider>(db: PrismaClient, provider: P, usage: Usage): Promise<ProviderSecret<P> | null> {
  const row = await db.providerCredential.findUnique({ where: { provider_usage: { provider, usage } } });
  if (!row) return null;
  const json = decrypt(row, keyring(), aad(provider, usage));
  return providerSecretSchemas[provider].parse(JSON.parse(json)) as ProviderSecret<P>;
}

/** Métadonnées affichables (sans aucun champ chiffré). */
export function listCredentials(db: PrismaClient) {
  return db.providerCredential.findMany({
    select: { id: true, provider: true, usage: true, label: true, scopes: true, keyVersion: true, lastTestedAt: true, lastTestOk: true, updatedAt: true },
    orderBy: [{ provider: "asc" }, { usage: "asc" }],
  });
}

/** Rotation : re-chiffre toutes les DEK avec la clé maîtresse courante. */
export async function rotateCredentials(db: PrismaClient, k: Keyring = keyring()) {
  const rows = await db.providerCredential.findMany({ where: { keyVersion: { not: k.current } } });
  for (const row of rows) {
    const next = rewrap(row, k, aad(row.provider, row.usage));
    await db.providerCredential.update({
      where: { id: row.id },
      data: { wrappedDek: Buffer.from(next.wrappedDek), dekIv: Buffer.from(next.dekIv), dekAuthTag: Buffer.from(next.dekAuthTag), keyVersion: next.keyVersion },
    });
  }
  return rows.length;
}

/** Pour les tests : remplace le trousseau. */
export function __setKeyring(k: Keyring | null) {
  ring = k;
}
