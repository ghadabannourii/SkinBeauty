import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { billingApi } from "@/lib/api";
import { Subscription } from "./subscription";

vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => () => ({}) }));
vi.mock("@/components/skin-beauty/AppShell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({
    currentUser: {
      id: 7,
      nom: "Dupont",
      prenom: "Marie",
      email: "m@example.test",
      typePeau: "III",
    },
    isAdmin: false,
    loading: false,
  }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/keycloak", () => ({ getAccessToken: vi.fn(async () => null) }));
vi.mock("@/lib/api", () => ({
  billingApi: {
    plans: vi.fn(),
    subscription: vi.fn(),
    payments: vi.fn(),
    checkout: vi.fn(),
    cancelRenewal: vi.fn(),
  },
}));

const api = vi.mocked(billingApi);

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <Subscription />
    </QueryClientProvider>,
  );
}

describe("page abonnement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn());
    api.plans.mockResolvedValue([
      {
        code: "FREE",
        libelle: "Standard",
        montant: 0,
        devise: "EUR",
        dureeJours: 365,
        avantages: ["Routines"],
        premium: false,
      },
      {
        code: "PREMIUM_MONTHLY",
        libelle: "Premium",
        montant: 9.99,
        devise: "EUR",
        dureeJours: 30,
        avantages: ["Coach IA étendu"],
        premium: true,
      },
    ]);
    api.subscription.mockResolvedValue({
      planCode: "FREE",
      statut: "ACTIVE",
      actif: true,
      premium: false,
      dateDebut: null,
      dateFin: null,
      annuleLe: null,
      renouvellementAnnule: false,
      fournisseur: null,
    });
    api.payments.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("affiche les plans serveur et n'envoie que le code au checkout", async () => {
    api.checkout.mockResolvedValue({
      checkoutId: "chk-1",
      planCode: "PREMIUM_MONTHLY",
      montant: 9.99,
      devise: "EUR",
      sandbox: true,
      instructions: "Sandbox",
    });

    renderPage();

    expect(await screen.findByText("Coach IA étendu")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Souscrire à Premium" }));

    await waitFor(() => expect(api.checkout).toHaveBeenCalledWith("PREMIUM_MONTHLY"));
    // Le succès invalide le statut et l'historique : l'UI n'active rien localement.
    await waitFor(() => expect(api.subscription.mock.calls.length).toBeGreaterThan(1));
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText(/Aucun paiement réel/)).toBeTruthy();
  });

  it("propose l'annulation uniquement pour un Premium actif", async () => {
    // Le statut affiché vient TOUJOURS du serveur : après annulation, le
    // refetch doit renvoyer le nouveau statut, pas un état local optimiste.
    let annule = false;
    const subscription = (annuleLe: string | null) => ({
      planCode: "PREMIUM_MONTHLY",
      statut: "ACTIVE",
      actif: true,
      premium: true,
      dateDebut: "2026-11-01T00:00:00",
      dateFin: "2026-12-01T00:00:00",
      annuleLe,
      renouvellementAnnule: annuleLe !== null,
      fournisseur: "SANDBOX",
    });

    api.subscription.mockImplementation(async () =>
      subscription(annule ? "2026-11-26T00:00:00" : null),
    );
    api.cancelRenewal.mockImplementation(async () => {
      annule = true;
      return subscription("2026-11-26T00:00:00");
    });

    renderPage();

    const cancelButton = await screen.findByRole("button", { name: "Annuler le renouvellement" });
    fireEvent.click(cancelButton);

    await waitFor(() => expect(api.cancelRenewal).toHaveBeenCalledOnce());
    expect(await screen.findByText("Annulé")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Annuler le renouvellement" })).toBeNull();
  });

  it("affiche un état vide quand aucun paiement n'existe", async () => {
    renderPage();
    expect(await screen.findByText("Aucun paiement enregistré.")).toBeTruthy();
    expect(screen.getByText(/Aucun paiement réel/)).toBeTruthy();
  });

  it("mode stripe : envoie uniquement le plan et redirige vers l'URL du serveur", async () => {
    vi.stubEnv("VITE_BILLING_PROVIDER", "stripe");
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    const checkoutUrl = "https://checkout.stripe.com/c/pay/cs_test_123";
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          checkoutId: "chk-stripe-1",
          planCode: "PREMIUM_MONTHLY",
          montant: 9.99,
          devise: "EUR",
          sandbox: false,
          checkoutUrl,
          instructions: "Paiement Stripe",
        }),
    } as Response);

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Souscrire à Premium" }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith(checkoutUrl));
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, options] = vi.mocked(fetch).mock.calls[0];
    expect(String(url)).toContain("/api/v1/billing/checkout/stripe");
    expect(JSON.parse(String(options?.body))).toEqual({ planCode: "PREMIUM_MONTHLY" });
    expect(api.checkout).not.toHaveBeenCalled();
    expect(await screen.findByText("Paiement sécurisé Stripe")).toBeTruthy();
    expect(screen.queryByText(/Aucun paiement réel/)).toBeNull();
  });

  it("n'active jamais Premium localement, même après un checkout Stripe", async () => {
    vi.stubEnv("VITE_BILLING_PROVIDER", "stripe");
    vi.stubGlobal("location", { assign: vi.fn() });
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          checkoutId: "chk-stripe-2",
          planCode: "PREMIUM_MONTHLY",
          montant: 9.99,
          devise: "EUR",
          sandbox: false,
          checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_2",
          instructions: "Paiement Stripe",
        }),
    } as Response);

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Souscrire à Premium" }));

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    // Le statut affiché reste celui du serveur (FREE), aucun état local n'est écrit.
    expect(await screen.findByText(/accès Standard/)).toBeTruthy();
    expect(screen.queryByText(/Premium actif/)).toBeNull();
    expect(api.cancelRenewal).not.toHaveBeenCalled();
    expect(localStorage.getItem("premium")).toBeNull();
  });

  it("mode sandbox explicite : conserve le checkout sandbox sans appel Stripe", async () => {
    vi.stubEnv("VITE_BILLING_PROVIDER", "sandbox");
    api.checkout.mockResolvedValue({
      checkoutId: "chk-2",
      planCode: "PREMIUM_MONTHLY",
      montant: 9.99,
      devise: "EUR",
      sandbox: true,
      instructions: "Sandbox",
    });

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Souscrire à Premium" }));

    await waitFor(() => expect(api.checkout).toHaveBeenCalledWith("PREMIUM_MONTHLY"));
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText(/Aucun paiement réel/)).toBeTruthy();
  });
});
