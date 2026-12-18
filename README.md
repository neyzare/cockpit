# Cockpit

Outil interne de gestion des sites clients : clients, domaines OVH, sites Coolify, serveurs Hetzner,
surveillance de santé, alertes et rapports mensuels PDF. Accessible **uniquement via Tailscale**.

- `apps/web` : Next.js 16 (App Router, Server Actions), Better Auth (passkey + TOTP).
- `apps/worker` : NestJS + pg-boss (synchros, checks, alertes, digest, rapports, purge).
- `packages/` : `core` (logique pure), `integrations` (clients OVH / Coolify / Hetzner / PageSpeed / RDAP / GitHub / notifications),
  `db` (Prisma 7, audit, identifiants chiffrés), `crypto` (enveloppe AES-256-GCM), `audit-vitrine`, `config`.

Le plan d'origine, le modèle de menace et les choix faits sont dans [PLAN.md](PLAN.md).

## Développement

Prérequis : Node 24, pnpm 11, Docker.

```sh
cp .env.example .env            # puis remplir (voir commentaires) ; DRY_RUN=true
docker compose up -d postgres   # Postgres 17 sur 127.0.0.1:5433 + rôles (docker/postgres/init.sql)
pnpm install
pnpm db:deploy                  # migrations (rôle propriétaire)
pnpm cockpit:create-admin toi@example.fr   # doit figurer dans ADMIN_EMAIL_ALLOWLIST
pnpm dev                        # web sur http://localhost:3100, worker sur :4001
```

À la première connexion (mot de passe), l'app impose l'enrôlement : TOTP, codes de secours, puis passkey.
Ensuite la passkey suffit ; mot de passe + TOTP reste le secours.

En dev, `BETTER_AUTH_URL=http://localhost:3100` (port fixe : Next ne se rabat pas sur un autre port si 3100 est pris, il échoue).
Les passkeys sont liées au nom d'hôte de `BETTER_AUTH_URL` : `localhost` en dev, le nom `ts.net` en production.
Changer ce nom invalide toutes les passkeys (il reste le secours mot de passe + TOTP).

### Vérifications

```sh
pnpm lint && pnpm typecheck && pnpm test   # unitaires + intégration (base cockpit_test)
pnpm --filter @cockpit/web build && pnpm test:e2e   # Playwright : passkey virtuelle, achat et DNS en dry-run contre un faux OVH local
```

## Mode dry-run

Tant que `DRY_RUN=true`, **aucune écriture** ne part vers OVH, Coolify ou Hetzner : les clients d'intégration
journalisent l'appel et renvoient une réponse simulée (badge « dry-run » dans l'interface). Les lectures, elles,
sont réelles si des identifiants sont configurés. Le worker est **toujours** en dry-run, quelle que soit la variable.

## Identifiants fournisseurs

Saisis dans **Réglages > Connexions**, chiffrés en base (jamais dans `.env`), deux jeux par fournisseur :

| Usage | Utilisé par | Droits à donner au jeton |
|---|---|---|
| Lecture | worker (la RLS Postgres l'empêche de voir les autres) | OVH : `GET /domain/*`, `GET /order/catalog/*` ; Hetzner : jeton *Read* ; Coolify : jeton `read` |
| Écriture | interface, après passkey | OVH : + zones DNS, commande, contacts ; Hetzner : *Read & Write* ; Coolify : `write`, `deploy` |

Autres : PageSpeed (clé API), GitHub (jeton *fine-grained*, `Contents: read` sur les dépôts des sites),
canaux d'alerte (Resend, ntfy, Telegram, webhook signé HMAC).

Seuils d'alerte (TLS, domaine, Lighthouse, disque, RAM, sauvegarde, nombre d'échecs avant alerte) : **Réglages > Seuils**,
pris en compte dès le check suivant.

Suivi des erreurs : définir `SENTRY_DSN` (web et worker). Seul le serveur envoie, sans cookies, en-têtes, corps de requête
ni email (filtre `scrubErrorEvent`). Sans DSN, rien n'est envoyé.

RAM et disque des serveurs : Hetzner ne les fournit pas. Installer `node_exporter` sur chaque serveur, à l'écoute
sur son IP Tailscale uniquement, et renseigner l'URL (`http://100.x.y.z:9100/metrics`) sur la fiche du serveur.

## Production

### Réseau : Tailscale uniquement

Sur le serveur `cockpit`, aucun port public : le pare-feu Hetzner ne laisse entrer que Tailscale (UDP 41641) et SSH si besoin.

```sh
docker compose --profile app up -d --build      # web écoute sur 127.0.0.1:3000
tailscale serve --bg --https=443 http://127.0.0.1:3000
```

L'app est alors servie sur `https://cockpit.<tailnet>.ts.net` (certificat géré par Tailscale) : c'est la valeur de
`BETTER_AUTH_URL` et `APP_URL`. HSTS est envoyé sans `preload` (domaine `ts.net` non maîtrisé).

### Base de données

Trois rôles. À exécuter une fois en superutilisateur (mots de passe générés, stockés hors dépôt) :

```sql
CREATE ROLE cockpit_owner LOGIN PASSWORD '...';
CREATE DATABASE cockpit OWNER cockpit_owner;
\c cockpit
CREATE ROLE cockpit_web LOGIN PASSWORD '...';
CREATE ROLE cockpit_worker LOGIN PASSWORD '...';
GRANT CONNECT ON DATABASE cockpit TO cockpit_web, cockpit_worker;
GRANT USAGE ON SCHEMA public TO cockpit_web, cockpit_worker;
CREATE SCHEMA pgboss AUTHORIZATION cockpit_worker;
GRANT USAGE ON SCHEMA pgboss TO cockpit_web;
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_worker IN SCHEMA pgboss GRANT ALL ON TABLES TO cockpit_web;
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_worker IN SCHEMA pgboss GRANT ALL ON SEQUENCES TO cockpit_web;
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_worker IN SCHEMA pgboss GRANT EXECUTE ON FUNCTIONS TO cockpit_web;
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cockpit_web, cockpit_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO cockpit_web, cockpit_worker;
```

Puis `MIGRATE_DATABASE_URL=... pnpm db:deploy`. Les migrations appliquent les droits fins : journal d'audit
en ajout seul (triggers, même pour le propriétaire), RLS sur les identifiants, worker sans accès aux tables d'authentification.

### Sauvegardes et restauration

- Snapshot Hetzner quotidien du serveur `cockpit` (activer les sauvegardes Hetzner).
- Dump logique quotidien, chiffré, hors serveur :
  `pg_dump -Fc -U cockpit_owner cockpit | age -r <clé publique> > cockpit-$(date +%F).dump.age`
- Restauration : `age -d -i clé.txt cockpit-AAAA-MM-JJ.dump.age | pg_restore -U cockpit_owner -d cockpit --clean --if-exists`,
  puis redémarrer web et worker. Sans `ENCRYPTION_MASTER_KEY` (à conserver dans le gestionnaire de mots de passe), les
  identifiants fournisseurs restaurés sont illisibles : il faudra les ressaisir.
- Tester la restauration une fois par trimestre sur une base jetable.

### Rotation de la clé de chiffrement

1. Générer une nouvelle clé : `openssl rand -base64 32`.
2. Déployer avec `ENCRYPTION_PREVIOUS_KEYS="<ancienne version>:<ancienne clé>"`, `ENCRYPTION_MASTER_KEY=<nouvelle>`, `ENCRYPTION_KEY_VERSION=<n+1>`.
3. `pnpm cockpit:rotate-key` (re-chiffre toutes les clés de données, sans toucher aux secrets eux-mêmes).
4. Retirer `ENCRYPTION_PREVIOUS_KEYS` et redéployer.

### Passer en réel

1. Configurer les identifiants lecture, vérifier les synchros (tableau de bord : bandeau « données en cache » absent).
2. Tester une commande de domaine et une modification DNS en dry-run.
3. Passer `DRY_RUN=false` sur le web uniquement, redéployer.
