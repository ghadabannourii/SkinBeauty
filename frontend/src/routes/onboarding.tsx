import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/skin-beauty/AppShell";
import { useAuth } from "@/hooks/use-auth";
import { getUserInfo } from "@/lib/keycloak";
import { fitzpatrickTypes, onboardingSchema, type OnboardingValues } from "@/schemas/onboarding";

export const Route = createFileRoute("/onboarding")({
  head: () => ({
    meta: [{ title: "Profil cutané — SkinBeauty" }],
  }),
  component: Onboarding,
});

/**
 * Accueil d'un compte Keycloak fraîchement créé : liaison explicite au profil
 * métier via `POST /api/v1/me/profile`. Aucun userId n'est saisi ni deviné.
 */
function Onboarding() {
  const navigate = useNavigate();
  const { isLoggedIn, loading, currentUser, linkProfile } = useAuth();
  const [step, setStep] = useState(0);
  const [identity, setIdentity] = useState<{ email: string; name: string } | null>(null);

  const form = useForm<OnboardingValues>({
    resolver: zodResolver(onboardingSchema),
    defaultValues: {
      nom: currentUser?.nom ?? "",
      prenom: currentUser?.prenom ?? "",
      typePeau: "III",
    },
  });

  useEffect(() => {
    let cancelled = false;
    void getUserInfo().then((info) => {
      if (!cancelled && info) {
        setIdentity({ email: info.email, name: info.name || info.preferred_username });
        if (!form.getValues("nom")) form.setValue("nom", info.name || info.preferred_username);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [form]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center gap-3">
        <Loader2 className="size-5 animate-spin" /> Chargement du profil…
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6 text-center">
        <div>
          <h1 className="font-serif text-3xl">Connexion requise</h1>
          <p className="text-muted-foreground mt-2">Connectez-vous pour compléter votre profil.</p>
          <Link to="/auth" className="inline-block mt-6 px-6 py-3 rounded-full bg-primary">
            Aller à la connexion
          </Link>
        </div>
      </div>
    );
  }

  const steps = ["Identité", "Phototype", "Validation"];

  const submit = form.handleSubmit(async (values) => {
    try {
      await linkProfile(values.typePeau, values.nom, values.prenom);
      toast.success("Profil cutané enregistré ✨");
      navigate({ to: "/dashboard" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Enregistrement impossible");
    }
  });

  return (
    <AppShell>
      <div className="max-w-2xl mx-auto py-8">
        <p className="text-[10px] font-mono tracking-[0.3em] text-rose uppercase">
          Première connexion
        </p>
        <h1 className="font-serif text-4xl italic mt-2">Votre profil cutané</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          Ces informations sont enregistrées dans profil-ms et liées à votre identité Keycloak.
        </p>

        {/* Progression réelle : 3 étapes, une seule écriture persistée */}
        <div className="flex gap-2 mt-8" aria-label="Progression de l'inscription">
          {steps.map((label, index) => (
            <button
              key={label}
              type="button"
              onClick={() => setStep(index)}
              className={`flex-1 text-left px-3 py-2 rounded-2xl border text-xs transition-colors ${
                index === step ? "border-primary bg-primary/10" : "border-border"
              }`}
            >
              <span className="font-mono text-[10px] text-muted-foreground">0{index + 1}</span>
              <p className="mt-0.5">{label}</p>
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="mt-8 p-8 rounded-[28px] glass shadow-soft space-y-6">
          {step === 0 && (
            <div className="space-y-3">
              <h2 className="font-serif text-2xl">Identité vérifiée</h2>
              <p className="text-sm text-muted-foreground">
                Les champs ci-dessous proviennent du jeton Keycloak, jamais d'une saisie libre.
              </p>
              <div className="p-4 rounded-2xl bg-foreground/5 text-sm space-y-1">
                <p>
                  <span className="text-muted-foreground">Email : </span>
                  {identity?.email ?? "…"}
                </p>
                <p>
                  <span className="text-muted-foreground">Nom affiché : </span>
                  {identity?.name ?? "…"}
                </p>
              </div>
              <label className="block text-xs">
                Nom
                <input
                  {...form.register("nom")}
                  className="mt-1 w-full px-4 py-3 rounded-2xl bg-white/70 border border-border"
                />
                {form.formState.errors.nom && (
                  <span className="text-red-500 text-xs">{form.formState.errors.nom.message}</span>
                )}
              </label>
              <label className="block text-xs">
                Prénom
                <input
                  {...form.register("prenom")}
                  className="mt-1 w-full px-4 py-3 rounded-2xl bg-white/70 border border-border"
                />
                {form.formState.errors.prenom && (
                  <span className="text-red-500 text-xs">
                    {form.formState.errors.prenom.message}
                  </span>
                )}
              </label>
            </div>
          )}

          {step === 1 && (
            <div>
              <h2 className="font-serif text-2xl">Phototype Fitzpatrick</h2>
              <p className="text-sm text-muted-foreground mt-1">
                Utilisé par le moteur de règles pour adapter les recommandations.
              </p>
              <div className="grid grid-cols-3 gap-2 mt-4">
                {fitzpatrickTypes.map((type) => (
                  <label key={type} className="cursor-pointer">
                    <input
                      type="radio"
                      value={type}
                      {...form.register("typePeau")}
                      className="sr-only"
                    />
                    <span
                      className={`block text-center px-4 py-4 rounded-2xl border transition-colors ${
                        form.watch("typePeau") === type
                          ? "border-primary bg-primary/10 font-semibold"
                          : "border-border hover:bg-foreground/5"
                      }`}
                    >
                      Type {type}
                    </span>
                  </label>
                ))}
              </div>
              {form.formState.errors.typePeau && (
                <p className="text-red-500 text-xs mt-2">
                  {form.formState.errors.typePeau.message}
                </p>
              )}
            </div>
          )}

          {step === 2 && (
            <div>
              <h2 className="font-serif text-2xl">Validation</h2>
              <div className="p-4 rounded-2xl bg-foreground/5 text-sm space-y-2 mt-4">
                <p>Nom : {form.watch("nom") || "—"}</p>
                <p>Prénom : {form.watch("prenom") || "—"}</p>
                <p>Phototype : {form.watch("typePeau")}</p>
              </div>
              <p className="text-xs text-muted-foreground mt-4 flex gap-2">
                <ShieldCheck className="size-4 flex-shrink-0" />
                Les allergies, objectifs et consentements médicaux ne sont pas encore modélisés côté
                backend : ils ne sont pas simulés ici.
              </p>
            </div>
          )}

          <div className="flex justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              disabled={step === 0}
              className="px-6 py-3 rounded-full border border-border text-sm disabled:opacity-40"
            >
              Retour
            </button>
            {step < 2 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(2, s + 1))}
                className="px-6 py-3 rounded-full bg-primary text-primary-foreground text-sm"
              >
                Continuer
              </button>
            ) : (
              <button
                type="submit"
                disabled={form.formState.isSubmitting}
                className="px-6 py-3 rounded-full bg-primary text-primary-foreground text-sm flex items-center gap-2 disabled:opacity-60"
              >
                {form.formState.isSubmitting && <Loader2 className="size-4 animate-spin" />}
                Enregistrer mon profil
              </button>
            )}
          </div>
        </form>
      </div>
    </AppShell>
  );
}
