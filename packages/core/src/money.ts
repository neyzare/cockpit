export function formatEuros(cents: number): string {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(cents / 100);
}

/** Coût réel sur 3 ans : création + 2 renouvellements (les prix d'appel 1re année sont trompeurs). */
export function threeYearCostCents(createCents: number, renewCents: number): number {
  return createCents + 2 * renewCents;
}

export interface MarginInput {
  monthlyPriceCents: number;
  /** Pour chaque site du client : coût mensuel du serveur et nombre de sites hébergés dessus. */
  sites: { serverMonthlyCostCents: number; sitesOnServer: number }[];
  /** Prix de renouvellement annuel TTC de chaque domaine du client. */
  domainsRenewCents: number[];
}

export function monthlyMargin({ monthlyPriceCents, sites, domainsRenewCents }: MarginInput) {
  const serverShare = sites.reduce((s, x) => s + x.serverMonthlyCostCents / Math.max(1, x.sitesOnServer), 0);
  const domains = domainsRenewCents.reduce((s, x) => s + x / 12, 0);
  const cost = Math.round(serverShare + domains);
  return { revenue: monthlyPriceCents, cost, margin: monthlyPriceCents - cost };
}

/** Début du mois courant dans le fuseau donné, en instant UTC. */
export function startOfMonthInZone(now: Date, timeZone = "Europe/Paris"): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const guess = new Date(`${parts.year}-${parts.month}-01T00:00:00Z`);
  // décalage du fuseau à cet instant (ex. +01:00 l'hiver à Paris)
  const offset = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(guess)
    .find((p) => p.type === "timeZoneName")?.value;
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(offset ?? "");
  if (!m) return guess;
  const minutes = (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  return new Date(guess.getTime() - minutes * 60_000);
}

export function checkSpendLimit(spentThisMonthCents: number, amountCents: number, limitCents: number) {
  const remaining = limitCents - spentThisMonthCents;
  return { allowed: amountCents <= remaining, remainingCents: Math.max(0, remaining) };
}

/** "2026-12-18T10:00" (heure locale du fuseau) -> instant UTC. Pour les champs datetime-local. */
export function localDateTimeToUtc(local: string, timeZone = "Europe/Paris"): Date {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) throw new Error("Date invalide");
  const asUtc = new Date(`${local}:00Z`);
  const offset = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(asUtc).find((p) => p.type === "timeZoneName")?.value;
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(offset ?? "");
  const minutes = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  return new Date(asUtc.getTime() - minutes * 60_000);
}
