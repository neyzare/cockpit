# Sécurité

Outil interne, mono-utilisateur, accessible uniquement via Tailscale. Modèle de menace complet : [PLAN.md](PLAN.md#4-modèle-de-menace-stride-résumé).

## Mesures en place

- **Accès** : pas de port public ; liste blanche d'emails ; passkey (principale) et TOTP obligatoires ; session de 8 h maximum ;
  verrouillage après échecs TOTP ; limitation de débit sur la connexion (5 essais / 15 min, stockée en base).
- **Actions sensibles** (achat, DNS, code de transfert, secrets, ajout ou suppression de passkey et de TOTP, identifiants fournisseurs,
  création de site, redémarrage serveur, canaux d'alerte, seuils, désactivation de checks, fenêtres de maintenance) :
  nouvelle authentification de moins de 5 min, nom à retaper pour les plus destructrices, aperçu avant toute écriture DNS.
- **Achats** : plafond mensuel vérifié sous verrou, clé d'idempotence, le client est toujours titulaire du domaine, achats premium refusés.
- **Secrets** : identifiants chiffrés (AES-256-GCM, enveloppe, AAD liée au fournisseur et à l'usage), jamais renvoyés au navigateur
  (taint React), masqués dans les logs et le journal d'audit ; le worker ne déchiffre que les jetons en lecture (RLS) et ne peut rien écrire.
- **Base** : trois rôles (propriétaire, web, worker) ; journal d'audit en ajout seul garanti par triggers ; requêtes SQL brutes non paramétrées interdites par le lint.
- **IP client** : seule la valeur ajoutée par le proxy de confiance (dernière de `X-Forwarded-For`) est retenue, pour la limitation de débit et l'audit.
- **Web** : CSP à nonce, HSTS, `X-Frame-Options: DENY`, cookies `__Host-` `Secure` `HttpOnly` `SameSite=Strict`, origines des Server Actions restreintes.
- **Conteneurs** : chaque service ne reçoit que ses propres variables (le mot de passe propriétaire de la base reste dans postgres et migrate),
  système de fichiers en lecture seule, aucune capability, Postgres sans port publié sur un réseau sans Internet, image du worker sans outils de dev.
- **Fournisseurs** : jetons envoyés en https uniquement (http toléré vers le tailnet), jamais d'URL complète dans les erreurs et les logs.
- **Sondes de santé** : protection SSRF (IP privées, link-local, CGNAT/Tailscale refusées, vérifiées au moment de la connexion), taille et durée bornées.
- **Suivi des erreurs** : Sentry optionnel, côté serveur uniquement, collecte automatique coupée et filtre `beforeSend` testé
  (ni secret, ni cookie, ni email ne sortent). `OVH_ENDPOINT_OVERRIDE` (tests E2E) n'accepte qu'un hôte local.
- **Chaîne d'approvisionnement** : lockfile figé, délai minimal de 3 jours avant d'installer une nouvelle version, actions GitHub épinglées par SHA,
  OSV + Trivy + SBOM CycloneDX en CI, Renovate (correctifs Next.js / Better Auth immédiats).

## Signaler un problème

Projet personnel : ouvrir une issue privée (GitHub Security Advisory) sur le dépôt, sans détail exploitable dans une issue publique.
