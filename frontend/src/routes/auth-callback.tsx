import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import { completeAuthorizationFlow } from "@/lib/keycloak";

export const Route = createFileRoute("/auth-callback")({
  head: () => ({
    meta: [{ title: "Connexion en cours — SkinBeauty" }],
  }),
  component: AuthCallback,
});

/**
 * Retour OIDC : Keycloak ajoute `code` et `state` à l'URL. Le `code_verifier`
 * reste dans sessionStorage et est consommé une seule fois ici.
 */
function AuthCallback() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const processed = useRef(false);

  useEffect(() => {
    if (processed.current) return;
    processed.current = true;

    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    const oidcError = params.get("error_description") ?? params.get("error");

    if (oidcError) {
      setError(oidcError);
      return;
    }
    if (!code || !state) {
      setError("Réponse Keycloak incomplète (code ou state absent)");
      return;
    }

    void completeAuthorizationFlow(code, state)
      .then(() => navigate({ to: "/dashboard", replace: true }))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Connexion impossible");
      });
  }, [navigate]);

  return (
    <div className="min-h-screen flex items-center justify-center px-6">
      <div className="max-w-md w-full text-center p-10 rounded-[32px] glass shadow-soft">
        {error ? (
          <>
            <ShieldAlert className="size-10 mx-auto text-red-500" />
            <h1 className="font-serif text-3xl mt-4">Connexion refusée</h1>
            <p className="text-sm text-muted-foreground mt-2">{error}</p>
            <Link
              to="/auth"
              className="inline-block mt-6 px-6 py-3 rounded-full bg-primary text-primary-foreground text-sm"
            >
              Réessayer
            </Link>
          </>
        ) : (
          <>
            <Loader2 className="size-10 mx-auto animate-spin text-rose" />
            <h1 className="font-serif text-3xl mt-4">Connexion sécurisée…</h1>
            <p className="text-sm text-muted-foreground mt-2">
              Vérification de l'état PKCE et échange du code avec Keycloak.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
