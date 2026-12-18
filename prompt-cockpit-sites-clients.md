# Prompt — Cockpit : gestion des domaines, serveurs et santé des sites clients

> Colle ce prompt dans Claude Code à la racine d'un dossier vide.
> Outil **interne, mono-utilisateur** (toi seul, éventuellement un associé plus tard). Il pilote de l'argent réel (achat de domaines) et l'infrastructure de tes clients : la sécurité passe avant tout le reste.
> Versions vérifiées en décembre 2026 : Next.js 16.x (stable), Prisma ORM 7 (Prisma 8 est encore en release candidate), Better Auth, API OVHcloud (comptes de service OAuth2), API Coolify v1, API Hetzner Cloud, OWASP Top 10:2025.

---

## 0. Rôle et méthode de travail

Tu es un ingénieur full-stack senior spécialisé en sécurité applicative et en outillage d'infrastructure. Tu construis **Cockpit**, un back-office qui me permet de :

1. gérer mes clients (restaurants et petits indépendants) ;
2. rechercher, acheter et gérer des noms de domaine (OVHcloud) ;
3. créer, déployer et superviser les sites (Coolify sur VPS Hetzner) ;
4. voir en un coup d'œil la santé de tous les sites et serveurs, et être alerté.

Règles de travail :

- **Avant de coder**, produis : l'arborescence, le schéma Prisma complet, la liste des routes/Server Actions, le modèle de menace (STRIDE résumé) et le plan des phases. Attends ma validation.
- Lis la documentation **de la version installée** (`node_modules/next/dist/docs` si présent, sinon `nextjs.org/docs`) au lieu de te fier à ta mémoire.
- Avance **phase par phase** (section 12). Chaque phase se termine par : tests verts, `pnpm typecheck` et `pnpm lint` sans erreur, un court résumé de ce qui a été fait.
- Aucune action réelle sur OVH, Coolify ou Hetzner pendant le développement : tout passe par des **mocks (MSW)** ou le **mode dry-run**, sauf si je le demande explicitement.
- Jamais de secret en dur, dans les logs, dans un message d'erreur ou dans un commit.

---

## 0 bis. Décisions déjà prises (à respecter, ne pas remettre en question)

Ces choix viennent de mon analyse en amont. Applique-les tels quels ; si l'un d'eux te paraît bloquant, signale-le avant de coder au lieu de le changer.

### Accès et hébergement du cockpit
- **Accès uniquement via Tailscale.** L'interface n'écoute pas sur Internet : elle n'est joignable que depuis mon tailnet. Documenter en secours (désactivé par défaut) une liste blanche d'IP au niveau de Traefik.
- **Le cockpit tourne sur un serveur séparé** de celui qui héberge les sites clients : s'il y a une panne, l'outil de surveillance ne doit pas tomber en même temps que ce qu'il surveille.
- **Les sites clients sont sur un VPS « clients » dédié**, séparé de mes projets personnels (assistant OpenClaw, bot de trading, etc.). Le module Serveurs doit permettre d'étiqueter chaque serveur (`clients`, `perso`, `cockpit`) et **avertir si un site client est rattaché à un serveur qui n'est pas étiqueté `clients`**.

### Noms de domaine
- **Le titulaire du domaine est toujours le client** (sa société, son SIREN), jamais moi. Je suis contact technique. Si un client part, il récupère son domaine avec le code de transfert : c'est une promesse commerciale, l'outil doit la rendre simple.
- **Registrar : OVHcloud**, y compris pour les `.fr`. Ne pas utiliser l'API Registrar de Cloudflare pour l'achat : elle est en bêta et ne gère pas toutes les extensions (`extension_not_supported_via_api`).
- **Toujours afficher le prix de renouvellement** à côté du prix de création, et calculer le **coût sur 3 ans** : les prix d'appel de première année sont trompeurs.
- **Renouvellement automatique activé par défaut** sur chaque domaine acheté ; alerte rouge s'il est désactivé.
- **Construire dans cet ordre** : d'abord la lecture seule (synchro et tableau de bord), puis l'édition DNS, et **l'achat de domaines en tout dernier**.

### Emails des clients
- **Je n'héberge aucun serveur mail.** Si un client veut `contact@sondomaine.fr`, il passe par l'offre email d'OVHcloud, Zoho ou Google Workspace. Le module DNS propose des **modèles d'enregistrements** (MX, SPF, DKIM, DMARC) pour ces trois fournisseurs, et le check de santé vérifie que SPF et DMARC sont présents quand des MX sont configurés.

### Réutilisation de mes projets existants
- Le **worker** reprend mon projet **uptime monitor** (NestJS + Prisma) comme base pour les checks de disponibilité.
- Les **audits hebdomadaires** (en-têtes de sécurité, SEO, performances) réutilisent la logique de mon outil CLI **audit-vitrine** (TypeScript) : l'importer comme package du monorepo plutôt que de la réécrire.
- Les **alertes** peuvent partir vers mon **assistant WhatsApp (OpenClaw)** via le webhook signé HMAC.

### Versions et maintenance
- **Next.js 16.x stable** : Next.js publie désormais des mises à jour de sécurité planifiées chaque mois. Prévoir dans Renovate une règle qui ouvre immédiatement une PR pour les versions de sécurité de `next`, et ajouter dans le tableau de bord un encart « version de Next.js de chaque site client » pour repérer ceux à mettre à jour.
- **Prisma ORM 7 épinglé** (`prisma@7`, `@prisma/client@7`) dans `package.json` **et** dans les scripts/CI : `prisma@latest` installe la release candidate de Prisma 8.

### Ce que l'outil doit aussi me servir commercialement
- Le **rapport mensuel par client** (disponibilité, incidents, temps de réponse, score Lighthouse, échéances) est un argument de vente de mon abonnement de maintenance : il doit être propre, à mon nom, exportable en PDF et envoyable par email en un clic.
- La fiche client affiche le **revenu récurrent** (abonnement mensuel) et le **coût réel** (part du VPS + domaine) pour voir ma marge par client, et un total sur le tableau de bord.

### Obligations légales à vérifier sur chaque site
- Ajouter un check hebdomadaire qui vérifie que la page **Mentions légales** existe et mentionne l'**hébergeur** (Hetzner Online GmbH et son adresse), et qu'une **politique de confidentialité** est présente si le site a un formulaire.
- La fiche client garde une trace du **contrat de maintenance** : date de signature, durée d'engagement, clause de réversibilité, mention de sous-traitance RGPD si le site collecte des données.

---

## 1. Stack technique

| Couche | Choix | Remarque |
|---|---|---|
| Interface + API | **Next.js 16.x** (App Router, Server Components, Server Actions), TypeScript `strict` | Dernière version stable 16.x, Turbopack par défaut |
| UI | Tailwind CSS + **shadcn/ui** (Radix), Recharts pour les graphiques, lucide-react | Mode sombre, interface dense type console |
| Formulaires | React Hook Form + **Zod** (schémas partagés client/serveur) | |
| Base de données | **PostgreSQL 17** + **Prisma ORM 7** (épinglé à `^7`) | Ne pas utiliser `prisma@latest` (pointe vers la RC de Prisma 8) |
| Auth | **Better Auth** : passkeys (WebAuthn) + TOTP + codes de secours | Pas d'inscription publique |
| Tâches de fond | **Worker Node séparé** (NestJS, je réutilise mon projet uptime monitor) + **pg-boss** (file de jobs dans Postgres, pas de Redis) | Next.js ne fait pas tourner de cron |
| Emails | Resend + React Email | |
| Alertes push | ntfy (auto-hébergé) ou Telegram, + webhook générique (pour mon assistant WhatsApp) | |
| Gestionnaire de paquets | **pnpm** (workspace monorepo) | |
| Tests | Vitest, Testing Library, **MSW** (mocks API externes), Playwright (E2E) | |
| Observabilité | logs JSON structurés (pino), OpenTelemetry optionnel, Sentry (auto-hébergé ou SaaS) | |
| Déploiement | Docker multi-stage, Coolify, Traefik, VPS Hetzner | |

Structure monorepo :

```
cockpit/
  apps/
    web/          # Next.js — interface + Server Actions
    worker/       # NestJS — jobs planifiés (checks, sync, alertes)
  packages/
    db/           # schéma Prisma, client, migrations, seed
    core/         # logique métier pure + schémas Zod partagés
    integrations/ # clients OVH, Coolify, Hetzner, PageSpeed, RDAP (typés, testés)
    crypto/       # chiffrement des secrets (enveloppe AES-256-GCM)
    config/       # eslint, tsconfig, tailwind partagés
  docker/
  .github/workflows/
```

---

## 2. Modules fonctionnels

### 2.1 Tableau de bord (page d'accueil)
- Une **carte par site** avec un voyant vert / orange / rouge, le temps de réponse, le dernier incident et les jours restants avant expiration du domaine et du certificat.
- Bandeau des **incidents en cours** et des **échéances à 30 jours** (domaines, certificats, factures).
- Graphiques : disponibilité sur 30 jours, temps de réponse moyen, scores Lighthouse.
- Recherche globale (⌘K) : clients, domaines, sites.

### 2.2 Clients
- Fiche : raison sociale, SIRET, contact, adresse, notes, statut (`prospect`, `actif`, `suspendu`, `résilié`).
- Abonnement : formule, prix mensuel, date de début, engagement.
- Onglets : domaines, sites, incidents, historique (journal d'audit filtré).

### 2.3 Domaines (API OVHcloud)
- **Synchronisation** des domaines existants du compte (lecture seule en phase 1).
- **Recherche de disponibilité** et prix (création + renouvellement affichés côte à côte).
- **Achat** via le panier OVH (`POST /order/cart` → ajout du domaine → configuration du titulaire → validation). Règles obligatoires :
  - le **titulaire est toujours le client** (contact OVH créé avec ses infos), jamais moi ;
  - **dry-run d'abord**, puis écran de confirmation avec le prix TTC, la durée et le titulaire ;
  - **ré-authentification par passkey** juste avant la validation ;
  - **clé d'idempotence** pour qu'un double clic ne crée jamais deux commandes ;
  - **plafond de dépense** mensuel configurable : au-delà, l'achat est bloqué ;
  - commande enregistrée dans le journal d'audit avec son identifiant OVH.
- **Zone DNS** : lister, créer, modifier, supprimer des enregistrements (A, AAAA, CNAME, MX, TXT, CAA). Bouton « Pointer vers mon VPS » qui crée les enregistrements A/AAAA pour `@` et `www`. Chaque modification affiche un **diff avant/après** et demande confirmation. Rafraîchir la zone après modification.
- Renouvellement automatique (afficher l'état, alerter s'il est désactivé), DNSSEC, verrou de transfert, **code de transfert (AUTH)** affiché uniquement après ré-authentification.
- Date d'expiration : source OVH, recoupée avec **RDAP** pour les domaines hors OVH.

### 2.4 Sites (API Coolify)
- Synchronisation des applications existantes de Coolify.
- **Création d'un site** depuis mon dépôt modèle Next.js : choix du client, du domaine, du serveur ; création de l'application via l'API Coolify (domaines, redirection www/non-www, HTTPS forcé, health check), variables d'environnement, puis déploiement.
- Historique des déploiements (statut, durée, commit), bouton **Redéployer**, lien vers les logs Coolify.
- Variables d'environnement du site : affichées masquées, modifiables avec ré-authentification.

### 2.5 Serveurs (API Hetzner Cloud + Coolify)
- Liste des VPS : type, localisation, IP, état, CPU / RAM / disque (métriques Hetzner + ressources Coolify).
- Alertes : disque > 80 %, RAM > 90 % pendant 10 min, serveur injoignable.
- État des **sauvegardes** et des snapshots (date du dernier, alerte si > 48 h).
- Aucune action destructrice (suppression, rebuild) dans l'interface : lecture seule + redémarrage avec double confirmation.

### 2.6 Santé (exécuté par le worker)

| Vérification | Fréquence | Seuils |
|---|---|---|
| HTTP(S) disponible (code, temps de réponse) | 1 min | rouge si 2 échecs consécutifs depuis l'IP du worker |
| Mot-clé attendu présent dans la page (ex. nom du resto) | 5 min | détecte une page blanche ou une page d'erreur qui répond 200 |
| Certificat TLS (validité, émetteur, jours restants) | 6 h | orange < 21 j, rouge < 7 j |
| DNS : le domaine résout bien vers l'IP attendue | 15 min | rouge si différent |
| Expiration du domaine | 24 h | orange < 30 j, rouge < 7 j, rouge si renouvellement auto désactivé |
| En-têtes de sécurité (CSP, HSTS, X-Content-Type-Options, Referrer-Policy, Permissions-Policy) | 24 h | note A à F |
| Lighthouse / Core Web Vitals via **API PageSpeed Insights** | hebdo | orange < 90, rouge < 70 |
| Contenu mixte, redirection HTTP → HTTPS, www ↔ non-www | 24 h | |

- Un **incident** s'ouvre automatiquement quand un check passe au rouge, se ferme quand il repasse au vert, avec durée calculée.
- Anti-bruit : confirmation par un second essai, **pas plus d'une alerte par incident** + rappel après 1 h, fenêtres de maintenance par site.
- Stockage : résultats bruts 30 jours, puis agrégats horaires/journaliers (tâche de purge).

### 2.7 Alertes
- Canaux : email (Resend), push (ntfy ou Telegram), webhook signé HMAC (pour mon assistant WhatsApp).
- Règles par niveau : critique → push immédiat ; avertissement → récapitulatif quotidien à 8h (Europe/Paris).
- Rapport mensuel par client (disponibilité, incidents, performances) exportable en PDF, que je peux lui envoyer.

### 2.8 Journal d'audit
- Chaque action sensible est enregistrée : qui, quoi, quand, IP, user-agent, avant/après (sans secret), résultat.
- Table en **ajout seul** (aucune mise à jour ni suppression depuis l'application ; rôle Postgres dédié sans `UPDATE`/`DELETE` sur cette table).
- Page de consultation filtrable, export CSV.

### 2.9 Réglages
- Connexions aux fournisseurs (OVH, Coolify, Hetzner, PageSpeed, Resend, ntfy) : saisie des identifiants, **bouton « Tester la connexion »**, affichage des droits accordés.
- Plafond de dépense, seuils d'alerte, fenêtres de maintenance, fuseau horaire.
- Sécurité du compte : passkeys, TOTP, codes de secours, sessions actives (révocation).

---

## 3. Modèle de données (à affiner)

`User`, `Passkey`, `Session`, `TwoFactor` (gérés par Better Auth)
`Client`, `Subscription`
`Domain` (client, registrar, expiresAt, autoRenew, dnssec, transferLock, lastSyncAt)
`DnsRecord` (miroir de la zone, pour le diff)
`DomainOrder` (idempotencyKey unique, statut, montant, orderId OVH)
`Server` (provider, externalId, ip, type, location)
`Site` (client, domain, server, coolifyAppUuid, repo, branch, expectedIp, keyword)
`Deployment`
`Check` (site, type, config, intervalle, actif)
`CheckResult` (partitionné par mois ou purgé à 30 j)
`Incident` (site, check, severity, startedAt, resolvedAt, acknowledgedAt)
`AlertChannel`, `AlertRule`, `MaintenanceWindow`
`ProviderCredential` (provider, **ciphertext**, iv, authTag, keyVersion, scopes, lastTestedAt)
`AuditLog` (ajout seul)
`Setting`

Index sur toutes les clés étrangères et sur `(siteId, checkedAt)`. Identifiants en `cuid2` ou UUIDv7. Montants en centimes (`Int`).

---

## 4. Authentification et accès

- **Better Auth** avec les plugins **passkey** (méthode principale) et **twoFactor** (TOTP + codes de secours). Pas de connexion par mot de passe seul.
- **Aucune inscription publique** : le premier compte est créé par un script CLI (`pnpm cockpit:create-admin`) ; ensuite, liste blanche d'emails.
- Sessions : cookie `HttpOnly`, `Secure`, `SameSite=Strict`, préfixe `__Host-`, durée courte (8 h) avec expiration d'inactivité (30 min), révocation possible.
- **Ré-authentification récente (step-up)** exigée (moins de 5 minutes) pour : achat de domaine, modification DNS, affichage d'un code AUTH ou d'un secret, ajout/suppression de passkey, modification des identifiants fournisseurs, redémarrage serveur.
- Limitation de débit sur la connexion (par IP et par compte) et verrouillage progressif.
- **Accès réseau** : l'interface n'est joignable **que via Tailscale** (voir section 0 bis). Le conteneur `web` n'expose aucun port public ; seul le webhook entrant de Coolify, s'il est utilisé, passe par une route dédiée signée HMAC. L'authentification applicative reste obligatoire même derrière Tailscale.

---

## 5. Sécurité (référence : OWASP Top 10:2025)

### A01 – Contrôle d'accès
- **Ne jamais compter sur `proxy.ts` (ex-middleware) pour l'autorisation** : il sert uniquement aux en-têtes et redirections de confort.
- Créer une **Data Access Layer** (`server-only`) : chaque fonction qui lit ou écrit des données vérifie la session elle-même. Chaque Server Action commence par `const user = await requireUser()` puis valide ses entrées avec Zod.
- Les Server Actions sont des endpoints publics : aucune confiance dans les arguments, vérification systématique des droits sur la ressource ciblée.
- Utiliser `server-only` et l'API taint de React (`experimental_taintObjectReference` / `taintUniqueValue`) pour empêcher qu'un secret ou un objet `ProviderCredential` ne parte vers le client.

### A02 – Mauvaise configuration
- En-têtes : CSP stricte avec **nonce** générée dans `proxy.ts` (`script-src 'self' 'nonce-…' 'strict-dynamic'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`), HSTS (preload), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` restrictive, `Cross-Origin-Opener-Policy: same-origin`.
- `poweredByHeader: false`, pas de source maps publiques en production, pages d'erreur génériques.
- Configurer `serverActions.allowedOrigins` sur le domaine exact du cockpit.
- Variables d'environnement validées au démarrage avec Zod (`env.ts`) : l'application refuse de démarrer si une variable manque.

### A03 – Chaîne d'approvisionnement logicielle
- `pnpm` avec lockfile figé (`--frozen-lockfile` en CI), `minimumReleaseAge` (ne pas installer une version publiée depuis moins de quelques jours), scripts `postinstall` désactivés par défaut (`onlyBuiltDependencies` en liste blanche).
- **Renovate** pour les mises à jour, regroupées et testées ; `pnpm audit` + **OSV-Scanner** en CI ; génération d'un **SBOM** (CycloneDX) à chaque build.
- Actions GitHub épinglées par SHA, permissions minimales (`permissions: read-all` par défaut).
- Image Docker scannée (Trivy) ; image de base minimale, épinglée par digest.
- Surveiller les avis de sécurité Next.js (publication mensuelle planifiée) et appliquer les correctifs rapidement.

### A04 – Défaillances cryptographiques
- Identifiants fournisseurs **chiffrés en base** par chiffrement d'enveloppe : AES-256-GCM, une clé de données par secret, clé maîtresse hors base (variable d'environnement chargée depuis le gestionnaire de secrets de Coolify), `keyVersion` pour la **rotation**. Script de rotation fourni.
- TLS partout, y compris worker → base (ou réseau Docker interne isolé).

### A05 – Injection
- Uniquement l'API Prisma (pas de `$queryRawUnsafe`) ; requêtes brutes via `$queryRaw` balisé si nécessaire.
- Validation Zod de toutes les entrées, y compris les réponses des API externes (ne jamais faire confiance à une réponse OVH/Coolify non validée).
- Valeurs DNS validées strictement (format IP, nom d'hôte, longueur TXT) avant envoi.

### A06 – Conception non sécurisée
- **Principe du moindre privilège sur les fournisseurs** :
  - OVH : **compte de service OAuth2** dédié, avec une **politique IAM** limitée aux actions nécessaires (domaines, zones DNS, commande), et un second compte en lecture seule pour le worker.
  - Coolify : jeton d'API avec les seules permissions utiles (lecture pour le worker, déploiement pour l'interface).
  - Hetzner : jeton **lecture seule** pour le worker, jeton lecture/écriture séparé uniquement si une action le nécessite.
- Le worker n'a **jamais** de droit d'achat ni d'écriture DNS.
- Actions irréversibles : dry-run, diff, confirmation, step-up, idempotence, audit.

### A07 – Authentification
- Voir section 4. Passkeys résistants au phishing, TOTP en secours, codes de secours hachés.

### A08 – Intégrité des données et du logiciel
- Webhooks entrants (Coolify) vérifiés par signature HMAC et horodatage (rejet au-delà de 5 min).
- Webhooks sortants signés HMAC.

### A09 – Journalisation et alertes
- Logs structurés (pino) avec `requestId`, **masquage automatique** des secrets (liste de champs : `token`, `secret`, `authorization`, `password`, `code`…).
- Alertes de sécurité : connexion depuis un nouvel appareil, échecs répétés, achat, changement de secret fournisseur.

### A10 – Gestion des cas exceptionnels
- Erreurs typées (`Result<T, E>` ou classes d'erreur métier) dans `packages/integrations`.
- Timeouts explicites sur tous les appels externes, **retries avec backoff exponentiel et jitter** uniquement sur les opérations idempotentes, **circuit breaker** par fournisseur.
- Un fournisseur en panne ne fait pas tomber le tableau de bord : affichage de l'état « données en cache, dernière sync il y a X min ».
- Aucune pile d'appel ou détail interne renvoyé au client.

### SSRF (les checks appellent des URL)
- Les URL surveillées sont validées : uniquement `https://`, résolution DNS puis **refus des IP privées, de loopback, link-local et de métadonnées cloud** (`169.254.169.254`, etc.), pas de suivi de redirection vers ces plages.

---

## 6. Intégrations — exigences communes

Dans `packages/integrations`, un client par fournisseur (`ovh`, `coolify`, `hetzner`, `pagespeed`, `rdap`) :
- typé de bout en bout, réponses validées par Zod ;
- authentification gérée en interne (OVH : récupération et renouvellement du jeton OAuth2 via le flux *client credentials*) ;
- timeouts, retries, circuit breaker, limitation de débit côté client ;
- **mode dry-run** global (variable d'environnement) : les appels d'écriture sont journalisés et simulés ;
- tests unitaires avec **MSW** couvrant succès, erreurs 4xx/5xx, timeouts, réponses invalides.

---

## 7. Worker (NestJS + pg-boss)

- Jobs : `sync:ovh-domains` (1 h), `sync:coolify-apps` (15 min), `sync:hetzner-servers` (15 min), `check:*` (selon table section 2.6), `digest:daily` (8h Europe/Paris), `report:monthly` (1er du mois), `purge:check-results` (quotidien).
- Concurrence limitée par type de job, verrous pour éviter deux exécutions simultanées du même check.
- Endpoint `/health` (vivacité) et `/ready` (base joignable) pour Coolify.
- Le worker se surveille lui-même : si aucun check n'a tourné depuis 5 min, alerte (« heartbeat » envoyé à un service externe type healthchecks.io ou ntfy).

---

## 8. Interface

- Design sobre type console d'administration : sidebar, tables denses (TanStack Table : tri, filtres, pagination côté serveur), mode sombre par défaut.
- Server Components par défaut, `"use client"` seulement pour l'interactivité.
- États de chargement (`loading.tsx`, Suspense), états vides utiles, toasts de confirmation, pages `error.tsx` propres.
- Actions dangereuses : bouton rouge, modale de confirmation qui demande de **retaper le nom du domaine**, puis step-up passkey.
- Accessibilité WCAG 2.2 AA, navigation clavier complète.

---

## 9. Tests et qualité

- **Vitest** : logique métier (`packages/core`) et intégrations (MSW) — couverture ≥ 80 % sur `core`, `crypto` et `integrations`.
- Tests dédiés : chiffrement/déchiffrement/rotation, idempotence des commandes, plafond de dépense, refus des IP privées (SSRF), Server Action appelée sans session → refus.
- **Playwright** : connexion passkey (authentificateur virtuel WebAuthn), parcours « créer un client → acheter un domaine en dry-run → pointer le DNS → créer le site », affichage du tableau de bord.
- ESLint (règles strictes + `eslint-plugin-security`), Prettier, `tsc --noEmit`.
- CI GitHub Actions : install figée → lint → typecheck → tests → build → scan (OSV, Trivy) → SBOM.

---

## 10. Déploiement

- Dockerfiles multi-stage pour `web` (`output: "standalone"`) et `worker` ; images Node LTS minimales épinglées par digest ; **utilisateur non-root** ; système de fichiers en lecture seule quand possible ; `HEALTHCHECK`.
- Déployé sur Coolify, **sur un serveur distinct des sites clients** (le cockpit ne doit pas tomber en même temps que ce qu'il surveille).
- PostgreSQL avec **sauvegardes chiffrées automatiques** hors du serveur (S3 compatible), et un test de restauration documenté.
- Migrations Prisma appliquées au démarrage via une étape dédiée (`prisma migrate deploy`), jamais `db push` en production.
- `README.md` : installation locale (Docker Compose : Postgres + web + worker), variables d'environnement, création du premier admin, configuration des comptes de service OVH/Coolify/Hetzner avec les droits minimums, procédure de rotation de clé, procédure de restauration.
- `SECURITY.md` : modèle de menace, choix effectués, checklist avant mise en production.

---

## 11. Variables d'environnement (`.env.example`)

```
DATABASE_URL=
BETTER_AUTH_SECRET=
BETTER_AUTH_URL=
ADMIN_EMAIL_ALLOWLIST=
ENCRYPTION_MASTER_KEY=          # 32 octets en base64
ENCRYPTION_KEY_VERSION=1
DRY_RUN=true                    # true par défaut en dev
MONTHLY_SPEND_LIMIT_CENTS=10000
RESEND_API_KEY=
NTFY_URL=
NTFY_TOPIC=
ALERT_WEBHOOK_URL=
ALERT_WEBHOOK_SECRET=
PAGESPEED_API_KEY=
SENTRY_DSN=
```

Les identifiants OVH / Coolify / Hetzner ne sont **pas** dans l'environnement : ils sont saisis dans les réglages et stockés chiffrés en base.

---

## 12. Phases

1. **Fondations** : monorepo, Docker Compose, Prisma, Better Auth (passkey + TOTP + création admin CLI), layout, en-têtes de sécurité, DAL, journal d'audit, chiffrement des secrets, CI.
2. **Lecture seule** : connexions fournisseurs + test, synchronisation domaines / apps Coolify / serveurs, pages listes et fiches, clients.
3. **Santé** : worker, checks, incidents, tableau de bord, alertes, digest quotidien.
4. **DNS** : édition de zone avec diff, « pointer vers mon VPS », step-up.
5. **Sites** : création d'application Coolify depuis le modèle, déploiements, variables d'environnement.
6. **Achat de domaines** : recherche, dry-run, confirmation, plafond, idempotence, titulaire = client.
7. **Finitions** : rapport mensuel PDF par client, recherche ⌘K, fenêtres de maintenance, durcissement final, revue de sécurité complète (utilise un sous-agent de revue de sécurité indépendant), documentation.

---

## 13. Critères de fin

- [ ] Impossible d'accéder à une page ou d'appeler une Server Action sans session valide (test automatisé)
- [ ] Aucun secret visible dans le code client, les logs, les réponses réseau ou la base en clair
- [ ] Achat de domaine : dry-run, confirmation, step-up, idempotence, plafond et audit vérifiés par des tests
- [ ] Le worker n'a aucun identifiant avec droit d'écriture ou d'achat
- [ ] Les checks refusent les cibles en IP privée (SSRF)
- [ ] securityheaders.com : **A+** ; Mozilla Observatory : **A+**
- [ ] CI verte : lint, typecheck, tests, build, OSV-Scanner et Trivy sans vulnérabilité haute ou critique
- [ ] Une panne simulée d'OVH ou de Coolify n'empêche pas l'affichage du tableau de bord
- [ ] Sauvegarde Postgres restaurée avec succès au moins une fois (procédure documentée)
- [ ] Le cockpit n'est pas joignable depuis Internet, seulement via Tailscale
- [ ] Un site client rattaché à un serveur non étiqueté `clients` déclenche un avertissement
- [ ] Chaque domaine acheté a le client comme titulaire et le renouvellement automatique activé
- [ ] Le rapport mensuel PDF d'un client se génère et s'envoie en un clic
