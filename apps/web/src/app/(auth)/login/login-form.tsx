"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

export function LoginForm() {
  const router = useRouter();
  const [step, setStep] = useState<"choose" | "totp">("choose");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [useBackup, setUseBackup] = useState(false);

  async function wrap(fn: () => Promise<void>) {
    setPending(true);
    setError(null);
    try {
      await fn();
    } finally {
      setPending(false);
    }
  }

  const passkey = () =>
    wrap(async () => {
      const r = await authClient.signIn.passkey();
      if (r.error) return setError("Connexion par passkey impossible.");
      router.replace("/");
    });

  const password = (form: HTMLFormElement) =>
    wrap(async () => {
      const data = new FormData(form);
      const r = await authClient.signIn.email({ email: String(data.get("email")), password: String(data.get("password")) });
      if (r.error) return setError("Identifiants invalides ou trop de tentatives.");
      // Le mot de passe seul ne suffit jamais : second facteur obligatoire, sinon enrôlement
      if ((r.data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) return setStep("totp");
      router.replace("/setup");
    });

  const totp = (form: HTMLFormElement) =>
    wrap(async () => {
      const code = String(new FormData(form).get("code")).replace(/\s/g, "");
      const r = useBackup ? await authClient.twoFactor.verifyBackupCode({ code }) : await authClient.twoFactor.verifyTotp({ code });
      if (r.error) return setError("Code invalide.");
      router.replace("/");
    });

  if (step === "totp") {
    return (
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void totp(e.currentTarget); }}>
        <Field label={useBackup ? "Code de secours" : "Code TOTP (application d'authentification)"} name="code" inputMode={useBackup ? "text" : "numeric"} autoComplete="one-time-code" autoFocus required />
        {error && <p role="alert" className="text-crit">{error}</p>}
        <Button type="submit" variant="primary" disabled={pending}>Valider</Button>
        <button type="button" className="text-left text-xs text-muted underline" onClick={() => setUseBackup(!useBackup)}>
          {useBackup ? "Utiliser le code TOTP" : "Utiliser un code de secours"}
        </button>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Button variant="primary" className="py-3 text-base" onClick={() => void passkey()} disabled={pending}>Se connecter avec une passkey</Button>
      <details className="rounded-xl border border-line/70 bg-panel/50 px-4 py-3">
        <summary className="cursor-pointer text-muted">Secours : mot de passe + TOTP</summary>
        <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void password(e.currentTarget); }}>
          <Field label="Email" name="email" type="email" autoComplete="username" required />
          <Field label="Mot de passe" name="password" type="password" autoComplete="current-password" required />
          <Button type="submit" disabled={pending}>Continuer</Button>
        </form>
      </details>
      {error && <p role="alert" className="text-crit">{error}</p>}
    </div>
  );
}
