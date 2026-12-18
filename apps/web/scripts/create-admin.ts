// pnpm cockpit:create-admin <email> : crée le premier compte (ou un compte de la liste blanche).
// Le mot de passe est demandé de façon masquée ; au premier login, l'activation du TOTP puis d'une passkey est imposée.
import { createInterface } from "node:readline/promises";
import { auth } from "../src/lib/auth";

const email = process.argv[2]?.toLowerCase();
if (!email) {
  console.error("Usage : pnpm cockpit:create-admin <email>");
  process.exit(1);
}

async function askHidden(question: string): Promise<string> {
  if (process.env.COCKPIT_ADMIN_PASSWORD) return process.env.COCKPIT_ADMIN_PASSWORD; // CI / tests E2E uniquement
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
  out._writeToOutput = (s: string) => out.output.write(s.includes(question) ? s : "*");
  const answer = await rl.question(question);
  rl.close();
  process.stdout.write("\n");
  return answer;
}

const password = await askHidden("Mot de passe (14 caractères minimum) : ");
if (password.length < 14) {
  console.error("Mot de passe trop court.");
  process.exit(1);
}

const ctx = await auth.$context;
if (await ctx.internalAdapter.findUserByEmail(email)) {
  console.error("Ce compte existe déjà.");
  process.exit(1);
}
const user = await ctx.internalAdapter.createUser({ email, name: email.split("@")[0] ?? "admin", emailVerified: true }, { method: "admin" });
await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: await ctx.password.hash(password) });
console.log(`Compte créé : ${email}. Connecte-toi, puis active le TOTP et ajoute une passkey.`);
process.exit(0);
