"use client";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

export function SignOut() {
  const router = useRouter();
  return <button className="text-left underline" onClick={async () => { await authClient.signOut(); router.replace("/login"); }}>Se déconnecter</button>;
}
