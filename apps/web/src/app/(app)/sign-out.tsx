"use client";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

export function SignOut() {
  const router = useRouter();
  return <button className="shrink-0 rounded-md px-1.5 py-0.5 text-muted hover:bg-tint/[0.06] hover:text-fg" onClick={async () => { await authClient.signOut(); router.replace("/login"); }}>Sortir</button>;
}
