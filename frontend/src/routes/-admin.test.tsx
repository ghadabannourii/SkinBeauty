import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { useAuth } from "@/hooks/use-auth";
import { adminBillingApi, analyseApi, utilisateurApi } from "@/lib/api";
import { AdminDashboard } from "./admin";

vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => () => ({}) }));
vi.mock("@/components/skin-beauty/AppShell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: vi.fn() }));
vi.mock("@/lib/api", () => ({
  utilisateurApi: { getAll: vi.fn() },
  analyseApi: { getAll: vi.fn() },
  adminBillingApi: { subscriptions: vi.fn(), payments: vi.fn() },
}));

const mockedUseAuth = vi.mocked(useAuth);
const api = {
  utilisateurs: vi.mocked(utilisateurApi.getAll),
  analyses: vi.mocked(analyseApi.getAll),
  abonnements: vi.mocked(adminBillingApi.subscriptions),
  paiements: vi.mocked(adminBillingApi.payments),
};

function authState(isAdmin: boolean, loading = false): ReturnType<typeof useAuth> {
  return {
    isLoggedIn: true,
    isAdmin,
    currentUser: null,
    needsOnboarding: false,
    loading,
    linkProfile: vi.fn(async () => {}),
    logout: vi.fn(async () => {}),
  };
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AdminDashboard />
    </QueryClientProvider>,
  );
}

const utilisateur = (id: number) => ({
  id,
  nom: "Dupont",
  prenom: "Marie",
  email: `utilisateur-${id}@example.test`,
  typePeau: "III",
});

const analyse = (id: number) => ({
  id,
  utilisateur: { id: 1 },
  score: 70,
  ageReel: 30,
  agePeau: 32,
  dateAnalyse: "2026-11-01",
});

const abonnement = (planCode: string, actif: boolean) => ({
  planCode,
  statut: "ACTIVE",
  actif,
  premium: actif,
  dateDebut: null,
  dateFin: null,
  annuleLe: null,
  renouvellementAnnule: false,
  fournisseur: null,
});

const paiement = (id: number) => ({
  id,
  checkoutId: `chk-${id}`,
  planCode: "PREMIUM",
  montant: 9.99,
  devise: "EUR",
  statut: "PAID",
  fournisseur: "SANDBOX",
  referenceFournisseur: null,
  dateCreation: "2026-11-01T00:00:00",
  datePaiement: null,
});

describe("tableau de bord admin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedUseAuth.mockReturnValue(authState(true));
    api.utilisateurs.mockResolvedValue([utilisateur(1), utilisateur(2)]);
    api.analyses.mockResolvedValue([analyse(1)]);
    api.abonnements.mockResolvedValue([abonnement("PREMIUM", true), abonnement("FREE", false)]);
    api.paiements.mockResolvedValue([paiement(1), paiement(2), paiement(3)]);
  });

  it("masque les indicateurs pour un non-admin et n'appelle aucun endpoint admin", () => {
    mockedUseAuth.mockReturnValue(authState(false));

    renderPage();

    expect(screen.getByText("Accès réservé aux administrateurs")).toBeTruthy();
    expect(screen.queryByLabelText("Utilisateurs")).toBeNull();
    expect(api.utilisateurs).not.toHaveBeenCalled();
    expect(api.abonnements).not.toHaveBeenCalled();
  });

  it("dérive les KPI uniquement des réponses des endpoints existants", async () => {
    renderPage();

    const card = async (label: string) => within(await screen.findByLabelText(label));

    // `findByText` attend la résolution réelle des queries : aucune valeur n'est
    // affichée avant que l'endpoint correspondant ait répondu.
    expect(await (await card("Utilisateurs")).findByText("2")).toBeTruthy();
    expect(await (await card("Analyses")).findByText("1")).toBeTruthy();
    // Le champ `actif` du backend fait foi : un abonnement inactif est exclu.
    expect(await (await card("Abonnements actifs")).findByText("1")).toBeTruthy();
    expect(await (await card("Paiements")).findByText("3")).toBeTruthy();

    expect((await card("Utilisateurs")).getByText("GET /utilisateurs")).toBeTruthy();
    expect(
      (await card("Abonnements actifs")).getByText("GET /api/v1/admin/billing/subscriptions"),
    ).toBeTruthy();
    expect(api.utilisateurs).toHaveBeenCalledOnce();
    expect(api.abonnements).toHaveBeenCalledOnce();
  });

  it("affiche des états vides explicites quand les endpoints renvoient des listes vides", async () => {
    api.utilisateurs.mockResolvedValue([]);
    api.analyses.mockResolvedValue([]);
    api.abonnements.mockResolvedValue([]);
    api.paiements.mockResolvedValue([]);

    renderPage();

    expect(await screen.findByText("Aucun utilisateur enregistré.")).toBeTruthy();
    expect(await screen.findByText("Aucune analyse enregistrée.")).toBeTruthy();
    expect(await screen.findByText("Aucun abonnement actif.")).toBeTruthy();
    expect(await screen.findByText("Aucun paiement enregistré.")).toBeTruthy();
  });

  it("affiche un état de chargement distinct pour chaque lecture", () => {
    api.utilisateurs.mockImplementation(() => new Promise<never>(() => {}));
    api.analyses.mockImplementation(() => new Promise<never>(() => {}));
    api.abonnements.mockImplementation(() => new Promise<never>(() => {}));
    api.paiements.mockImplementation(() => new Promise<never>(() => {}));

    renderPage();

    expect(screen.getAllByText("Chargement…")).toHaveLength(4);
  });

  it("affiche le message d'erreur de lecture sans inventer de valeurs", async () => {
    api.utilisateurs.mockRejectedValue(new Error("401: lecture refusée"));

    renderPage();

    // Le composant autorise 1 retry : laisser le délai de retry avant l'erreur finale.
    expect(
      await screen.findByText(/Lecture impossible : 401: lecture refusée/, {}, { timeout: 3000 }),
    ).toBeTruthy();
    expect(within(await screen.findByLabelText("Utilisateurs")).queryByText("2")).toBeNull();
    // Le composant demande 1 retry : deux appels réels, aucune valeur inventée.
    await waitFor(() => expect(api.utilisateurs).toHaveBeenCalledTimes(2));
  });
});
