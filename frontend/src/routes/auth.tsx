import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { motion, AnimatePresence } from "framer-motion";
import { useState } from "react";
import { toast } from "sonner";
import { AmbientBackground } from "@/components/skin-beauty/AmbientBackground";
import {
  getRedirectUri,
  login,
  normalizeRopcUsername,
  startAuthorizationFlow,
} from "@/lib/keycloak";
import { Loader2, ShieldCheck } from "lucide-react";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Connexion — SkinBeauty" },
      {
        name: "description",
        content: "Connectez-vous à SkinBeauty pour accéder à votre companion dermatologique.",
      },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const navigate = useNavigate();
  // Le formulaire mot de passe ne subsiste que pour les démonstrations locales
  // qui ont explicitement opt-in. Le parcours normal passe par Keycloak (PKCE).
  const ropcDemoEnabled = import.meta.env.VITE_ENABLE_ROPC_LOGIN === "true";
  // Aucun parcours Google n'est implémenté tant que l'IdP n'est pas configuré
  // dans Keycloak : le bouton reste désactivé et son absence est contrôlée par
  // cette variable, sans simuler une connexion réussie.
  const googleSsoEnabled = import.meta.env.VITE_GOOGLE_SSO_ENABLED === "true";
  const keycloakRealm = import.meta.env.VITE_KEYCLOAK_REALM ?? "SkinBeautyRealm";
  const keycloakClientId = import.meta.env.VITE_KEYCLOAK_CLIENT_ID ?? "skinbeauty-frontend";
  const resetCredentialsUrl =
    `/realms/${encodeURIComponent(keycloakRealm)}/protocol/openid-connect/login-actions/reset-credentials` +
    `?client_id=${encodeURIComponent(keycloakClientId)}` +
    `&redirect_uri=${encodeURIComponent(getRedirectUri())}`;

  const redirectToKeycloak = async (flow: "login" | "register") => {
    setLoading(true);
    try {
      await startAuthorizationFlow(flow);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Redirection Keycloak impossible");
      setLoading(false);
    }
  };

  /**
   * Tentative de connexion via Keycloak (mode démonstration ROPC uniquement).
   */
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      if (mode === "login") {
        // ── Connexion Keycloak ──────────────────────────────────────────
        // Le realm autorise la connexion par email complet ; ne pas tronquer l'identifiant.
        await login(normalizeRopcUsername(email), password);
        toast.success("Connexion réussie ✨");
        setTimeout(() => navigate({ to: "/dashboard" }), 500);
      } else {
        // Inscription réelle : Keycloak crée le compte puis revient avec un code.
        await redirectToKeycloak("register");
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Erreur de connexion";

      // Mode démo uniquement si Keycloak est vraiment injoignable (réseau)
      // On distingue les erreurs réseau des erreurs d'authentification (401, mauvais mdp)
      const isNetworkError =
        message.toLowerCase().includes("failed to fetch") ||
        message.toLowerCase().includes("networkerror") ||
        message.toLowerCase().includes("network request failed");

      if (isNetworkError) {
        // Plus de « mode démo » silencieux : sans token, les endpoints /me
        // refusent l'accès et le frontend n'a aucune donnée réelle à afficher.
        toast.error("Keycloak est indisponible — connexion impossible");
      } else {
        // Erreur d'authentification réelle (mauvais mot de passe, user inconnu…)
        toast.error(message);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12 relative">
      <AmbientBackground />
      <Link to="/" className="absolute top-6 left-6 text-sm font-serif italic text-rose">
        ← Skin<span className="font-semibold">Beauty</span>
      </Link>

      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.7, ease: [0.32, 0.72, 0, 1] }}
        className="w-full max-w-md p-10 rounded-[32px] glass shadow-glow"
      >
        {/* Header */}
        <div className="text-center mb-8">
          <div className="flex items-center justify-center gap-2 mb-3">
            <ShieldCheck className="size-4 text-rose" />
            <p className="text-[10px] font-mono tracking-[0.3em] text-rose uppercase">
              Sécurisé par Keycloak
            </p>
          </div>
          <h1 className="text-4xl font-serif italic">
            {mode === "login" ? "Bienvenue" : "Rejoignez SkinBeauty"}
          </h1>
          <p className="text-sm text-muted-foreground mt-2">
            {mode === "login"
              ? "Votre companion dermatologique vous attend."
              : "Commençons votre rituel de soin personnalisé."}
          </p>
        </div>

        {ropcDemoEnabled ? (
          <>
            {/* Toggle Login / Register — démonstration locale uniquement */}
            <div className="flex p-1 rounded-full bg-white/60 dark:bg-white/5 border border-border mb-6">
              {(["login", "register"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`flex-1 py-2 rounded-full text-xs font-medium tracking-wider uppercase transition-all ${
                    mode === m ? "bg-foreground text-background shadow" : "text-muted-foreground"
                  }`}
                >
                  {m === "login" ? "Connexion" : "Inscription"}
                </button>
              ))}
            </div>

            <form onSubmit={submit} className="space-y-4">
              <AnimatePresence mode="wait">
                {mode === "register" && (
                  <motion.div
                    key="name"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.3 }}
                  >
                    <Field
                      label="Votre prénom"
                      type="text"
                      placeholder="Ghada"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              <Field
                label="Email"
                type="email"
                placeholder="ghada@skinbeauty.tn"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <Field
                label="Mot de passe"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 py-3.5 rounded-full bg-primary text-primary-foreground font-medium shadow-glow hover:-translate-y-0.5 hover:scale-[1.01] active:scale-95 transition-all mt-2 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {loading && <Loader2 className="size-4 animate-spin" />}
                {mode === "login" ? "Se connecter ✨" : "Créer mon compte 💖"}
              </button>
            </form>
          </>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => void redirectToKeycloak("login")}
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-3.5 rounded-full bg-primary text-primary-foreground font-medium shadow-glow hover:-translate-y-0.5 transition-all disabled:opacity-60"
            >
              {loading && <Loader2 className="size-4 animate-spin" />}
              Se connecter avec Keycloak ✨
            </button>
            <button
              type="button"
              onClick={() => void redirectToKeycloak("register")}
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-3.5 rounded-full border border-border font-medium hover:bg-foreground/5 transition-all disabled:opacity-60"
            >
              Créer un compte 💖
            </button>
            <p className="text-center text-[10px] text-muted-foreground leading-relaxed">
              Inscription et connexion traitées par Keycloak (Authorization Code + PKCE). Aucun mot
              de passe ne transite par l'application.
            </p>
          </div>
        )}

        {/* Google : visible uniquement si la variable est à 'true', mais toujours
            désactivé tant qu'aucun IdP Google n'est configuré dans Keycloak. */}
        <div className="mt-5 space-y-3 text-center">
          <button
            type="button"
            hidden={!googleSsoEnabled}
            disabled
            aria-describedby="google-sso-help"
            className="w-full flex items-center justify-center gap-2 py-3.5 rounded-full border border-border font-medium opacity-60 cursor-not-allowed"
          >
            Connexion Google
          </button>
          <p id="google-sso-help" className="text-[10px] text-muted-foreground leading-relaxed">
            Connexion Google indisponible : le fournisseur d'identité Google n'est pas configuré
            dans Keycloak.
          </p>
          <a
            href={resetCredentialsUrl}
            className="inline-block text-xs text-rose underline underline-offset-4 hover:text-foreground transition-colors"
          >
            Mot de passe oublié
          </a>
        </div>

        {/* Info Keycloak */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5 }}
          className="mt-6 p-4 rounded-2xl bg-foreground/5 border border-border/50"
        >
          <p className="text-[10px] font-mono text-muted-foreground text-center leading-relaxed">
            Authentification via <span className="text-rose font-semibold">Keycloak</span> · Realm
            SkinBeautyRealm
            <br />
            Rôles : <code className="bg-foreground/10 px-1 rounded">user</code> (lecture) ·{" "}
            <code className="bg-foreground/10 px-1 rounded">admin</code> (écriture)
          </p>
        </motion.div>
      </motion.div>
    </div>
  );
}

function Field({
  label,
  ...rest
}: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="text-[10px] font-mono tracking-[0.2em] uppercase text-muted-foreground">
        {label}
      </span>
      <input
        {...rest}
        className="mt-1.5 w-full px-4 py-3 rounded-2xl bg-white/70 dark:bg-white/5 border border-border focus:outline-none focus:border-rose focus:shadow-[0_0_0_4px_oklch(0.83_0.14_5/0.15)] transition-all"
      />
    </label>
  );
}
