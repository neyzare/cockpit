"use client";
import { useState } from "react";
import { revealSiteEnv, updateSiteEnv } from "@/actions/sites";
import { ActionMessage, useAction } from "@/components/use-action";
import { Button, Field } from "@/components/ui";

/** Valeurs masquées par défaut ; affichage et modification après ré-authentification (passkey). */
export function EnvVars({ siteId }: { siteId: string }) {
  const reveal = useAction(revealSiteEnv, { refresh: false });
  const update = useAction(updateSiteEnv, { refresh: false, onSuccess: () => void reveal.run({ siteId }) });
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const vars = reveal.result?.ok ? reveal.result.data : null;
  return (
    <div className="flex flex-col gap-3">
      {!vars ? (
        <Button onClick={() => void reveal.run({ siteId })} disabled={reveal.pending}>{reveal.pending ? "…" : "Afficher les variables"}</Button>
      ) : (
        <table><tbody>
          {vars.map((v) => (
            <tr key={v.key}>
              <td className="font-mono text-xs">{v.key}</td>
              <td className="max-w-xs break-all font-mono text-xs">{shown[v.key] ? v.value : "••••••••"}</td>
              <td className="text-right"><Button variant="ghost" onClick={() => setShown((s) => ({ ...s, [v.key]: !s[v.key] }))}>{shown[v.key] ? "Masquer" : "Voir"}</Button></td>
            </tr>
          ))}
        </tbody></table>
      )}
      <ActionMessage result={reveal.result?.ok ? null : reveal.result} />
      <form className="grid grid-cols-[1fr_1fr_auto] items-end gap-2" onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void update.run({ siteId, key: String(f.get("key")), value: String(f.get("value")) });
      }}>
        <Field label="Variable" name="key" placeholder="NEXT_PUBLIC_…" required />
        <Field label="Valeur" name="value" type="password" autoComplete="off" />
        <Button type="submit" disabled={update.pending}>Enregistrer</Button>
      </form>
      <ActionMessage result={update.result} success="Variable enregistrée (redéploiement nécessaire)." />
    </div>
  );
}
