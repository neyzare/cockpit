// Prépare cockpit_test pour les E2E (exécuté par Node directement : les paquets internes sont en TypeScript).
import { createPrisma, saveCredential } from "@cockpit/db";

const [email, zone] = process.argv.slice(2);
if (!email || !zone) throw new Error("usage : node seed.mts <email> <zone>");
const db = createPrisma(process.env.MIGRATE_DATABASE_URL);
await db.$executeRaw`TRUNCATE "Client", "Domain", "DomainOrder", "ProviderCredential", "rateLimit", "Setting" CASCADE`;
await db.$executeRaw`DELETE FROM "user" WHERE email = ${email}`;
const client = await db.client.create({
  data: {
    legalName: "Bistrot E2E SARL", siren: "123456789", legalForm: "SARL", contactFirstName: "Paul", contactLastName: "Test",
    contactEmail: "paul@bistrot-e2e.invalid", contactPhone: "+33100000000", addressLine: "1 rue du Test", postalCode: "75001", city: "Paris",
  },
});
const domain = await db.domain.create({ data: { name: zone, registrar: "OVH", clientId: client.id, autoRenew: true, expiresAt: new Date(Date.now() + 200 * 86_400_000) } });
await db.dnsRecord.createMany({ data: [
  { domainId: domain.id, externalId: 1001n, subdomain: "", type: "A", target: "203.0.113.10", ttl: 3600 },
  { domainId: domain.id, externalId: 1002n, subdomain: "", type: "MX", target: "10 mx1.mail.ovh.net.", ttl: 3600 },
] });
await saveCredential(db, "ovh", "WRITE", "OVH (faux serveur E2E)", { clientId: "e2e-client", clientSecret: "e2e-secret-not-real" });
await db.$disconnect();
