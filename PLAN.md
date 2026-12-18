# Cockpit - Plan avant code (étape 0)

> Livrable demandé par la section 0 du prompt : arborescence, schéma Prisma, routes et Server Actions, modèle de menace, plan des phases.
> **Aucune ligne de code applicatif n'est écrite tant que ce plan n'est pas validé.**
> Les points à trancher sont regroupés en section 7.

---

## 1. Arborescence

```
cockpit/
  package.json                  # scripts racine : dev, build, lint, typecheck, test, cockpit:create-admin
  pnpm-workspace.yaml           # + onlyBuiltDependencies, minimumReleaseAge
  .npmrc
  renovate.json                 # règle "next security" : PR immédiate, le reste groupé hebdo
  docker-compose.yml            # dev : postgres 17 + web + worker (+ mailpit)
  .env.example
  README.md
  SECURITY.md

  apps/
    web/                        # Next.js 16.x
      next.config.ts            # poweredByHeader:false, output:"standalone", serverActions.allowedOrigins
      src/
        proxy.ts                # nonce CSP + en-têtes de sécurité, redirections de confort. AUCUNE autorisation ici
        env.ts                  # validation Zod des variables, crash au démarrage si manquante
        lib/
          auth.ts               # instance Better Auth (passkey, twoFactor)
          auth-client.ts
          dal/                  # server-only : chaque fonction appelle requireUser()
            session.ts          # requireUser(), requireRecentAuth(5 min)
            clients.ts
            domains.ts
            sites.ts
            servers.ts
            incidents.ts
            audit.ts
            credentials.ts      # déchiffre + taintUniqueValue, ne sort jamais du serveur
          logger.ts             # pino + masquage des champs sensibles
        actions/                # Server Actions, une par fichier de module (voir section 3)
        app/
          (auth)/login/
          (app)/
            layout.tsx          # sidebar, ⌘K
            page.tsx            # tableau de bord
            clients/ domains/ sites/ servers/ incidents/ audit/ settings/
          api/
            auth/[...all]/route.ts
            health/route.ts
            audit/export/route.ts
            reports/[clientId]/[month]/route.ts
        components/
          ui/                   # shadcn
          danger-confirm.tsx    # retaper le nom + step-up passkey
          dns-diff.tsx
      tests/e2e/                # Playwright (authentificateur WebAuthn virtuel)

    worker/                     # NestJS, base = projet uptime monitor
      src/
        main.ts                 # /health, /ready
        jobs/
          sync-ovh-domains.ts
          sync-coolify-apps.ts
          sync-hetzner-servers.ts
          checks/               # http, keyword, tls, dns, domain-expiry, headers, lighthouse,
                                # redirects, legal-notice, email-dns, next-version
          incidents.ts          # ouverture / fermeture / anti-bruit
          alerts.ts             # envoi immédiat + digest 8h Europe/Paris
          report-monthly.ts
          purge-check-results.ts
          heartbeat.ts
        scheduler.ts            # pg-boss : schedule(), singletonKey par check

  packages/
    db/
      prisma/schema.prisma
      prisma/migrations/
      prisma/sql/               # GRANT/REVOKE des rôles Postgres, trigger anti-UPDATE/DELETE sur AuditLog
      prisma.config.ts          # Prisma 7 : URL de connexion ici, plus dans le schéma
      src/client.ts             # PrismaClient + @prisma/adapter-pg
      src/seed.ts
    core/                       # logique pure, 0 I/O
      src/
        schemas/                # Zod partagés (client, dns, domaine, site...)
        dns/validate.ts         # IP, hostname, longueur TXT, CAA
        dns/diff.ts
        dns/email-templates.ts  # MX/SPF/DKIM/DMARC pour OVH, Zoho, Google Workspace
        pricing.ts              # coût sur 3 ans, marge par client
        spend-limit.ts
        health/thresholds.ts    # tableau 2.6 en données
        ssrf.ts                 # refus IP privées / loopback / link-local / métadonnées
    integrations/
      src/
        http.ts                 # fetch + timeout + retry (idempotent seulement) + jitter + circuit breaker + rate limit
        dry-run.ts
        ovh/ coolify/ hetzner/ pagespeed/ rdap/ github/
      test/                     # MSW : succès, 4xx, 5xx, timeout, réponse invalide
    crypto/
      src/envelope.ts           # AES-256-GCM, DEK par secret, KEK = ENCRYPTION_MASTER_KEY
      src/rotate.ts             # script de rotation keyVersion n -> n+1
    audit-vitrine/              # import de ton CLI existant (git subtree ou copie), exposé en lib
    config/                     # eslint (+ plugin security), tsconfig, tailwind

  docker/
    web.Dockerfile
    worker.Dockerfile
  .github/workflows/
    ci.yml                      # install figée -> lint -> typecheck -> test -> build -> OSV -> Trivy -> SBOM
```

---

## 2. Schéma Prisma

Prisma 7 : générateur `prisma-client` (sortie explicite), URL dans `prisma.config.ts`, driver adapter `@prisma/adapter-pg`. Versions épinglées `prisma@7` / `@prisma/client@7` partout, y compris en CI.

Les modèles Better Auth ci-dessous suivent le schéma attendu par les plugins `passkey` et `twoFactor` ; à la phase 1 je les régénère avec `@better-auth/cli generate` et **la version générée fait foi**.

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated"
}

datasource db {
  provider = "postgresql"
}

// ───────────── Better Auth ─────────────

model User {
  id               String      @id
  name             String
  email            String      @unique
  emailVerified    Boolean     @default(false)
  image            String?
  twoFactorEnabled Boolean     @default(false)
  createdAt        DateTime    @default(now())
  updatedAt        DateTime    @updatedAt
  sessions         Session[]
  accounts         Account[]
  passkeys         Passkey[]
  twoFactors       TwoFactor[]

  @@map("user")
}

model Session {
  id        String   @id
  token     String   @unique
  expiresAt DateTime
  ipAddress String?
  userAgent String?
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([userId])
  @@map("session")
}

model Account {
  id                    String    @id
  accountId             String
  providerId            String
  userId                String
  user                  User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  accessToken           String?
  refreshToken          String?
  idToken               String?
  accessTokenExpiresAt  DateTime?
  refreshTokenExpiresAt DateTime?
  scope                 String?
  password              String?
  createdAt             DateTime  @default(now())
  updatedAt             DateTime  @updatedAt

  @@index([userId])
  @@map("account")
}

model Verification {
  id         String   @id
  identifier String
  value      String
  expiresAt  DateTime
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  @@index([identifier])
  @@map("verification")
}

model Passkey {
  id           String   @id
  name         String?
  publicKey    String
  credentialID String   @unique
  counter      Int
  deviceType   String
  backedUp     Boolean
  transports   String?
  aaguid       String?
  userId       String
  user         User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  createdAt    DateTime @default(now())

  @@index([userId])
  @@map("passkey")
}

model TwoFactor {
  id          String @id
  secret      String // chiffré par Better Auth
  backupCodes String // hachés
  userId      String
  user        User   @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@map("two_factor")
}

// ───────────── Métier ─────────────

enum ClientStatus {
  PROSPECT
  ACTIVE
  SUSPENDED
  TERMINATED
}

enum EmailProvider {
  NONE
  OVH
  ZOHO
  GOOGLE
}

model Client {
  id            String        @id @default(uuid(7))
  legalName     String
  siren         String        @unique @db.Char(9)
  siret         String?       @db.Char(14)
  contactName   String
  contactEmail  String
  contactPhone  String?
  addressLine   String
  postalCode    String
  city          String
  country       String        @default("FR") @db.Char(2)
  notes         String?
  status        ClientStatus  @default(PROSPECT)
  emailProvider EmailProvider @default(NONE)
  ovhContactId  String?       // contact titulaire côté OVH (le client, jamais moi)
  createdAt     DateTime      @default(now())
  updatedAt     DateTime      @updatedAt

  subscription  Subscription?
  domains       Domain[]
  sites         Site[]
  orders        DomainOrder[]
  reports       MonthlyReport[]
}

model Subscription {
  id                   String    @id @default(uuid(7))
  clientId             String    @unique
  client               Client    @relation(fields: [clientId], references: [id], onDelete: Restrict)
  plan                 String
  monthlyPriceCents    Int
  startedAt            DateTime
  endedAt              DateTime?
  // contrat de maintenance
  contractSignedAt     DateTime?
  commitmentMonths     Int       @default(12)
  reversibilityClause  Boolean   @default(true)
  gdprProcessorAddendum Boolean  @default(false) // sous-traitance RGPD si collecte de données
  createdAt            DateTime  @default(now())
  updatedAt            DateTime  @updatedAt
}

enum ServerRole {
  CLIENTS
  PERSO
  COCKPIT
}

model Server {
  id                String     @id @default(uuid(7))
  provider          String     @default("hetzner")
  externalId        String
  name              String
  role              ServerRole?            // null = non étiqueté -> avertissement
  ipv4              String?
  ipv6              String?
  serverType        String
  location          String
  status            String
  monthlyCostCents  Int        @default(0)
  coolifyServerUuid String?    @unique
  backupsEnabled    Boolean    @default(false)
  lastBackupAt      DateTime?
  lastSnapshotAt    DateTime?
  lastSyncAt        DateTime?
  createdAt         DateTime   @default(now())
  updatedAt         DateTime   @updatedAt

  sites             Site[]
  metrics           ServerMetric[]
  incidents         Incident[]

  @@unique([provider, externalId])
}

model ServerMetric {
  id         BigInt   @id @default(autoincrement())
  serverId   String
  server     Server   @relation(fields: [serverId], references: [id], onDelete: Cascade)
  cpuPct     Float?
  ramPct     Float?
  diskPct    Float?
  measuredAt DateTime @default(now())

  @@index([serverId, measuredAt])
}

enum Registrar {
  OVH
  OTHER
}

model Domain {
  id               String      @id @default(uuid(7))
  name             String      @unique
  clientId         String?
  client           Client?     @relation(fields: [clientId], references: [id], onDelete: Restrict)
  registrar        Registrar
  ownerContactId   String?     // permet de vérifier titulaire = client
  expiresAt        DateTime?
  autoRenew        Boolean     @default(true)
  dnssec           Boolean     @default(false)
  transferLock     Boolean     @default(true)
  renewPriceCents  Int?        // TTC, pour la marge et le coût 3 ans
  lastSyncAt       DateTime?
  rdapCheckedAt    DateTime?
  createdAt        DateTime    @default(now())
  updatedAt        DateTime    @updatedAt

  records          DnsRecord[]
  sites            Site[]

  @@index([clientId])
  @@index([expiresAt])
}

enum DnsRecordType {
  A
  AAAA
  CNAME
  MX
  TXT
  CAA
  NS
  SRV
}

model DnsRecord {
  id         String        @id @default(uuid(7))
  domainId   String
  domain     Domain        @relation(fields: [domainId], references: [id], onDelete: Cascade)
  externalId BigInt        // id OVH de l'enregistrement
  subdomain  String        @default("")
  type       DnsRecordType
  target     String
  ttl        Int?
  syncedAt   DateTime      @default(now())

  @@unique([domainId, externalId])
  @@index([domainId])
}

enum DomainOrderStatus {
  DRAFT        // dry-run fait, prix figé
  SUBMITTED    // validé côté OVH
  PAID
  FAILED
  CANCELLED
}

model DomainOrder {
  id                 String            @id @default(uuid(7))
  idempotencyKey     String            @unique
  domainName         String
  clientId           String
  client             Client            @relation(fields: [clientId], references: [id], onDelete: Restrict)
  durationYears      Int               @default(1)
  priceCents         Int               // TTC création
  renewPriceCents    Int               // TTC renouvellement
  status             DomainOrderStatus @default(DRAFT)
  dryRun             Boolean
  ovhCartId          String?
  ovhOrderId         String?
  error              String?
  createdById        String
  createdAt          DateTime          @default(now())
  submittedAt        DateTime?

  @@index([clientId])
  @@index([status, submittedAt]) // calcul du plafond mensuel
}

enum HealthStatus {
  OK
  WARN
  CRIT
  UNKNOWN
}

model Site {
  id             String       @id @default(uuid(7))
  name           String
  clientId       String
  client         Client       @relation(fields: [clientId], references: [id], onDelete: Restrict)
  domainId       String
  domain         Domain       @relation(fields: [domainId], references: [id], onDelete: Restrict)
  serverId       String
  server         Server       @relation(fields: [serverId], references: [id], onDelete: Restrict)
  coolifyAppUuid String?      @unique
  repoUrl        String?
  branch         String       @default("main")
  expectedIpv4   String?
  expectedIpv6   String?
  keyword        String?      // mot-clé attendu dans la page
  hasContactForm Boolean      @default(false)
  nextVersion    String?
  status         HealthStatus @default(UNKNOWN)
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  deployments    Deployment[]
  checks         Check[]
  incidents      Incident[]
  maintenance    MaintenanceWindow[]

  @@index([clientId])
  @@index([domainId])
  @@index([serverId])
}

enum DeploymentStatus {
  QUEUED
  IN_PROGRESS
  FINISHED
  FAILED
  CANCELLED
}

model Deployment {
  id           String           @id @default(uuid(7))
  siteId       String
  site         Site             @relation(fields: [siteId], references: [id], onDelete: Cascade)
  coolifyUuid  String           @unique
  status       DeploymentStatus
  commitSha    String?
  startedAt    DateTime?
  finishedAt   DateTime?

  @@index([siteId, startedAt])
}

enum CheckType {
  HTTP
  KEYWORD
  TLS
  DNS
  DOMAIN_EXPIRY
  SECURITY_HEADERS
  LIGHTHOUSE
  REDIRECTS
  LEGAL_NOTICE
  EMAIL_DNS
  NEXT_VERSION
}

model Check {
  id                  String       @id @default(uuid(7))
  siteId              String
  site                Site         @relation(fields: [siteId], references: [id], onDelete: Cascade)
  type                CheckType
  config              Json         @default("{}")
  intervalSeconds     Int
  enabled             Boolean      @default(true)
  status              HealthStatus @default(UNKNOWN)
  consecutiveFailures Int          @default(0)
  lastRunAt           DateTime?

  results             CheckResult[]
  aggregates          CheckAggregate[]
  incidents           Incident[]

  @@unique([siteId, type])
}

model CheckResult {
  id        BigInt       @id @default(autoincrement())
  checkId   String
  check     Check        @relation(fields: [checkId], references: [id], onDelete: Cascade)
  siteId    String       // dénormalisé pour l'index demandé
  status    HealthStatus
  latencyMs Int?
  details   Json?
  checkedAt DateTime     @default(now())

  @@index([siteId, checkedAt])
  @@index([checkId, checkedAt])
}

enum AggregatePeriod {
  HOUR
  DAY
}

model CheckAggregate {
  id           BigInt          @id @default(autoincrement())
  checkId      String
  check        Check           @relation(fields: [checkId], references: [id], onDelete: Cascade)
  period       AggregatePeriod
  bucketStart  DateTime
  okCount      Int
  totalCount   Int
  avgLatencyMs Int?
  p95LatencyMs Int?

  @@unique([checkId, period, bucketStart])
}

enum Severity {
  WARNING
  CRITICAL
}

model Incident {
  id             String    @id @default(uuid(7))
  siteId         String?
  site           Site?     @relation(fields: [siteId], references: [id], onDelete: Cascade)
  serverId       String?
  server         Server?   @relation(fields: [serverId], references: [id], onDelete: Cascade)
  checkId        String?
  check          Check?    @relation(fields: [checkId], references: [id], onDelete: SetNull)
  kind           String    // ex. "http_down", "disk_80", "backup_48h"
  severity       Severity
  title          String
  startedAt      DateTime  @default(now())
  resolvedAt     DateTime?
  acknowledgedAt DateTime?
  notifiedAt     DateTime? // une seule alerte par incident
  remindedAt     DateTime? // rappel à +1 h

  @@index([siteId, startedAt])
  @@index([serverId])
  @@index([checkId])
  @@index([resolvedAt])
}

enum AlertChannelType {
  EMAIL
  NTFY
  TELEGRAM
  WEBHOOK
}

enum AlertMode {
  IMMEDIATE
  DIGEST
}

model AlertChannel {
  id           String           @id @default(uuid(7))
  type         AlertChannelType
  name         String
  config       Json             // données non secrètes (adresse, topic, URL)
  credentialId String?          // secret éventuel (token Telegram, clé HMAC) -> ProviderCredential
  credential   ProviderCredential? @relation(fields: [credentialId], references: [id], onDelete: SetNull)
  enabled      Boolean          @default(true)
  rules        AlertRule[]

  @@index([credentialId])
}

model AlertRule {
  id        String       @id @default(uuid(7))
  severity  Severity
  mode      AlertMode
  channelId String
  channel   AlertChannel @relation(fields: [channelId], references: [id], onDelete: Cascade)

  @@unique([severity, channelId])
  @@index([channelId])
}

model MaintenanceWindow {
  id       String   @id @default(uuid(7))
  siteId   String?  // null = tous les sites
  site     Site?    @relation(fields: [siteId], references: [id], onDelete: Cascade)
  startsAt DateTime
  endsAt   DateTime
  reason   String?

  @@index([siteId, startsAt])
}

enum CredentialUsage {
  READ   // worker
  WRITE  // interface
}

model ProviderCredential {
  id           String          @id @default(uuid(7))
  provider     String          // ovh | coolify | hetzner | pagespeed | resend | ntfy | telegram | github | webhook
  usage        CredentialUsage
  label        String
  // enveloppe : secret chiffré par une DEK, DEK chiffrée par la clé maîtresse
  ciphertext   Bytes
  iv           Bytes
  authTag      Bytes
  wrappedDek   Bytes
  dekIv        Bytes
  dekAuthTag   Bytes
  keyVersion   Int
  scopes       String[]
  lastTestedAt DateTime?
  lastTestOk   Boolean?
  createdAt    DateTime        @default(now())
  updatedAt    DateTime        @updatedAt

  alertChannels AlertChannel[]

  @@unique([provider, usage])
}

enum AuditResult {
  SUCCESS
  FAILURE
  DENIED
}

model AuditLog {
  id         BigInt      @id @default(autoincrement())
  at         DateTime    @default(now())
  actorId    String?     // null = worker / système
  action     String      // ex. "domain.order.submit", "dns.apply"
  targetType String?
  targetId   String?
  ip         String?
  userAgent  String?
  before     Json?       // sans secret (masquage appliqué avant écriture)
  after      Json?
  result     AuditResult
  requestId  String?

  @@index([at])
  @@index([action, at])
  @@index([targetType, targetId])
}

model MonthlyReport {
  id       String    @id @default(uuid(7))
  clientId String
  client   Client    @relation(fields: [clientId], references: [id], onDelete: Cascade)
  month    DateTime  @db.Date // 1er du mois
  summary  Json      // chiffres figés du mois (le PDF est régénéré à la demande)
  sentAt   DateTime?
  sentTo   String?

  @@unique([clientId, month])
}

model Setting {
  key       String   @id
  value     Json
  updatedAt DateTime @updatedAt
}
```

**Rôles Postgres** (fichier SQL appliqué après les migrations) :

| Rôle | Utilisé par | Droits |
|---|---|---|
| `cockpit_owner` | `prisma migrate deploy` uniquement | propriétaire du schéma |
| `cockpit_web` | apps/web | CRUD sauf `AuditLog` : `INSERT, SELECT` seulement |
| `cockpit_worker` | apps/worker | idem, sans accès à `ProviderCredential` en écriture ni à `DomainOrder` |

En plus des `REVOKE`, un trigger `BEFORE UPDATE OR DELETE ON "AuditLog"` lève une erreur, ce qui protège aussi contre une erreur de grant.

---

## 3. Routes, Server Actions et jobs

### Pages (`apps/web/src/app/(app)`)

| Route | Contenu |
|---|---|
| `/` | Tableau de bord : cartes sites, incidents en cours, échéances 30 j, graphiques, total MRR / coûts / marge, encart versions Next.js |
| `/clients`, `/clients/new`, `/clients/[id]?tab=` | Liste, création, fiche (domaines, sites, incidents, historique, contrat, marge) |
| `/clients/[id]/reports` | Rapports mensuels, aperçu, envoi |
| `/domains` | Liste + état renouvellement auto, expiration, avertissement titulaire ≠ client |
| `/domains/search` | Disponibilité, prix création / renouvellement / coût 3 ans |
| `/domains/[name]` | Zone DNS + diff, modèles email, DNSSEC, verrou, code AUTH |
| `/domains/orders` | Historique des commandes |
| `/sites`, `/sites/new`, `/sites/[id]` | Liste, création Coolify, fiche (checks, déploiements, variables) |
| `/servers`, `/servers/[id]` | VPS, métriques, sauvegardes, étiquette, avertissement « site client hors serveur `clients` » |
| `/incidents` | Ouverts / résolus, acquittement |
| `/audit` | Journal filtrable, export CSV |
| `/settings/providers` `/alerts` `/maintenance` `/limits` `/security` | Réglages section 2.9 |
| `/login` | Passkey, TOTP en secours |

### Route Handlers

| Route | Rôle | Protection |
|---|---|---|
| `/api/auth/[...all]` | Better Auth | rate limit Better Auth |
| `/api/health` | vivacité pour Coolify, aucune donnée | publique sur le tailnet |
| `/api/audit/export` | CSV | `requireUser()` |
| `/api/reports/[clientId]/[month]` | PDF | `requireUser()` |

Pas de webhook entrant Coolify : voir question 3.

### Server Actions

Légende : **S** = step-up < 5 min, **A** = journal d'audit, **D** = respecte `DRY_RUN`. Toutes commencent par `requireUser()` puis `schema.parse(input)`.

| Module | Action | S | A | D |
|---|---|---|---|---|
| clients | `createClient`, `updateClient`, `setClientStatus`, `upsertSubscription` | | A | |
| domains | `requestDomainSync` (enfile le job) | | | |
| domains | `searchDomain` | | | |
| domains | `prepareDomainOrder` (panier OVH + prix, statut `DRAFT`) | | A | D |
| domains | `confirmDomainOrder(orderId, idempotencyKey)` : plafond, titulaire = client, autoRenew on | S | A | D |
| domains | `setAutoRenew`, `setTransferLock`, `setDnssec` | S | A | D |
| domains | `revealAuthCode` | S | A | |
| domains | `linkDomainToClient` | | A | |
| dns | `previewDnsChange` (retourne le diff, n'écrit rien) | | | |
| dns | `applyDnsChange(diffHash)` : refuse si la zone a changé depuis l'aperçu | S | A | D |
| dns | `previewPointToServer`, `previewEmailTemplate` | | | |
| sites | `createSite` (app Coolify + domaines + env + déploiement) | | A | D |
| sites | `redeploySite` | | A | D |
| sites | `revealSiteEnv`, `updateSiteEnv` | S | A | D |
| sites | `updateSiteMonitoring` (mot-clé, IP attendue, formulaire) | | A | |
| servers | `setServerRole` | | A | |
| servers | `rebootServer` (double confirmation) | S | A | D |
| incidents | `acknowledgeIncident` | | A | |
| settings | `saveProviderCredential` | S | A | |
| settings | `testProviderConnection` | | A | |
| settings | `setSpendLimit`, `setThresholds` | S | A | |
| settings | `saveAlertChannel`, `testAlertChannel`, `saveMaintenanceWindow` | | A | |
| security | `addPasskey`, `removePasskey`, `regenerateBackupCodes` | S | A | |
| security | `revokeSession` | | A | |
| reports | `sendMonthlyReport` | | A | |

### Jobs du worker (pg-boss)

| Job | Fréquence | Identifiants utilisés |
|---|---|---|
| `sync:ovh-domains` | 1 h | OVH READ |
| `sync:coolify-apps` | 15 min (+ toutes les 30 s pendant un déploiement en cours) | Coolify READ |
| `sync:hetzner-servers` | 15 min | Hetzner READ |
| `check:http` / `keyword` | 1 min / 5 min | aucun |
| `check:tls` | 6 h | aucun |
| `check:dns` | 15 min | aucun |
| `check:domain-expiry` | 24 h | OVH READ + RDAP |
| `check:headers`, `redirects`, `email-dns` | 24 h | aucun |
| `check:lighthouse`, `legal-notice`, `next-version` | hebdo | PageSpeed, GitHub READ |
| `check:server-resources`, `check:backups` | 5 min / 6 h | Hetzner READ, Coolify READ |
| `digest:daily` | 8h Europe/Paris | Resend |
| `report:monthly` | 1er du mois | aucun (génère, n'envoie pas sans clic) |
| `purge:check-results` | quotidien | agrège puis supprime > 30 j |
| `heartbeat` | 1 min | ntfy / healthchecks.io |

---

## 4. Modèle de menace (STRIDE résumé)

**Actifs** : identifiants fournisseurs (OVH = argent + DNS de tous les clients), clé maîtresse, sessions, intégrité des zones DNS, journal d'audit, données clients (RGPD).

**Frontières** : navigateur ↔ web (tailnet), web ↔ Postgres, worker ↔ Postgres, web/worker ↔ API tierces, worker ↔ sites clients (Internet).

| Menace | Scénario | Contre-mesures |
|---|---|---|
| **S** usurpation | Vol de session ou phishing du login | Passkeys (anti-phishing), cookie `__Host-` `SameSite=Strict`, sessions 8 h / 30 min d'inactivité, accès Tailscale only, alerte nouvel appareil |
| **S** | Faux webhook entrant | Aucun webhook entrant (polling) |
| **T** altération | Server Action appelée directement avec des arguments forgés | DAL + `requireUser()` + Zod dans chaque action, contrôle de la ressource ciblée, `allowedOrigins` |
| **T** | Modification DNS non voulue (double clic, zone modifiée entre-temps) | Diff + hash de zone, confirmation, step-up, idempotence |
| **T** | Réponse API tierce malformée ou piégée | Validation Zod de toutes les réponses |
| **R** répudiation | « Ce n'est pas moi qui ai acheté ce domaine » | AuditLog en ajout seul (grants + trigger), id commande OVH, IP, user-agent, requestId |
| **I** divulgation | Secret envoyé au client ou dans les logs | `server-only`, taint API, masquage pino, secrets chiffrés en enveloppe, codes AUTH et variables d'env révélés seulement après step-up |
| **I** | SSRF via une URL surveillée | `https://` seulement, résolution DNS puis refus des plages privées / loopback / link-local / métadonnées, redirections revalidées à chaque saut |
| **I** | Fuite de la base ou d'une sauvegarde | Sauvegardes chiffrées, secrets illisibles sans la clé maîtresse (stockée hors base) |
| **D** déni de service | Panne OVH / Coolify / Hetzner | Timeouts, circuit breaker, données en cache affichées avec l'âge de la dernière sync |
| **D** | Le serveur clients tombe et emporte le monitoring | Cockpit sur un serveur distinct + heartbeat externe |
| **D** | Brute force login | Rate limit IP + compte, verrouillage progressif |
| **E** élévation | Worker compromis | Jetons lecture seule, aucun droit d'achat ni d'écriture DNS, rôle Postgres restreint |
| **E** | Dépendance npm malveillante | Lockfile figé, `minimumReleaseAge`, scripts d'install en liste blanche, OSV, Trivy, SBOM, Actions épinglées par SHA |
| **E** | Achat au-delà du budget | Plafond mensuel vérifié en transaction avant `checkout`, step-up, dry-run par défaut |

---

## 5. Phases

Chaque phase se termine par : tests verts, `pnpm typecheck` et `pnpm lint` propres, résumé court.

| # | Phase | Livrables | Tests clés |
|---|---|---|---|
| 1 | **Fondations** | monorepo pnpm, Docker Compose, Prisma 7 + rôles SQL, Better Auth (passkey + TOTP) + `pnpm cockpit:create-admin`, `proxy.ts` (CSP nonce + en-têtes), `env.ts`, DAL, AuditLog, `packages/crypto`, layout, CI complète, Renovate | chiffrement / déchiffrement / rotation, action sans session -> refus, UPDATE sur AuditLog -> erreur, en-têtes présents |
| 2 | **Lecture seule** | clients OVH / Coolify / Hetzner / RDAP + MSW, réglages fournisseurs + « Tester », syncs, pages listes et fiches, clients + abonnement + contrat, étiquettes serveurs + avertissement, marge | MSW (succès, 4xx, 5xx, timeout, invalide), titulaire ≠ client détecté |
| 3 | **Santé** | worker NestJS (repris de l'uptime monitor), tous les checks, incidents, anti-bruit, alertes, digest, tableau de bord, heartbeat, purge + agrégats | SSRF, seuils, ouverture / fermeture d'incident, une seule alerte + rappel, fenêtre de maintenance |
| 4 | **DNS** | édition de zone, diff, « Pointer vers mon VPS », modèles email, step-up | validation des valeurs, diff, zone changée entre aperçu et application -> refus |
| 5 | **Sites** | création d'app Coolify depuis le modèle, déploiements, redéploiement, variables d'env | dry-run, révélation sans step-up -> refus |
| 6 | **Achat de domaines** | recherche, coût 3 ans, panier OVH, dry-run, confirmation, step-up, idempotence, plafond, titulaire = client, autoRenew | double soumission -> une commande, plafond dépassé -> refus, E2E Playwright en dry-run |
| 7 | **Finitions** | rapport mensuel PDF + envoi, ⌘K, fenêtres de maintenance, durcissement, revue de sécurité par sous-agent indépendant, README + SECURITY.md, test de restauration | checklist section 13 du prompt |

---

## 6. Choix simplificateurs (assumés)

- **Pas de partitionnement** de `CheckResult` : agrégation horaire / journalière puis purge à 30 j. Suffisant pour quelques dizaines de sites ; partitionner si la table dépasse quelques dizaines de millions de lignes.
- **PDF via `@react-pdf/renderer`** plutôt que Chromium headless : image Docker plus légère.
- **OpenTelemetry** non branché au départ (prévu optionnel par le prompt) ; pino + Sentry suffisent.
- **Polling** des déploiements Coolify au lieu d'un webhook entrant (voir question 3).

---

## 7. Points à valider avant de coder

1. **HTTPS sur le tailnet et passkeys.** WebAuthn et les cookies `__Host-` exigent HTTPS, et une passkey est liée au nom d'hôte (RP ID) : le changer plus tard invalide toutes les passkeys. Je propose `tailscale serve` sur `cockpit.<tailnet>.ts.net` (certificat géré par Tailscale). Alternative : un sous-domaine à toi pointant vers l'IP Tailscale, certificat via challenge DNS-01. Lequel ?
2. **Critère « securityheaders.com A+ / Observatory A+ ».** Ces services ne peuvent pas joindre un hôte accessible seulement via Tailscale. Je propose de remplacer par un test automatisé des en-têtes + le scanner MDN HTTP Observatory lancé en local contre l'instance. De même, **HSTS preload** n'a de sens que sur un domaine que tu possèdes : HSTS sans preload si on reste sur `ts.net`.
3. **Webhook entrant Coolify.** Le cockpit n'étant pas exposé, je propose de ne pas en faire et de suivre les déploiements par polling. OK ?
4. **RAM des serveurs.** L'API Hetzner Cloud fournit CPU, disque et réseau, pas la RAM. L'alerte « RAM > 90 % » dépend donc des métriques Coolify (Sentinel activé sur le serveur clients), à confirmer sur la doc de l'API Coolify v1 en phase 2.
5. **Version de Next.js de chaque site.** Proposition : lire `pnpm-lock.yaml` des dépôts via l'API GitHub avec un jeton *fine-grained* en lecture seule (sites issus de ton modèle). Alternative : exposer la version dans chaque site, ce qui divulgue une info utile à un attaquant. GitHub OK ?
6. **Projets existants.** Où sont `uptime monitor` et `audit-vitrine` (chemin local ou dépôt) ? Quelle version de Prisma utilise l'uptime monitor ? S'il est en dessous de 7, je le migre pour partager `packages/db`.
7. **Instance Coolify.** Je suppose une seule instance Coolify, installée sur le serveur `cockpit`, qui déploie à distance sur le serveur `clients`. C'est bien ça ?

## 8. Décisions prises (choix par défaut, à corriger si besoin)

1. **Tailscale serve** sur `cockpit.<tailnet>.ts.net`, certificat Tailscale. HSTS sans preload.
2. **En-têtes de sécurité** : test automatisé (E2E + check `SECURITY_HEADERS` sur les sites clients, notation A+ à F) à la place de securityheaders.com.
3. **Pas de webhook Coolify** : déploiements suivis par polling toutes les 15 min.
4. **RAM et disque** : `node_exporter` sur chaque serveur, joint via le tailnet (URL sur la fiche serveur) ; CPU via l'API Hetzner.
5. **Version de Next.js** : lue dans les lockfiles via l'API GitHub (jeton fine-grained en lecture).
6. **Projets existants** : `audit-vitrine` repris dans `packages/audit-vitrine` ; le projet NestJS `monitoring` a servi de modèle au worker (même pile NestJS 12 + Prisma 7 + adapter-pg).
7. **Une seule instance Coolify**, sur le serveur cockpit.

## 9. État

Fait : toutes les phases du plan (fondations, lecture seule, santé, DNS, sites, achat, finitions), en dry-run.
Ajouts après coup : seuils d'alerte réglables (Réglages > Seuils), Sentry côté serveur (optionnel, sans données personnelles),
E2E des parcours d'achat, de DNS et des seuils contre un faux OVH local.

Écarts assumés par rapport au plan :
- Composants d'interface maison (Tailwind) au lieu de shadcn/TanStack Table : moins de dépendances, tableaux simples.
- Les paquets internes sont livrés en TypeScript et exécutés nativement par Node 24 (`erasableSyntaxOnly`), d'où une image worker plus lourde.
- Files pg-boss nommées `sync/...`, `check/...` (pg-boss refuse les deux-points).

Non vérifié :
- Aucun appel réel à OVH, Coolify, Hetzner, PageSpeed ou GitHub (consigne) : les formats de réponse viennent de la documentation et sont testés avec MSW.
- Image Docker web : non construite (disque Docker Desktop plein) ; l'image worker a été construite et testée (non-root, lecture seule, `/ready`).
- CI GitHub : jamais exécutée (pas de dépôt distant).
