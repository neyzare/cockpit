import { z } from "zod";

const optional = <T extends z.ZodType<string>>(s: T) => s.optional().or(z.literal("").transform(() => undefined));

export const domainNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .refine((name) => {
    // découpage par label plutôt qu'une regex à quantificateurs imbriqués (pas de ReDoS)
    const labels = name.split(".");
    const tld = labels.pop() ?? "";
    return labels.length > 0 && /^[a-z]{2,24}$/.test(tld) && labels.every((l) => /^[a-z0-9][a-z0-9-]{0,62}$/.test(l));
  }, "Nom de domaine invalide");

export const clientSchema = z.object({
  legalName: z.string().trim().min(2).max(200),
  siren: optional(z.string().trim().regex(/^\d{9}$/, "SIREN : 9 chiffres")),
  siret: optional(z.string().trim().regex(/^\d{14}$/, "SIRET : 14 chiffres")),
  legalForm: optional(z.string().trim().max(50)),
  contactFirstName: z.string().trim().min(1).max(100),
  contactLastName: z.string().trim().min(1).max(100),
  contactEmail: z.email().max(254),
  contactPhone: optional(z.string().trim().regex(/^\+?[0-9 .-]{6,20}$/, "Téléphone invalide")),
  addressLine: z.string().trim().min(3).max(200),
  postalCode: z.string().trim().regex(/^[0-9A-Z -]{3,10}$/i),
  city: z.string().trim().min(1).max(100),
  country: z.string().trim().length(2).toUpperCase().default("FR"),
  notes: optional(z.string().max(5000)),
  status: z.enum(["PERSONAL", "PROSPECT", "ACTIVE", "SUSPENDED", "TERMINATED"]).default("PROSPECT"),
  emailProvider: z.enum(["NONE", "OVH", "ZOHO", "GOOGLE"]).default("NONE"),
});
export type ClientInput = z.infer<typeof clientSchema>;

export const subscriptionSchema = z.object({
  plan: z.string().trim().min(1).max(100),
  monthlyPriceCents: z.coerce.number().int().min(0).max(1_000_000),
  startedAt: z.coerce.date(),
  contractSignedAt: z.coerce.date().optional(),
  commitmentMonths: z.coerce.number().int().min(0).max(60).default(12),
  reversibilityClause: z.coerce.boolean().default(true),
  gdprProcessorAddendum: z.coerce.boolean().default(false),
});

export const siteMonitoringSchema = z.object({
  keyword: optional(z.string().trim().max(200)),
  expectedIpv4: optional(z.ipv4()),
  expectedIpv6: optional(z.ipv6()),
  hasContactForm: z.coerce.boolean().default(false),
});

export const idSchema = z.uuid();
