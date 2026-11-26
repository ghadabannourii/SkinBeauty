/**
 * Tableau de bord administratif — agrégation de lectures réelles uniquement.
 *
 * Les chiffres affichés sont dérivés des réponses des endpoints existants :
 *   - GET /utilisateurs                             (utilisateurApi.getAll)
 *   - GET /analyses                                 (analyseApi.getAll)
 *   - GET /api/v1/admin/billing/subscriptions       (adminBillingApi.subscriptions)
 *   - GET /api/v1/admin/billing/payments            (adminBillingApi.payments)
 *
 * Le masquage de la page pour les non-admin est une commodité d'interface, PAS
 * une sécurité : les microservices revérifient le rôle à chaque appel.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { AlertTriangle, Loader2, ShieldAlert } from "lucide-react";

import { AppShell } from "@/components/skin-beauty/AppShell";
import { useAuth } from "@/hooks/use-auth";
import { adminBillingApi, analyseApi, utilisateurApi } from "@/lib/api";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Administration — SkinBeauty" },
      {
        name: "description",
        content: "Indicateurs administratifs calculés à partir des endpoints SkinBeauty existants.",
      },
    ],
  }),
  component: AdminDashboard,
});

export function AdminDashboard() {
  const { isAdmin, loading: authLoading } = useAuth();

  return (
    <AppShell>
      <header className="mb-12">
        <p className="text-[10px] font-mono tracking-[0.3em] text-rose uppercase">Administration</p>
        <h1 className="mt-2 text-4xl font-serif italic md:text-5xl">Vue d'ensemble</h1>
        <p className="mt-2 text-muted-foreground">
          Indicateurs calculés à partir des lectures serveur. Aucune donnée de démonstration.
        </p>
      </header>

      {authLoading ? (
        <div
          role="status"
          className="flex items-center gap-3 rounded-3xl border border-border p-8 text-sm text-muted-foreground"
        >
          <Loader2 className="size-4 animate-spin" /> Vérification du rôle en cours…
        </div>
      ) : !isAdmin ? (
        <section
          role="alert"
          className="flex items-start gap-3 rounded-3xl border border-border p-8 glass"
        >
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-rose" aria-hidden />
          <div>
            <h2 className="font-serif text-xl">Accès réservé aux administrateurs</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Le tableau de bord est masqué dans l'interface. Ce masquage n'est pas une sécurité :
              les endpoints refusent déjà les appels non autorisés côté serveur.
            </p>
          </div>
        </section>
      ) : (
        <AdminMetrics />
      )}
    </AppShell>
  );
}

function AdminMetrics() {
  const utilisateurs = useQuery({
    queryKey: ["admin", "dashboard", "utilisateurs"],
    queryFn: utilisateurApi.getAll,
    retry: 1,
  });
  const analyses = useQuery({
    queryKey: ["admin", "dashboard", "analyses"],
    queryFn: analyseApi.getAll,
    retry: 1,
  });
  const abonnements = useQuery({
    queryKey: ["admin", "dashboard", "abonnements"],
    queryFn: adminBillingApi.subscriptions,
    retry: 1,
  });
  const paiements = useQuery({
    queryKey: ["admin", "dashboard", "paiements"],
    queryFn: adminBillingApi.payments,
    retry: 1,
  });

  // `actif` est calculé par le backend : on ne devine pas un statut depuis la
  // chaîne `statut`, qui peut changer de libellé côté serveur.
  const abonnementsActifs = abonnements.data?.filter((abonnement) => abonnement.actif).length;

  return (
    <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCard
        label="Utilisateurs"
        value={utilisateurs.data?.length}
        loading={utilisateurs.isLoading}
        error={utilisateurs.error}
        empty="Aucun utilisateur enregistré."
        unit="utilisateurs"
        source="GET /utilisateurs"
      />
      <MetricCard
        label="Analyses"
        value={analyses.data?.length}
        loading={analyses.isLoading}
        error={analyses.error}
        empty="Aucune analyse enregistrée."
        unit="analyses"
        source="GET /analyses"
      />
      <MetricCard
        label="Abonnements actifs"
        value={abonnementsActifs}
        loading={abonnements.isLoading}
        error={abonnements.error}
        empty="Aucun abonnement actif."
        unit="abonnements actifs"
        source="GET /api/v1/admin/billing/subscriptions"
      />
      <MetricCard
        label="Paiements"
        value={paiements.data?.length}
        loading={paiements.isLoading}
        error={paiements.error}
        empty="Aucun paiement enregistré."
        unit="paiements"
        source="GET /api/v1/admin/billing/payments"
      />
    </div>
  );
}

function MetricCard({
  label,
  value,
  loading,
  error,
  empty,
  unit,
  source,
}: {
  label: string;
  value: number | undefined;
  loading: boolean;
  error: unknown;
  empty: string;
  unit: string;
  source: string;
}) {
  const errorMessage = error instanceof Error ? error.message : "Erreur inconnue";

  return (
    <motion.article
      aria-label={label}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex min-h-48 flex-col justify-between rounded-[32px] border border-border p-8 glass shadow-soft"
    >
      <p className="font-mono text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
        {label}
      </p>

      <div aria-live="polite" className="my-4">
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Chargement…
          </p>
        ) : error ? (
          <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>Lecture impossible : {errorMessage}</span>
          </p>
        ) : value === undefined ? (
          <p className="text-sm text-muted-foreground">Aucune donnée disponible.</p>
        ) : value === 0 ? (
          <p className="text-sm text-muted-foreground">{empty}</p>
        ) : (
          <p className="text-sm text-muted-foreground">
            <strong className="block font-serif text-5xl italic text-foreground">{value}</strong>
            {unit}
          </p>
        )}
      </div>

      <p className="font-mono text-[10px] text-muted-foreground">
        Source : <code className="bg-foreground/10 px-1 py-0.5 rounded">{source}</code>
      </p>
    </motion.article>
  );
}
