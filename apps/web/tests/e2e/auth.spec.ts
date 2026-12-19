import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { E2E_EMAIL, E2E_PASSWORD } from "./global-setup";
import { E2E_DOMAIN, E2E_ZONE, OVH_MOCK_PORT } from "./ovh-mock";

function totp(secret: string, at = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret.replace(/=+$/, "")].map((c) => alphabet.indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = (h.at(-1) ?? 0) & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

async function virtualAuthenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
}

test("sans session : redirection vers /login, en-têtes de sécurité présents", async ({ page }) => {
  const res = await page.goto("/clients");
  await expect(page).toHaveURL(/\/login$/);
  const headers = res?.headers() ?? {};
  expect(headers["content-security-policy"]).toMatch(/script-src 'self' 'nonce-/);
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-powered-by"]).toBeUndefined();
});

test("mauvais mot de passe : message générique", async ({ page }) => {
  await page.goto("/login");
  await page.getByText("Secours : mot de passe + TOTP").click();
  await page.getByLabel("Email").fill(E2E_EMAIL);
  await page.getByLabel("Mot de passe").fill("faux-mot-de-passe");
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page.getByText("Identifiants invalides ou trop de tentatives.")).toBeVisible();
});

// Parcours complet sur une même page (l'authentificateur virtuel est attaché à la page).
test.describe.serial("parcours authentifié (dry-run)", () => {
  let page: Page;
  test.beforeAll(async ({ browser }) => {
    page = await (await browser.newContext()).newPage();
    await virtualAuthenticator(page);
  });
  test.afterAll(() => page.context().close());

  test("enrôlement TOTP + passkey, puis connexion par passkey seule", async () => {
    await page.goto("/login");
    await page.getByText("Secours : mot de passe + TOTP").click();
    await page.getByLabel("Email").fill(E2E_EMAIL);
    await page.getByLabel("Mot de passe").fill(E2E_PASSWORD);
    await page.getByRole("button", { name: "Continuer" }).click();
    await expect(page).toHaveURL(/\/setup$/);

    await page.getByLabel("Confirme ton mot de passe").fill(E2E_PASSWORD);
    await page.getByRole("button", { name: "Générer la clé TOTP" }).click();
    const secret = (await page.locator("code").textContent())?.trim() ?? "";
    expect(secret).toMatch(/^[A-Z2-7]+=*$/);
    await page.getByLabel("Code à 6 chiffres").fill(totp(secret));
    await page.getByRole("button", { name: "Vérifier" }).click();
    await page.getByRole("button", { name: "Je les ai rangés" }).click();
    await page.getByRole("button", { name: "Enregistrer une passkey" }).click();
    await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
    await expect(page.getByText("dry-run", { exact: false }).first()).toBeVisible();

    // nouvelle session : la passkey suffit (et sert de step-up récent pour la suite)
    await page.context().clearCookies();
    await page.goto("/login");
    await page.getByRole("button", { name: "Se connecter avec une passkey" }).click();
    await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();

    for (const [path, title] of [["/clients", "Clients"], ["/domains", "Domaines"], ["/sites", "Sites"], ["/servers", "Serveurs"], ["/audit", "Journal d'audit"]] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    }
  });

  test("achat de domaine en dry-run : prix réels du panier, client titulaire, aucun paiement", async () => {
    await page.goto("/domains/search");
    await page.getByLabel("Nom de domaine").fill(E2E_DOMAIN);
    await page.getByRole("button", { name: "Vérifier" }).click();
    await expect(page.getByText("disponible", { exact: true })).toBeVisible();
    await expect(page.getByText("32,37")).toBeVisible(); // 8,39 € + 2 x 11,99 € sur 3 ans

    await page.getByRole("button", { name: "Préparer la commande" }).click();
    await expect(page.getByRole("heading", { name: "Récapitulatif avant paiement" })).toBeVisible();
    await expect(page.locator("dd", { hasText: "Bistrot E2E SARL" })).toBeVisible(); // titulaire = le client
    await expect(page.getByText("Mode dry-run : aucune commande ne sera passée chez OVH.")).toBeVisible();

    await page.getByRole("button", { name: `Acheter ${E2E_DOMAIN}` }).click();
    const confirm = page.getByRole("dialog").getByRole("button", { name: "Confirmer" });
    await expect(confirm).toBeDisabled(); // tant que le nom n'est pas retapé
    await page.locator("#danger-confirm").fill(E2E_DOMAIN);
    await confirm.click();
    await expect(page.getByText("Commande passée (OVH dry-run)")).toBeVisible();

    // le domaine n'a pas été ajouté au cockpit (rien n'a été acheté)
    await page.goto("/domains");
    await expect(page.getByText(E2E_DOMAIN)).toHaveCount(0);
  });

  test("modification DNS en dry-run : aperçu du diff, nom retapé, rien n'est envoyé", async () => {
    await page.goto(`/domains/${E2E_ZONE}`);
    await expect(page.getByText("Zone DNS (2 enregistrements)")).toBeVisible();
    await page.getByLabel("Sous-domaine (vide = @)").fill("www");
    await page.getByLabel("Valeur", { exact: true }).fill("203.0.113.10");
    await page.getByRole("button", { name: "Ajouter", exact: true }).click();
    await page.getByRole("button", { name: "Prévisualiser le diff" }).click();
    await expect(page.getByRole("heading", { name: "Diff avant / après" })).toBeVisible();

    await page.getByRole("button", { name: "Appliquer 1 modification(s)" }).click();
    await page.locator("#danger-confirm").fill(E2E_ZONE);
    await page.getByRole("dialog").getByRole("button", { name: "Confirmer" }).click();
    await expect(page.getByText("Simulé (dry-run) : rien n'a été envoyé à OVH.")).toBeVisible();
  });

  test("domaine d'un autre registrar : ajouté à la main, DNS non éditables", async () => {
    await page.goto("/domains");
    await page.getByLabel("Nom de domaine").fill("Exemple-Ionos.fr");
    await page.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(page.getByText("Domaine ajouté.")).toBeVisible();
    await expect(page.getByRole("row", { name: /exemple-ionos\.fr.*OTHER/ })).toBeVisible();
    await page.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(page.getByText("Ce domaine est déjà géré.")).toBeVisible();
    await page.goto("/domains/exemple-ionos.fr");
    await expect(page.getByText("Zone DNS gérée hors OVH")).toBeVisible();
  });

  test("seuils d'alerte : incohérence refusée, valeur valide enregistrée", async () => {
    await page.goto("/settings?tab=thresholds");
    const warn = page.getByLabel("Certificat TLS : avertissement (jours restants)");
    await warn.fill("5"); // sous le seuil critique (7)
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText("Doit dépasser le seuil critique")).toBeVisible();
    await warn.fill("30");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText("Seuils enregistrés.")).toBeVisible();
    await page.reload();
    await expect(warn).toHaveValue("30");
  });

  test("aucune écriture n'a atteint OVH pendant les parcours", async () => {
    const calls = (await (await fetch(`http://127.0.0.1:${OVH_MOCK_PORT}/__calls`)).json()) as string[];
    expect(calls).toContain("GET /1.0/order/cart/cart-e2e/domain");
    expect(calls).toContain(`GET /1.0/domain/zone/${E2E_ZONE}/record`);
    const writes = calls.filter((c) => /checkout|me\/contact|\/record$|\/refresh$/.test(c) && !c.startsWith("GET"));
    expect(writes).toEqual([]);
  });
});
