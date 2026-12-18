import { Resolver } from "node:dns/promises";
import { analyzePage, checkLegalNotice, containsKeyword } from "@cockpit/audit-vitrine";
import {
  assertMonitorableUrl, compareSemver, daysUntil, domainExpiryStatus, evaluateEmailDns, gradeSecurityHeaders, gradeStatus,
  lighthouseStatus, tlsStatus, type CheckKind, type Thresholds,
} from "@cockpit/core";
import { loadCredential, loadThresholds } from "@cockpit/db";
import { createGithubClient, createPageSpeedClient, createRdapClient, probe as realProbe, type ProbeResult } from "@cockpit/integrations";
import type { Deps } from "../deps.ts";
import { recordResult, type CheckOutcome } from "../incidents.ts";

export interface CheckEnv {
  probe: typeof realProbe;
  resolver: Pick<Resolver, "resolve4" | "resolve6" | "resolveMx" | "resolveTxt">;
  sleep: (ms: number) => Promise<void>;
}

const publicResolver = () => {
  const r = new Resolver({ timeout: 5000, tries: 2 });
  r.setServers(["1.1.1.1", "9.9.9.9"]);
  return r;
};

export const defaultCheckEnv = (): CheckEnv => ({ probe: realProbe, resolver: publicResolver(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) });

type SiteCtx = {
  id: string; name: string; keyword: string | null; expectedIpv4: string | null; expectedIpv6: string | null;
  hasContactForm: boolean; repoUrl: string | null; branch: string;
  domain: { id: string; name: string; registrar: string; expiresAt: Date | null; autoRenew: boolean };
};

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);
const hostOf = (u: string) => new URL(u).hostname.replace(/^www\./, "");

async function tryProbe(env: CheckEnv, url: string, opts?: Parameters<typeof realProbe>[1]): Promise<ProbeResult | Error> {
  try {
    return await env.probe(url, opts);
  } catch (e) {
    return e instanceof Error ? e : new Error(String(e));
  }
}

/** Chaque vérification renvoie un statut + un message lisible + des détails stockés. */
export async function evaluate(deps: Deps, env: CheckEnv, type: CheckKind, site: SiteCtx, t: Thresholds): Promise<CheckOutcome> {
  const url = assertMonitorableUrl(`https://${site.domain.name}/`).toString();

  switch (type) {
    case "HTTP":
    case "KEYWORD": {
      const keyword = site.keyword;
      if (type === "KEYWORD" && !keyword) return { status: "UNKNOWN", message: "mot-clé non configuré" };
      const attempt = async () => {
        const r = await tryProbe(env, url);
        if (r instanceof Error) return { status: "CRIT" as const, message: errMsg(r), latencyMs: null };
        if (r.status >= 400) return { status: "CRIT" as const, message: `HTTP ${r.status}`, latencyMs: r.latencyMs, details: { status: r.status } };
        if (type === "KEYWORD" && keyword && !containsKeyword(r.body, keyword)) return { status: "CRIT" as const, message: `« ${keyword} » absent de la page`, latencyMs: r.latencyMs };
        return { status: "OK" as const, message: type === "HTTP" ? `HTTP ${r.status} en ${r.latencyMs} ms` : "contenu présent", latencyMs: r.latencyMs, details: { status: r.status, ip: r.remoteAddress } };
      };
      const first = await attempt();
      if (first.status === "OK") return first;
      await env.sleep(5000); // second essai immédiat avant de compter un échec
      return attempt();
    }

    case "TLS": {
      const r = await tryProbe(env, url);
      if (r instanceof Error) return { status: "CRIT", message: `connexion TLS impossible : ${errMsg(r)}` };
      if (!r.cert) return { status: "UNKNOWN", message: "certificat illisible" };
      return { status: tlsStatus(r.cert.daysLeft, t), message: `expire dans ${r.cert.daysLeft} j (${r.cert.issuer})`, details: { daysLeft: r.cert.daysLeft, issuer: r.cert.issuer, validTo: r.cert.validTo.toISOString() } };
    }

    case "DNS": {
      const problems: string[] = [];
      for (const host of [site.domain.name, `www.${site.domain.name}`]) {
        if (site.expectedIpv4) {
          const a = await env.resolver.resolve4(host).catch(() => [] as string[]);
          if (!a.includes(site.expectedIpv4)) problems.push(`${host} -> ${a.join(", ") || "aucune IPv4"} (attendu ${site.expectedIpv4})`);
        }
        if (site.expectedIpv6) {
          const aaaa = await env.resolver.resolve6(host).catch(() => [] as string[]);
          if (!aaaa.includes(site.expectedIpv6)) problems.push(`${host} -> ${aaaa.join(", ") || "aucune IPv6"} (attendu ${site.expectedIpv6})`);
        }
      }
      if (!site.expectedIpv4 && !site.expectedIpv6) return { status: "UNKNOWN", message: "IP attendue non configurée" };
      return problems.length ? { status: "CRIT", message: problems.join(" ; ") } : { status: "OK", message: "résout vers l'IP attendue" };
    }

    case "DOMAIN_EXPIRY": {
      let expiresAt = site.domain.expiresAt;
      if (site.domain.registrar !== "OVH") {
        expiresAt = await createRdapClient().expiration(site.domain.name);
        await deps.db.domain.update({ where: { id: site.domain.id }, data: { expiresAt, rdapCheckedAt: deps.now() } });
      }
      const days = expiresAt ? daysUntil(expiresAt, deps.now()) : null;
      const status = domainExpiryStatus(days, site.domain.autoRenew, t);
      return { status, message: `${days === null ? "date inconnue" : `expire dans ${days} j`}${site.domain.autoRenew ? "" : ", renouvellement auto DÉSACTIVÉ"}`, details: { daysLeft: days } };
    }

    case "SECURITY_HEADERS": {
      const r = await tryProbe(env, url);
      if (r instanceof Error) return { status: "UNKNOWN", message: errMsg(r) };
      const g = gradeSecurityHeaders(r.headers);
      return { status: gradeStatus(g.grade), message: `note ${g.grade}${g.missing.length ? ` (manque : ${g.missing.join(", ")})` : ""}`, details: g };
    }

    case "LIGHTHOUSE": {
      const key = await loadCredential(deps.db, "pagespeed", "READ");
      const r = await createPageSpeedClient({ apiKey: key?.apiKey }).run(url, "mobile");
      return { status: lighthouseStatus(r.score, t), message: `score ${r.score}/100${r.lcpMs ? `, LCP ${Math.round(r.lcpMs)} ms` : ""}`, details: r };
    }

    case "REDIRECTS": {
      const problems: string[] = [];
      const http = await tryProbe(env, `http://${site.domain.name}/`, { allowHttp: true });
      if (http instanceof Error) problems.push(`http:// injoignable (${errMsg(http)})`);
      else if (!http.url.startsWith("https://")) problems.push("http:// ne redirige pas vers https://");
      const canonical = http instanceof Error ? null : http.url;
      const www = await tryProbe(env, `https://www.${site.domain.name}/`);
      const apex = await tryProbe(env, url);
      if (!(www instanceof Error) && !(apex instanceof Error) && new URL(www.url).host !== new URL(apex.url).host) problems.push("www et non-www ne convergent pas vers le même hôte");
      if (!(apex instanceof Error)) {
        const mixed = analyzePage(apex.body, apex.url).mixedContent;
        if (mixed.length) problems.push(`contenu mixte : ${mixed.slice(0, 3).join(", ")}`);
      }
      return problems.length ? { status: "WARN", message: problems.join(" ; "), details: { problems } } : { status: "OK", message: `redirections correctes (${canonical ? new URL(canonical).host : "?"})` };
    }

    case "LEGAL_NOTICE": {
      const home = await tryProbe(env, url);
      if (home instanceof Error) return { status: "UNKNOWN", message: errMsg(home) };
      const page = analyzePage(home.body, home.url);
      const problems: string[] = [];
      if (!page.legalNoticeUrl) problems.push("lien « Mentions légales » introuvable");
      else if (hostOf(page.legalNoticeUrl) !== hostOf(home.url)) problems.push("mentions légales hors du site");
      else {
        const legal = await tryProbe(env, page.legalNoticeUrl);
        if (legal instanceof Error || legal.status >= 400) problems.push("page « Mentions légales » inaccessible");
        else problems.push(...checkLegalNotice(legal.body).problems);
      }
      if ((page.hasForm || site.hasContactForm) && !page.privacyUrl) problems.push("formulaire présent sans politique de confidentialité");
      return problems.length ? { status: "WARN", message: problems.join(" ; "), details: { problems } } : { status: "OK", message: "mentions légales et confidentialité conformes" };
    }

    case "EMAIL_DNS": {
      const mx = await env.resolver.resolveMx(site.domain.name).catch(() => []);
      const txt = await env.resolver.resolveTxt(site.domain.name).catch(() => [] as string[][]);
      const dmarc = await env.resolver.resolveTxt(`_dmarc.${site.domain.name}`).catch(() => [] as string[][]);
      const r = evaluateEmailDns(mx.map((m) => m.exchange), txt.map((t) => t.join("")), dmarc.map((t) => t.join("")));
      return { status: r.status, message: mx.length === 0 ? "pas de messagerie (aucun MX)" : r.problems.join(" ; ") || "SPF et DMARC présents", details: { mx: mx.length, problems: r.problems } };
    }

    case "NEXT_VERSION": {
      if (!site.repoUrl) return { status: "UNKNOWN", message: "dépôt non renseigné" };
      const token = await loadCredential(deps.db, "github", "READ");
      if (!token) return { status: "UNKNOWN", message: "connexion GitHub non configurée" };
      const gh = createGithubClient({ token: token.token });
      const version = await gh.nextVersion(site.repoUrl, site.branch);
      const latest = await gh.latestNext();
      await deps.db.setting.upsert({ where: { key: "latestNext" }, create: { key: "latestNext", value: { version: latest } }, update: { value: { version: latest } } });
      await deps.db.site.update({ where: { id: site.id }, data: { nextVersion: version } });
      if (!version) return { status: "UNKNOWN", message: "next introuvable dans le dépôt" };
      const outdated = compareSemver(version, latest) < 0;
      return { status: outdated ? "WARN" : "OK", message: outdated ? `${version} (dernière : ${latest})` : `${version} à jour`, details: { version, latest } };
    }
  }
}

/** Exécute un check et enregistre le résultat (une exception = UNKNOWN, jamais d'incident sur une panne interne). */
export async function runCheck(deps: Deps, env: CheckEnv, checkId: string) {
  const check = await deps.db.check.findUnique({
    where: { id: checkId },
    include: { site: { include: { domain: { select: { id: true, name: true, registrar: true, expiresAt: true, autoRenew: true } } } } },
  });
  if (!check || !check.enabled) return null;
  const thresholds = await loadThresholds(deps.db);
  let outcome: CheckOutcome;
  try {
    outcome = await evaluate(deps, env, check.type, check.site, thresholds);
  } catch (e) {
    deps.log.warn({ checkId, type: check.type, err: errMsg(e) }, "check en erreur");
    outcome = { status: "UNKNOWN", message: `vérification impossible : ${errMsg(e)}` };
  }
  return recordResult(deps, checkId, outcome, thresholds);
}
