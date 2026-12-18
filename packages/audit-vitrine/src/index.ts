import * as cheerio from "cheerio";

/**
 * Reprise de l'outil CLI audit-vitrine (cheerio) sous forme de bibliothèque :
 * le worker fournit le HTML (récupéré via la sonde anti-SSRF), ce module l'analyse sans I/O.
 */

export interface PageAnalysis {
  title: string | null;
  description: string | null;
  h1Count: number;
  hasCanonical: boolean;
  hasForm: boolean;
  mixedContent: string[];
  legalNoticeUrl: string | null;
  privacyUrl: string | null;
  tagCount: number;
}

const LEGAL = /mentions[\s-]*l[ée]gales|legal[\s-]*notice|\/mentions/i;
const PRIVACY = /confidentialit[ée]|donn[ée]es[\s-]*personnelles|privacy|\/rgpd/i;

function findLink($: cheerio.CheerioAPI, base: URL, re: RegExp): string | null {
  for (const el of $("a[href]").toArray()) {
    const a = $(el);
    const href = a.attr("href") ?? "";
    if (re.test(a.text()) || re.test(href)) {
      try {
        const u = new URL(href, base);
        if (u.protocol === "https:" || u.protocol === "http:") return u.toString();
      } catch {
        /* lien invalide ignoré */
      }
    }
  }
  return null;
}

export function analyzePage(html: string, pageUrl: string): PageAnalysis {
  const $ = cheerio.load(html);
  const base = new URL(pageUrl);
  const mixed: string[] = [];
  if (base.protocol === "https:") {
    $("script[src], img[src], iframe[src], audio[src], video[src], source[src], link[rel=stylesheet][href]").each((_, el) => {
      const v = $(el).attr("src") ?? $(el).attr("href") ?? "";
      if (/^http:\/\//i.test(v)) mixed.push(v);
    });
  }
  return {
    title: $("title").first().text().trim() || null,
    description: $('meta[name="description"]').attr("content")?.trim() || null,
    h1Count: $("h1").length,
    hasCanonical: $('link[rel="canonical"]').length > 0,
    hasForm: $("form").length > 0,
    mixedContent: mixed,
    legalNoticeUrl: findLink($, base, LEGAL),
    privacyUrl: findLink($, base, PRIVACY),
    tagCount: $("*").length,
  };
}

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");

/** La page de mentions légales doit nommer l'hébergeur et son adresse. */
export function checkLegalNotice(html: string, hosting = { name: "Hetzner Online GmbH", city: "Gunzenhausen" }) {
  const text = norm(cheerio.load(html)("body").text());
  const problems: string[] = [];
  if (!text.includes(norm(hosting.name))) problems.push(`Hébergeur « ${hosting.name} » non mentionné`);
  if (!text.includes(norm(hosting.city))) problems.push(`Adresse de l'hébergeur (${hosting.city}) absente`);
  return { ok: problems.length === 0, problems };
}

/** Le mot-clé attendu (ex. nom du resto) est-il dans le texte visible ? Détecte une page blanche qui répond 200. */
export function containsKeyword(html: string, keyword: string): boolean {
  const $ = cheerio.load(html);
  $("script, style, noscript").remove();
  return norm($("body").text()).includes(norm(keyword));
}
