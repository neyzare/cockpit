"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { providerSecretSchemas, type Provider } from "@cockpit/core/providers";
import { saveProviderCredential, testProviderConnection } from "@/actions/settings";
import { ActionMessage, useAction } from "@/components/use-action";
import { Button, Field, fmtDate } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

const SECRET_FIELDS = /secret|token|key|password/i;
const HINTS: Partial<Record<string, string>> = {
  clientId: "Compte de service OVH (IAM : domaines, zones, commande)",
  baseUrl: "URL de Coolify joignable depuis le cockpit",
  projectUuid: "Projet Coolify où créer les sites",
  githubAppUuid: "Optionnel : GitHub App Coolify pour dépôts privés",
  from: "Expéditeur, ex. Cockpit <alertes@mondomaine.fr>",
  secret: "32 caractères minimum, partagé avec le récepteur",
};

export function CredentialForm({ provider, usage }: { provider: Provider; usage: "READ" | "WRITE" }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { run, pending, result } = useAction(saveProviderCredential, { onSuccess: () => ref.current?.close() });
  const fields = Object.keys(providerSecretSchemas[provider].shape);
  return (
    <>
      <Button variant="ghost" onClick={() => ref.current?.showModal()}>Configurer</Button>
      <dialog ref={ref} aria-label={`Configurer ${provider}`} className="m-auto w-full max-w-md rounded-lg border border-line bg-panel p-0 text-fg">
        <form className="flex flex-col gap-3 p-5" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const secret = Object.fromEntries(fields.map((k) => [k, String(f.get(k) ?? "")]));
          void run({ provider, usage, label: String(f.get("label")), secret });
        }}>
          <h2 className="font-semibold">{provider} · {usage === "READ" ? "lecture (worker)" : "écriture (interface)"}</h2>
          <p className="text-xs text-muted">Les valeurs actuelles ne sont jamais réaffichées : tout ressaisir remplace l&apos;identifiant. Passkey demandée.</p>
          <Field label="Libellé" name="label" defaultValue={`${provider} ${usage.toLowerCase()}`} required />
          {fields.map((k) => <Field key={k} label={k} name={k} type={SECRET_FIELDS.test(k) ? "password" : "text"} autoComplete="off" hint={HINTS[k]} />)}
          <ActionMessage result={result} />
          <div className="flex justify-end gap-2">
            <Button type="button" onClick={() => ref.current?.close()}>Annuler</Button>
            <Button type="submit" variant="primary" disabled={pending}>{pending ? "…" : "Chiffrer et enregistrer"}</Button>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function TestConnection({ provider, usage }: { provider: Provider; usage: "READ" | "WRITE" }) {
  const { run, pending, result } = useAction(testProviderConnection);
  return (
    <span className="flex items-center gap-2">
      <Button variant="ghost" disabled={pending} onClick={() => void run({ provider, usage })}>{pending ? "…" : "Tester"}</Button>
      {result?.ok && <details className="max-w-xs text-xs"><summary className={result.data.ok ? "text-ok" : "text-crit"}>{result.data.ok ? "Connexion OK" : "Échec"}</summary><pre className="whitespace-pre-wrap">{JSON.stringify(result.data.details, null, 2)}</pre></details>}
      <ActionMessage result={result?.ok ? null : result} />
    </span>
  );
}

/** Les endpoints passkey sont protégés côté serveur par un step-up (hook Better Auth). */
async function withStepUp<T extends { error?: { message?: string } | null }>(fn: () => Promise<T>): Promise<T> {
  let r = await fn();
  if (r.error?.message === "STEP_UP_REQUIRED") {
    const s = await authClient.signIn.passkey();
    if (!s.error) r = await fn();
  }
  return r;
}

export function PasskeyManager({ passkeys }: { passkeys: { id: string; name: string; createdAt: string | null }[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-1">
        {passkeys.map((p) => (
          <li key={p.id} className="flex items-center justify-between">
            <span>{p.name} <span className="text-xs text-muted">ajoutée le {fmtDate(p.createdAt)}</span></span>
            <Button variant="ghost" disabled={passkeys.length <= 1} title={passkeys.length <= 1 ? "Impossible de supprimer la dernière passkey" : undefined} onClick={async () => {
              if (!window.confirm(`Supprimer la passkey « ${p.name} » ?`)) return;
              const r = await withStepUp(() => authClient.passkey.deletePasskey({ id: p.id }));
              setMsg(r.error ? "Suppression refusée." : "Passkey supprimée.");
              router.refresh();
            }}>Supprimer</Button>
          </li>
        ))}
      </ul>
      <Button onClick={async () => {
        const name = window.prompt("Nom de la passkey (ex. iPhone, YubiKey)") ?? "Passkey";
        const r = await authClient.passkey.addPasskey({ name });
        setMsg(r?.error ? "Ajout impossible (ré-authentifie-toi si ta session a plus de 5 min)." : "Passkey ajoutée.");
        router.refresh();
      }}>Ajouter une passkey</Button>
      <form className="flex items-end gap-2" onSubmit={async (e) => {
        e.preventDefault();
        const password = String(new FormData(e.currentTarget).get("password"));
        const r = await withStepUp(() => authClient.twoFactor.generateBackupCodes({ password }));
        if (r.error || !r.data) return setMsg("Génération refusée.");
        setCodes(r.data.backupCodes);
      }}>
        <Field label="Mot de passe (régénérer les codes de secours)" name="password" type="password" autoComplete="current-password" required />
        <Button type="submit">Régénérer</Button>
      </form>
      {codes && <ul className="grid grid-cols-2 gap-1 rounded bg-panel-2 p-3 font-mono">{codes.map((c) => <li key={c}>{c}</li>)}</ul>}
      {msg && <p role="status" className="text-sm">{msg}</p>}
    </div>
  );
}
