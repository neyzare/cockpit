#!/bin/sh
# Exécuté une seule fois, à la création du volume. Mots de passe lus dans l'environnement (jamais dans le dépôt).
set -eu
: "${WEB_DB_PASSWORD:?WEB_DB_PASSWORD manquant}"
: "${WORKER_DB_PASSWORD:?WORKER_DB_PASSWORD manquant}"

psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -v web_pw="$WEB_DB_PASSWORD" -v worker_pw="$WORKER_DB_PASSWORD" -v create_test="${CREATE_TEST_DB:-false}" <<'SQL'
CREATE ROLE cockpit_web LOGIN PASSWORD :'web_pw';
CREATE ROLE cockpit_worker LOGIN PASSWORD :'worker_pw';
GRANT CONNECT ON DATABASE cockpit TO cockpit_web, cockpit_worker;
GRANT USAGE ON SCHEMA public TO cockpit_web, cockpit_worker;

-- File de jobs pg-boss : schéma détenu par le worker, partagé avec web (qui enfile des jobs)
CREATE SCHEMA pgboss AUTHORIZATION cockpit_worker;
GRANT USAGE ON SCHEMA pgboss TO cockpit_web;
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_worker IN SCHEMA pgboss GRANT ALL ON TABLES TO cockpit_web;
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_worker IN SCHEMA pgboss GRANT ALL ON SEQUENCES TO cockpit_web;
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_worker IN SCHEMA pgboss GRANT EXECUTE ON FUNCTIONS TO cockpit_web;

-- Les tables créées par les migrations héritent des mêmes droits
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cockpit_web, cockpit_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO cockpit_web, cockpit_worker;

-- Base de test (vitest), dev uniquement
SELECT 'CREATE DATABASE cockpit_test OWNER cockpit_owner' WHERE :'create_test' = 'true' \gexec
SQL
