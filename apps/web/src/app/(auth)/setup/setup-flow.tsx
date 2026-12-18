"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

export function SetupFlow({ totpEnabled }: { totpEnabled: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<"password" | "verify" | "codes" | "passkey">(totpEnabled ? "passkey" : "password");
  const [uri, setUri] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const secret = uri ? new URL(uri).searchParams.get("secret") : null;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="display text-gradient text-2xl">Sécuriser le compte</h1>
      <ol className="flex gap-2 text-[13px] text-muted [&>li]:rounded-full [&>li]:border [&>li]:border-line [&>li]:px-2.5 [&>li]:py-0.5">
        <li className={step === "password" || step === "verify" ? "text-fg" : ""}>1. TOTP</li>
        <li className={step === "codes" ? "text-fg" : ""}>2. Codes de secours</li>
        <li className={step === "passkey" ? "text-fg" : ""}>3. Passkey</li>
      </ol>

      {step === "password" && (
        <form className="flex flex-col gap-3" onSubmit={async (e) => {
          e.preventDefault();
          const r = await authClient.twoFactor.enable({ password: String(new FormData(e.currentTarget).get("password")) });
          if (r.error?.message === "STEP_UP_REQUIRED") return setError("Session de plus de 5 minutes : reconnecte-toi pour activer le TOTP.");
          if (r.error || !r.data || r.data.method !== "totp") return setError("Mot de passe invalide.");
          setUri(r.data.totpURI);
          setCodes(r.data.backupCodes);
          setStep("verify");
          setError(null);
        }}>
          <Field label="Confirme ton mot de passe" name="password" type="password" autoComplete="current-password" required />
          <Button type="submit" variant="primary">Générer la clé TOTP</Button>
        </form>
      )}

      {step === "verify" && (
        <form className="flex flex-col gap-3" onSubmit={async (e) => {
          e.preventDefault();
          const r = await authClient.twoFactor.verifyTotp({ code: String(new FormData(e.currentTarget).get("code")).replace(/\s/g, "") });
          if (r.error) return setError("Code invalide.");
          setStep("codes");
          setError(null);
        }}>
          <p>Ajoute cette clé dans ton application d&apos;authentification (saisie manuelle) :</p>
          <code className="break-all rounded bg-panel-2 p-2 font-mono text-base tracking-wider">{secret}</code>
          <a className="text-xs text-accent underline" href={uri}>Ouvrir dans l&apos;application (otpauth://)</a>
          <Field label="Code à 6 chiffres" name="code" inputMode="numeric" autoComplete="one-time-code" required />
          <Button type="submit" variant="primary">Vérifier</Button>
        </form>
      )}

      {step === "codes" && (
        <div className="flex flex-col gap-3">
          <p>Codes de secours (usage unique). Range-les hors ligne : ils ne seront plus affichés.</p>
          <ul className="grid grid-cols-2 gap-1 rounded bg-panel-2 p-3 font-mono">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
          <Button variant="primary" onClick={() => setStep("passkey")}>Je les ai rangés</Button>
        </div>
      )}

      {step === "passkey" && (
        <div className="flex flex-col gap-3">
          <p>Dernière étape : enregistre une passkey (méthode de connexion principale).</p>
          <Button variant="primary" onClick={async () => {
            const r = await authClient.passkey.addPasskey({ name: "Passkey principale" });
            if (r?.error) return setError(r.error.message === "STEP_UP_REQUIRED" ? "Session de plus de 5 minutes : déconnecte-toi et reconnecte-toi (mot de passe + TOTP) pour enregistrer la passkey." : "Enregistrement de la passkey impossible.");
            router.replace("/");
            router.refresh();
          }}>Enregistrer une passkey</Button>
        </div>
      )}

      {error && <p role="alert" className="text-crit">{error}</p>}
    </div>
  );
}
