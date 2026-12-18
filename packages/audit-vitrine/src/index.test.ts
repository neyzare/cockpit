import { describe, expect, it } from "vitest";
import { analyzePage, checkLegalNotice, containsKeyword } from "./index.ts";

const home = `<html><head><title>Chez Paul</title><meta name="description" content="Bistrot"></head>
<body><h1>Chez Paul</h1><img src="http://cdn.x/a.png"><form action="/contact"></form>
<footer><a href="/mentions-legales">Mentions légales</a><a href="/confidentialite">Politique de confidentialité</a></footer>
<script>var x = "Chez Paul"</script></body></html>`;

describe("audit-vitrine", () => {
  it("analyse la page d'accueil", () => {
    const a = analyzePage(home, "https://chezpaul.fr/");
    expect(a).toMatchObject({ title: "Chez Paul", description: "Bistrot", h1Count: 1, hasForm: true, mixedContent: ["http://cdn.x/a.png"] });
    expect(a.legalNoticeUrl).toBe("https://chezpaul.fr/mentions-legales");
    expect(a.privacyUrl).toBe("https://chezpaul.fr/confidentialite");
  });

  it("vérifie l'hébergeur dans les mentions légales", () => {
    expect(checkLegalNotice("<body>Hébergeur : Hetzner Online GmbH, Industriestr. 25, 91710 Gunzenhausen</body>").ok).toBe(true);
    expect(checkLegalNotice("<body>Hébergé par OVH</body>").problems).toHaveLength(2);
  });

  it("mot-clé visible uniquement (pas dans les scripts)", () => {
    expect(containsKeyword("<body><p>Bienvenue chez PAUL</p></body>", "chez paul")).toBe(true);
    expect(containsKeyword('<body><script>"Chez Paul"</script></body>', "Chez Paul")).toBe(false);
  });
});
