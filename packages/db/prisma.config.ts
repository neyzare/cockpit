// Prisma 7 : l'URL de connexion est ici, pas dans schema.prisma.
// Les migrations tournent avec le rôle propriétaire (MIGRATE_DATABASE_URL), jamais avec le rôle applicatif.
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.MIGRATE_DATABASE_URL ?? process.env.DATABASE_URL ?? "" },
});
