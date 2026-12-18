import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion" };

export default function LoginPage() {
  return (
    <>
      <h1 className="display text-gradient mb-1 text-2xl">Connexion</h1>
      <p className="mb-8 text-muted">Ta passkey suffit. Le mot de passe et le code TOTP restent en secours.</p>
      <LoginForm />
    </>
  );
}
