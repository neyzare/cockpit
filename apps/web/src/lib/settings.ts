import "server-only";
import { z } from "zod";
import { env } from "@/env";
import { db } from "./db";

export const brandSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email(),
  website: z.string().trim().max(200).optional().or(z.literal("")),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
});
export type Brand = z.infer<typeof brandSchema>;

const DEFAULTS = {
  brand: { name: "Mon activité", email: "contact@example.com", website: "", phone: "" } as Brand,
  spendLimitCents: env.MONTHLY_SPEND_LIMIT_CENTS,
};
type Settings = typeof DEFAULTS;

/** Lecture d'un réglage (après requireUser dans l'appelant). */
export async function getSetting<K extends keyof Settings>(key: K): Promise<Settings[K]> {
  const row = await db.setting.findUnique({ where: { key } });
  return (row?.value as Settings[K] | undefined) ?? DEFAULTS[key];
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  await db.setting.upsert({ where: { key }, create: { key, value: value as object }, update: { value: value as object } });
}
