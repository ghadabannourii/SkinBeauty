import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RequireAuth } from "./RequireAuth";
import { useAuth } from "@/hooks/use-auth";
import type { AuthState } from "@/hooks/use-auth";

vi.mock("@/hooks/use-auth", () => ({ useAuth: vi.fn() }));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));

const mockedUseAuth = vi.mocked(useAuth);

const baseState: AuthState = {
  isLoggedIn: true,
  isAdmin: false,
  currentUser: {
    id: 42,
    nom: "Dupont",
    prenom: "Alice",
    email: "alice@skinbeauty.tn",
    typePeau: "II",
    keycloakSubject: "sub-alice",
  },
  needsOnboarding: false,
  loading: false,
  linkProfile: vi.fn(async () => {}),
  logout: vi.fn(async () => {}),
};

describe("RequireAuth — garde de route", () => {
  beforeEach(() => {
    mockedUseAuth.mockReset();
  });

  it("affiche un indicateur pendant la résolution d'identité", () => {
    mockedUseAuth.mockReturnValue({ ...baseState, loading: true });
    render(
      <RequireAuth>
        <div>DONNÉES PRIVÉES</div>
      </RequireAuth>,
    );
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByText("DONNÉES PRIVÉES")).not.toBeInTheDocument();
  });

  it("ne rend AUCUNE donnée privée pour un visiteur non connecté", () => {
    mockedUseAuth.mockReturnValue({ ...baseState, isLoggedIn: false, currentUser: null });
    render(
      <RequireAuth>
        <div>DONNÉES PRIVÉES</div>
      </RequireAuth>,
    );
    expect(screen.getByText("Connexion requise")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /se connecter/i })).toHaveAttribute("href", "/auth");
    expect(screen.queryByText("DONNÉES PRIVÉES")).not.toBeInTheDocument();
  });

  it("propose l'onboarding sans inventer de profil quand le sub n'est pas lié", async () => {
    const linkProfile = vi.fn(async () => {});
    mockedUseAuth.mockReturnValue({
      ...baseState,
      currentUser: null,
      needsOnboarding: true,
      linkProfile,
    });
    const user = userEvent.setup();
    render(
      <RequireAuth>
        <div>DONNÉES PRIVÉES</div>
      </RequireAuth>,
    );

    expect(screen.queryByText("DONNÉES PRIVÉES")).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox"), "III");
    await user.click(screen.getByRole("button", { name: /créer mon profil/i }));
    await waitFor(() => expect(linkProfile).toHaveBeenCalledWith("III"));
  });

  it("rend les enfants uniquement après authentification", () => {
    mockedUseAuth.mockReturnValue(baseState);
    render(
      <RequireAuth>
        <div>DONNÉES PRIVÉES</div>
      </RequireAuth>,
    );
    expect(screen.getByText("DONNÉES PRIVÉES")).toBeInTheDocument();
  });
});
