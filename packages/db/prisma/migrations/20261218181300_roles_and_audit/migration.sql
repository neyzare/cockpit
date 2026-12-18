-- Droits des rôles applicatifs, journal d'audit en ajout seul, RLS sur les identifiants fournisseurs.
-- Les rôles sont créés hors migration (docker/postgres/init.sql en dev, README en production) :
-- chaque GRANT est conditionnel pour que la migration passe aussi sur une base sans ces rôles.

-- 1. AuditLog : aucune modification ni suppression, même par erreur de droits.
CREATE OR REPLACE FUNCTION audit_log_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AuditLog est en ajout seul (% interdit)', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_no_update_delete
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();

CREATE TRIGGER audit_log_no_truncate
  BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_append_only();

-- 2. RLS : le worker ne voit que les identifiants en lecture seule.
ALTER TABLE "ProviderCredential" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cockpit_web') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cockpit_web;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cockpit_web;
    REVOKE UPDATE, DELETE, TRUNCATE ON "AuditLog" FROM cockpit_web;
    CREATE POLICY web_all ON "ProviderCredential" TO cockpit_web USING (true) WITH CHECK (true);
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cockpit_worker') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cockpit_worker;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cockpit_worker;
    REVOKE UPDATE, DELETE, TRUNCATE ON "AuditLog" FROM cockpit_worker;
    -- Pas d'accès aux comptes, sessions et facteurs d'authentification
    REVOKE ALL ON "user", "session", "account", "verification", "passkey", "twoFactor", "rateLimit" FROM cockpit_worker;
    -- Le worker n'achète rien et n'écrit pas les identifiants
    REVOKE INSERT, UPDATE, DELETE ON "DomainOrder", "ProviderCredential" FROM cockpit_worker;
    GRANT UPDATE ("lastTestedAt", "lastTestOk") ON "ProviderCredential" TO cockpit_worker;
    CREATE POLICY worker_read_only ON "ProviderCredential" TO cockpit_worker USING ("usage" = 'READ');
  END IF;
END $$;
