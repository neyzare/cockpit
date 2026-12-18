import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { requirePageUser } from "@/lib/dal/session";
import { SetupFlow } from "./setup-flow";

export const metadata: Metadata = { title: "Sécuriser le compte" };

/** Enrôlement obligatoire : TOTP + codes de secours, puis passkey. */
export default async function SetupPage() {
  await requirePageUser({ allowSetup: true });
  const session = await auth.api.getSession({ headers: await headers() });
  const passkeys = await auth.api.listPasskeys({ headers: await headers() });
  if (session?.user.twoFactorEnabled && passkeys.length > 0) redirect("/");
  return <SetupFlow totpEnabled={Boolean(session?.user.twoFactorEnabled)} />;
}
