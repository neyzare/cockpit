import { NextResponse, type NextRequest } from "next/server";

/**
 * En-têtes et confort UNIQUEMENT. Aucune décision d'autorisation ici :
 * chaque page, route et Server Action vérifie la session via la DAL.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'", // attributs style (graphiques) ; aucun script inline autorisé
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  // Les valeurs de gauche sont fournies par le client (falsifiables) : on ne garde que celle ajoutée
  // par le proxy devant l'app. Sert à la limitation de débit de Better Auth et au journal d'audit.
  const xff = request.headers.get("x-forwarded-for");
  if (xff) requestHeaders.set("x-forwarded-for", xff.split(",").at(-1)?.trim() ?? "");
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
