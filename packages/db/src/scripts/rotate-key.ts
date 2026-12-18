// Rotation de la clé maîtresse :
// 1. générer une nouvelle clé :  openssl rand -base64 32
// 2. ENCRYPTION_PREVIOUS_KEYS="<ancienne version>:<ancienne clé>", ENCRYPTION_MASTER_KEY=<nouvelle>, ENCRYPTION_KEY_VERSION=<n+1>
// 3. pnpm cockpit:rotate-key   (avec le rôle web : seul rôle autorisé à écrire les identifiants)
// 4. retirer ENCRYPTION_PREVIOUS_KEYS et redéployer web + worker
import { createPrisma } from "../index.ts";
import { rotateCredentials } from "../credentials.ts";

const db = createPrisma();
const n = await rotateCredentials(db);
console.log(`${n} identifiant(s) re-chiffré(s) avec la clé courante.`);
await db.$disconnect();
