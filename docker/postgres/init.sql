-- Exécuté une seule fois à la création du volume (dev). En production : voir README, section "Base de données".
CREATE ROLE cockpit_web LOGIN PASSWORD 'web_dev_password';
CREATE ROLE cockpit_worker LOGIN PASSWORD 'worker_dev_password';
GRANT CONNECT ON DATABASE cockpit TO cockpit_web, cockpit_worker;
GRANT USAGE ON SCHEMA public TO cockpit_web, cockpit_worker;

-- File de jobs pg-boss : schéma détenu par le worker, partagé avec web (qui enfile des jobs)
CREATE SCHEMA pgboss AUTHORIZATION cockpit_worker;
GRANT USAGE ON SCHEMA pgboss TO cockpit_web;
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_worker IN SCHEMA pgboss GRANT ALL ON TABLES TO cockpit_web;
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_worker IN SCHEMA pgboss GRANT ALL ON SEQUENCES TO cockpit_web;
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_worker IN SCHEMA pgboss GRANT EXECUTE ON FUNCTIONS TO cockpit_web;

-- Base de test (vitest)
CREATE DATABASE cockpit_test OWNER cockpit_owner;

-- Les tables créées par les migrations futures héritent des mêmes droits
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cockpit_web, cockpit_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO cockpit_web, cockpit_worker;
