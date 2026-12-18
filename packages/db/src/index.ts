import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client.ts";

export * from "./generated/client.ts";

export function createPrisma(connectionString = process.env.DATABASE_URL): PrismaClient {
  if (!connectionString) throw new Error("DATABASE_URL n'est pas définie");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

const globalForPrisma = globalThis as unknown as { __cockpitPrisma?: PrismaClient };

/** Client partagé (une instance par process, survit au rechargement à chaud de Next en dev). */
export function getPrisma(): PrismaClient {
  globalForPrisma.__cockpitPrisma ??= createPrisma();
  return globalForPrisma.__cockpitPrisma;
}

export { writeAudit, type AuditEntry } from "./audit.ts";
export { saveCredential, loadCredential, listCredentials, rotateCredentials, __setKeyring } from "./credentials.ts";
export { computeMonthlyReport, monthRange, type ReportSummary, type SiteReport } from "./reports.ts";
export { ensureChecks, loadThresholds } from "./checks.ts";
export { sendToChannel, channelsFor, type Channel } from "./alerts.ts";
