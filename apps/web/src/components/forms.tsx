"use client";
import { useRef, useState, type ReactNode } from "react";
import type { ActionResult } from "@/lib/action";
import { Button } from "./ui";
import { ActionMessage, formToObject, useAction } from "./use-action";

/** Formulaire générique branché sur une Server Action. */
export function ActionForm<T>({
  action, children, submit = "Enregistrer", success, className, extra, onSuccess, variant = "primary",
}: {
  action: (input: never) => Promise<ActionResult<T>>;
  children: ReactNode;
  submit?: string;
  success?: string;
  className?: string;
  extra?: Record<string, unknown>;
  onSuccess?: (data: T) => void;
  variant?: "primary" | "danger" | "secondary";
}) {
  const { run, pending, result } = useAction(action as (i: Record<string, unknown>) => Promise<ActionResult<T>>, { onSuccess });
  return (
    <form
      className={className ?? "flex flex-col gap-3"}
      onSubmit={(e) => {
        e.preventDefault();
        void run({ ...formToObject(e.currentTarget), ...extra });
      }}
    >
      {children}
      <div className="flex items-center gap-3">
        <Button type="submit" variant={variant} disabled={pending}>{pending ? "…" : submit}</Button>
        <ActionMessage result={result} success={success} />
      </div>
    </form>
  );
}

/** Bouton qui déclenche une action sans formulaire. */
export function ActionButton<T>({ action, input, children, variant = "secondary", success, confirm }: {
  action: (input: never) => Promise<ActionResult<T>>;
  input: unknown;
  children: ReactNode;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  success?: string;
  confirm?: string;
}) {
  const { run, pending, result } = useAction(action as (i: unknown) => Promise<ActionResult<T>>);
  return (
    <span className="inline-flex items-center gap-2">
      <Button variant={variant} disabled={pending} onClick={() => { if (!confirm || window.confirm(confirm)) void run(input); }}>
        {pending ? "…" : children}
      </Button>
      <ActionMessage result={result} success={success} />
    </span>
  );
}

/**
 * Action dangereuse : modale qui exige de retaper le nom exact (domaine, serveur),
 * puis step-up passkey géré par useAction.
 */
export function DangerConfirm<T>({ action, input, expected, label, description, children, onSuccess }: {
  action: (input: never) => Promise<ActionResult<T>>;
  input: Record<string, unknown>;
  expected: string;
  label: string;
  description: ReactNode;
  children?: ReactNode;
  onSuccess?: (data: T) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState("");
  const { run, pending, result } = useAction(action as (i: Record<string, unknown>) => Promise<ActionResult<T>>, {
    onSuccess: (data) => { ref.current?.close(); onSuccess?.(data); },
  });
  return (
    <>
      <Button variant="danger" onClick={() => { setTyped(""); ref.current?.showModal(); }}>{label}</Button>
      <dialog ref={ref} aria-labelledby="danger-title" className="m-auto w-full max-w-lg rounded-lg border border-line bg-panel p-0 text-fg">
        <form method="dialog" className="flex flex-col gap-3 p-5" onSubmit={(e) => { e.preventDefault(); void run({ ...input, confirm: typed }); }}>
          <h2 id="danger-title" className="text-base font-semibold text-crit">{label}</h2>
          <div className="text-sm">{description}</div>
          {children}
          <label className="text-xs text-muted" htmlFor="danger-confirm">Pour confirmer, tape <strong className="font-mono text-fg">{expected}</strong></label>
          <input id="danger-confirm" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)}
            className="rounded-md border border-line bg-bg px-2.5 py-1.5 font-mono" />
          <ActionMessage result={result} />
          <div className="flex justify-end gap-2">
            <Button type="button" onClick={() => ref.current?.close()}>Annuler</Button>
            <Button type="submit" variant="danger" disabled={typed !== expected || pending}>{pending ? "…" : "Confirmer"}</Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
