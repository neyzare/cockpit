"use client";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import type { ActionResult } from "@/lib/action";
import { authClient } from "@/lib/auth-client";

/**
 * Exécute une Server Action. Si elle exige une ré-authentification récente,
 * demande la passkey (nouvelle session) puis rejoue l'action une fois.
 */
export function useAction<I, T>(action: (input: I) => Promise<ActionResult<T>>, opts: { refresh?: boolean; onSuccess?: (data: T) => void } = {}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult<T> | null>(null);
  const router = useRouter();

  const run = useCallback(
    (input: I) =>
      new Promise<ActionResult<T>>((resolve) => {
        start(async () => {
          let r = await action(input);
          if (!r.ok && r.code === "STEP_UP_REQUIRED") {
            const s = await authClient.signIn.passkey();
            if (s.error) r = { ok: false, error: "Ré-authentification annulée ou impossible. Sans passkey, reconnecte-toi (mot de passe + TOTP)." };
            else r = await action(input);
          }
          if (!r.ok && (r.code === "UNAUTHENTICATED" || r.code === "SETUP_REQUIRED")) router.push(r.code === "SETUP_REQUIRED" ? "/setup" : "/login");
          setResult(r);
          if (r.ok) {
            opts.onSuccess?.(r.data);
            if (opts.refresh !== false) router.refresh();
          }
          resolve(r);
        });
      }),
    [action, opts, router],
  );
  return { run, pending, result, reset: () => setResult(null) };
}

export function ActionMessage({ result, success }: { result: ActionResult<unknown> | null; success?: string }) {
  if (!result) return null;
  if (result.ok) return success ? <p role="status" className="text-ok text-sm">{success}</p> : null;
  return (
    <div role="alert" className="text-crit text-sm">
      {result.error}
      {result.fieldErrors && (
        <ul className="list-disc pl-5">
          {Object.entries(result.fieldErrors).map(([k, v]) => <li key={k}>{k} : {v}</li>)}
        </ul>
      )}
    </div>
  );
}

/** FormData -> objet (cases à cocher "on" -> true, champs vides conservés pour Zod). */
export function formToObject(form: HTMLFormElement): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const el of Array.from(form.elements) as HTMLInputElement[]) {
    if (!el.name) continue;
    out[el.name] = el.type === "checkbox" ? el.checked : el.value;
  }
  return out;
}
