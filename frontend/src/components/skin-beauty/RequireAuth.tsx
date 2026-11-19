/**
 * Garde de route centralisée pour les écrans privés.
 *
 * Toutes les pages applicatives sont rendues via `AppShell`, qui enveloppe
 * désormais son contenu dans ce composant. Ainsi, aucune donnée privée
 * (score de peau, routine, alertes) n'est même rendue dans le DOM tant que
 * l'identité n'a pas été résolue depuis `/api/v1/me/profile`.
 *
 * Ce garde est une défense en profondeur côté UI : les backends appliquent
 * déjà les contrôles 401/403 (les vraies garanties de sécurité).
 */
import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Loader2, LogIn, ShieldAlert } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";

const FITZPATRICK = ["I", "II", "III", "IV", "V", "VI"] as const;

function LoadingScreen() {
  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center gap-4 text-foreground"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="size-7 animate-spin text-rose" />
      <p className="text-xs font-mono uppercase tracking-[0.25em] text-muted-foreground">
        Vérification de votre identité…
      </p>
    </div>
  );
}

function LoginRequired() {
  return (
    <div className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-md rounded-[32px] glass p-10 text-center shadow-glow">
        <ShieldAlert className="mx-auto mb-4 size-8 text-rose" />
        <h1 className="text-2xl font-serif italic">Connexion requise</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Vos données de peau sont privées. Connectez-vous avec votre compte SkinBeauty pour y
          accéder.
        </p>
        <Link
          to="/auth"
          className="mt-8 inline-flex items-center justify-center gap-2 rounded-full bg-foreground px-6 py-3 text-xs font-medium tracking-wider text-background transition-transform hover:scale-105"
        >
          <LogIn className="size-4" />
          SE CONNECTER
        </Link>
      </div>
    </div>
  );
}

function Onboarding({ onLinked }: { onLinked: (typePeau: string) => Promise<void> }) {
  const [typePeau, setTypePeau] = useState<string>("I");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onLinked(typePeau);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de créer le profil");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-6">
      <form onSubmit={submit} className="w-full max-w-md rounded-[32px] glass p-10 shadow-glow">
        <h1 className="text-center text-2xl font-serif italic">Bienvenue 🌿</h1>
        <p className="mt-3 text-center text-sm text-muted-foreground">
          Votre identité Keycloak est reconnue, mais aucun profil cutané n'y est encore lié.
          Choisissez votre phototype pour commencer — ce choix est enregistré sous votre{" "}
          <code className="text-rose">sub</code>, jamais sous un identifiant deviné.
        </p>

        <label className="mt-8 block text-xs font-mono uppercase tracking-[0.2em] text-muted-foreground">
          Phototype de Fitzpatrick
          <select
            value={typePeau}
            onChange={(e) => setTypePeau(e.target.value)}
            className="mt-2 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground"
          >
            {FITZPATRICK.map((t) => (
              <option key={t} value={t}>
                Type {t}
              </option>
            ))}
          </select>
        </label>

        {error && <p className="mt-4 text-sm text-destructive">{error}</p>}

        <button
          type="submit"
          disabled={busy}
          className="mt-8 flex w-full items-center justify-center gap-2 rounded-full bg-foreground px-6 py-3 text-xs font-medium tracking-wider text-background transition-transform hover:scale-[1.02] disabled:opacity-60"
        >
          {busy && <Loader2 className="size-4 animate-spin" />}
          CRÉER MON PROFIL
        </button>
        <p className="mt-6 text-center text-[11px] leading-relaxed text-muted-foreground">
          Ce service n'est pas un diagnostic médical et ne remplace pas un dermatologue.
        </p>
      </form>
    </div>
  );
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { isLoggedIn, needsOnboarding, loading, linkProfile } = useAuth();

  if (loading) {
    return <LoadingScreen />;
  }
  if (!isLoggedIn) {
    return <LoginRequired />;
  }
  if (needsOnboarding) {
    return <Onboarding onLinked={linkProfile} />;
  }
  return <>{children}</>;
}
