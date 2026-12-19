// Production (service migrate) : crée ou met à jour les rôles applicatifs, puis prisma migrate deploy prend le relais.
// Rejoué à chaque déploiement : une base neuve, une init ratée ou un mot de passe changé dans l'environnement se réparent seuls.
import pg from "pg";

const roles = { cockpit_web: process.env.WEB_DB_PASSWORD, cockpit_worker: process.env.WORKER_DB_PASSWORD };
for (const [role, pw] of Object.entries(roles)) {
  if (!pw || pw.length < 32) throw new Error(`Mot de passe de ${role} manquant ou trop court (32 caractères minimum)`);
}

const db = new pg.Client({ connectionString: process.env.MIGRATE_DATABASE_URL });
await db.connect();
try {
  for (const [role, pw] of Object.entries(roles)) {
    const { rowCount } = await db.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
    await db.query(`${rowCount ? "ALTER" : "CREATE"} ROLE ${role} LOGIN PASSWORD ${db.escapeLiteral(pw)}`);
  }
  // Même SQL que docker/postgres/init.sh (dev et CI). Les droits fins par table sont dans les migrations.
  await db.query(`
    GRANT CONNECT ON DATABASE cockpit TO cockpit_web, cockpit_worker;
    GRANT USAGE ON SCHEMA public TO cockpit_web, cockpit_worker;
    CREATE SCHEMA IF NOT EXISTS pgboss AUTHORIZATION cockpit_worker;
    GRANT USAGE ON SCHEMA pgboss TO cockpit_web;
    ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_worker IN SCHEMA pgboss GRANT ALL ON TABLES TO cockpit_web;
    ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_worker IN SCHEMA pgboss GRANT ALL ON SEQUENCES TO cockpit_web;
    ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_worker IN SCHEMA pgboss GRANT EXECUTE ON FUNCTIONS TO cockpit_web;
    ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cockpit_web, cockpit_worker;
    ALTER DEFAULT PRIVILEGES FOR ROLE cockpit_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO cockpit_web, cockpit_worker;
  `);
  console.log("Rôles cockpit_web et cockpit_worker à jour.");
} finally {
  await db.end();
}
