import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion" };

export default function LoginPage() {
  return (
    <>
      <h1 className="mb-1 text-xl font-semibold">Cockpit</h1>
      <p className="mb-6 text-muted">Accès réservé.</p>
      <LoginForm />
    </>
  );
}
