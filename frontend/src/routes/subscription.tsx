import { createFileRoute } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { Check, Loader2, ShieldCheck, Sparkles } from "lucide-react";
import { AppShell } from "@/components/skin-beauty/AppShell";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { billingApi, type BillingPlan } from "@/lib/api";
import { redirectToProvider, stripeCheckout } from "@/lib/billingProvider";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/subscription")({
  head: () => ({
    meta: [
      { title: "Abonnement — SkinBeauty" },
      {
        name: "description",
        content: "Plans, statut d'abonnement et historique des paiements SkinBeauty.",
      },
    ],
  }),
  component: Subscription,
});

function formatAmount(amount: number, devise: string): string {
  try {
    return new Intl.NumberFormat("fr-FR", { style: "currency", currency: devise }).format(amount);
  } catch {
    return `${amount} ${devise}`;
  }
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString("fr-FR");
}

function PlanCard({
  plan,
  onCheckout,
  pending,
  isCurrent,
}: {
  plan: BillingPlan;
  onCheckout: (code: string) => void;
  pending: boolean;
  isCurrent: boolean;
}) {
  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className={`p-6 rounded-[28px] glass shadow-soft border flex flex-col gap-4 ${
        plan.premium ? "border-rose/40" : "border-border"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-serif text-2xl">{plan.libelle}</h3>
        {plan.premium && <Sparkles className="size-4 text-rose" aria-hidden />}
      </div>
      <p className="text-3xl font-serif">
        {formatAmount(plan.montant, plan.devise)}
        <span className="text-xs font-sans text-muted-foreground ml-2">
          / {plan.dureeJours} jours
        </span>
      </p>
      <ul className="space-y-2 text-sm text-muted-foreground flex-1">
        {plan.avantages.map((avantage) => (
          <li key={avantage} className="flex items-start gap-2">
            <Check className="size-3 mt-1 shrink-0 text-rose" aria-hidden />
            {avantage}
          </li>
        ))}
      </ul>
      <Button
        type="button"
        onClick={() => onCheckout(plan.code)}
        disabled={!plan.premium || pending || isCurrent}
        aria-label={`Souscrire à ${plan.libelle}`}
      >
        {pending ? <Loader2 className="size-4 mr-2 animate-spin" /> : null}
        {!plan.premium
          ? "Formule actuelle"
          : isCurrent
            ? "Abonnement en cours"
            : `Choisir ${plan.libelle}`}
      </Button>
    </motion.article>
  );
}

export function Subscription() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const authenticated = Boolean(currentUser);
  const stripeMode =
    (import.meta.env.VITE_BILLING_PROVIDER ?? "").trim().toLowerCase() === "stripe";

  const plansQuery = useQuery({
    queryKey: ["billing", "plans"],
    queryFn: billingApi.plans,
    retry: 1,
  });
  const subscriptionQuery = useQuery({
    queryKey: ["billing", "subscription"],
    queryFn: billingApi.subscription,
    enabled: authenticated,
    retry: 1,
  });
  const paymentsQuery = useQuery({
    queryKey: ["billing", "payments"],
    queryFn: billingApi.payments,
    enabled: authenticated,
    retry: 1,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["billing", "subscription"] });
    void queryClient.invalidateQueries({ queryKey: ["billing", "payments"] });
  };

  const checkout = useMutation({
    mutationFn: (planCode: string) =>
      stripeMode ? stripeCheckout(planCode) : billingApi.checkout(planCode),
    onSuccess: (result) => {
      invalidate();
      if (redirectToProvider(result)) {
        // Redirection vers Stripe : le statut sera relu au retour, jamais activé ici.
        return;
      }
      toast.success(
        `${result.instructions} Commande ${result.checkoutId} en attente : aucun accès Premium accordé avant confirmation.`,
        { duration: 8000 },
      );
    },
    onError: (error: Error) => toast.error(`Checkout impossible : ${error.message}`),
  });

  const cancel = useMutation({
    mutationFn: () => billingApi.cancelRenewal(),
    onSuccess: (result) => {
      invalidate();
      toast.success(
        result.renouvellementAnnule
          ? "Renouvellement annulé. Votre accès reste actif jusqu'à la date de fin."
          : "Aucun abonnement actif à annuler.",
      );
    },
    onError: (error: Error) => toast.error(`Annulation impossible : ${error.message}`),
  });

  const subscription = subscriptionQuery.data;
  const plans = plansQuery.data ?? [];
  const payments = paymentsQuery.data ?? [];

  return (
    <AppShell>
      <header className="mb-12">
        <p className="text-[10px] font-mono tracking-[0.3em] text-rose uppercase">Abonnement</p>
        <h1 className="text-4xl md:text-5xl font-serif italic mt-2">Votre accès Premium</h1>
        <p className="text-muted-foreground mt-2">
          Les plans, le prix et les droits sont déterminés par le serveur.
        </p>
      </header>

      {stripeMode ? (
        <div className="mb-8 p-5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <ShieldCheck className="size-4" aria-hidden /> Paiement sécurisé Stripe
          </p>
          <p className="text-muted-foreground mt-1">
            Le paiement se déroule sur Stripe. Premium n'est activé qu'après un webhook signé
            vérifié côté serveur.
          </p>
        </div>
      ) : (
        <div className="mb-8 p-5 rounded-2xl border border-amber-500/30 bg-amber-500/10 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <ShieldCheck className="size-4" aria-hidden /> Environnement sandbox de paiement
          </p>
          <p className="text-muted-foreground mt-1">
            Aucun paiement réel n'est effectué depuis cette page. Premium n'est activé que par un
            webhook HMAC valide confirmant la commande côté serveur.
          </p>
        </div>
      )}

      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="mb-10 p-8 rounded-[32px] glass shadow-soft border border-border"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-serif text-2xl">Statut courant</h2>
            {subscription ? (
              <p className="mt-2 text-sm text-muted-foreground">
                Formule <strong>{subscription.planCode}</strong> · {subscription.statut} ·{" "}
                {subscription.premium ? "Premium actif" : "accès Standard"}
              </p>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                {subscriptionQuery.isLoading
                  ? "Chargement du statut…"
                  : "Aucun abonnement enregistré."}
              </p>
            )}
          </div>
          {subscription?.premium && !subscription.renouvellementAnnule && (
            <Button
              type="button"
              variant="outline"
              onClick={() => cancel.mutate()}
              disabled={cancel.isPending}
            >
              {cancel.isPending ? <Loader2 className="size-4 mr-2 animate-spin" /> : null}
              Annuler le renouvellement
            </Button>
          )}
        </div>
        {subscription && (
          <div className="mt-5 grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <p>
              <span className="block text-muted-foreground uppercase tracking-wider">Début</span>
              {formatDate(subscription.dateDebut)}
            </p>
            <p>
              <span className="block text-muted-foreground uppercase tracking-wider">Fin</span>
              {formatDate(subscription.dateFin)}
            </p>
            <p>
              <span className="block text-muted-foreground uppercase tracking-wider">
                Renouvellement
              </span>
              {subscription.renouvellementAnnule ? "Annulé" : "Actif"}
            </p>
            <p>
              <span className="block text-muted-foreground uppercase tracking-wider">
                Fournisseur
              </span>
              {subscription.fournisseur ?? "—"}
            </p>
          </div>
        )}
        {subscriptionQuery.isError && (
          <p className="mt-4 text-sm text-destructive" role="alert">
            Statut indisponible : {(subscriptionQuery.error as Error).message}
          </p>
        )}
      </motion.section>

      <section className="mb-12">
        <h2 className="font-serif text-2xl mb-5">Plans disponibles</h2>
        {plansQuery.isLoading ? (
          <p className="flex items-center text-sm text-muted-foreground">
            <Loader2 className="size-4 mr-2 animate-spin" /> Chargement des plans…
          </p>
        ) : plansQuery.isError ? (
          <p className="text-sm text-destructive" role="alert">
            Catalogue indisponible : {(plansQuery.error as Error).message}
          </p>
        ) : plans.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun plan publié.</p>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {plans.map((plan) => (
              <PlanCard
                key={plan.code}
                plan={plan}
                pending={checkout.isPending}
                isCurrent={subscription?.actif === true && subscription.planCode === plan.code}
                onCheckout={(code) => checkout.mutate(code)}
              />
            ))}
          </div>
        )}
      </section>

      <section className="p-8 rounded-[32px] glass shadow-soft border border-border">
        <h2 className="font-serif text-2xl mb-5">Historique des paiements</h2>
        {paymentsQuery.isLoading ? (
          <p className="flex items-center text-sm text-muted-foreground">
            <Loader2 className="size-4 mr-2 animate-spin" /> Chargement de l'historique…
          </p>
        ) : paymentsQuery.isError ? (
          <p className="text-sm text-destructive" role="alert">
            Historique indisponible : {(paymentsQuery.error as Error).message}
          </p>
        ) : payments.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun paiement enregistré.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Commande</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead>Montant</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead>Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((payment) => (
                  <TableRow key={payment.id}>
                    <TableCell className="font-mono text-xs">{payment.checkoutId}</TableCell>
                    <TableCell>{payment.planCode}</TableCell>
                    <TableCell>{formatAmount(payment.montant, payment.devise)}</TableCell>
                    <TableCell>{payment.statut}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDate(payment.datePaiement ?? payment.dateCreation)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <p className="mt-6 text-xs text-muted-foreground flex items-center gap-2">
        <Check className="size-3" aria-hidden /> Les droits Premium sont vérifiés côté backend,
        jamais depuis cette page.
      </p>
    </AppShell>
  );
}
