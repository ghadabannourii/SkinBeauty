import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "./use-auth";
import { meApi } from "@/lib/api";

const mocks = vi.hoisted(() => ({
  restoreSessionFromBff: vi.fn(async () => true),
}));

vi.mock("@/lib/keycloak", () => ({
  isAuthenticated: vi.fn(() => true),
  getUserRoles: vi.fn(() => ["user"]),
  logout: vi.fn(async () => {}),
  restoreSessionFromBff: mocks.restoreSessionFromBff,
}));

vi.mock("@/lib/api", () => ({
  meApi: {
    getProfile: vi.fn(),
    createOrLink: vi.fn(),
    updateProfile: vi.fn(),
  },
}));

const getProfile = vi.mocked(meApi.getProfile);
const createOrLink = vi.mocked(meApi.createOrLink);

describe("useAuth — identité dérivée du sub", () => {
  beforeEach(() => {
    getProfile.mockReset();
    createOrLink.mockReset();
    mocks.restoreSessionFromBff.mockReset();
    mocks.restoreSessionFromBff.mockResolvedValue(true);
  });

  it("résout l'utilisateur via /me/profile, sans deviner son identité par email", async () => {
    getProfile.mockResolvedValue({
      id: 42,
      nom: "Dupont",
      prenom: "Alice",
      email: "alice@skinbeauty.tn",
      typePeau: "I",
      keycloakSubject: "sub-alice",
    });

    const { result } = renderHook(() => useAuth());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.isLoggedIn).toBe(true);
    expect(result.current.currentUser?.id).toBe(42);
    expect(result.current.needsOnboarding).toBe(false);
    expect(getProfile).toHaveBeenCalledOnce();
  });

  it("un profil non lié mène à needsOnboarding, jamais à un utilisateur inventé", async () => {
    getProfile.mockRejectedValue(new Error("404: Aucun profil lié à cette identité Keycloak"));

    const { result } = renderHook(() => useAuth());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.currentUser).toBeNull();
    expect(result.current.needsOnboarding).toBe(true);
  });

  it("notifie les autres instances après une liaison JIT (dashboard non vide)", async () => {
    const linked = {
      id: 15,
      nom: "Test",
      prenom: "PKCE",
      email: "pkce.test@skinbeauty.tn",
      typePeau: "III",
      keycloakSubject: "sub-pkce",
    };
    let linkedInBackend = false;
    getProfile.mockImplementation(async () => {
      if (!linkedInBackend) throw new Error("404: Aucun profil lié");
      return linked;
    });
    createOrLink.mockImplementation(async () => {
      linkedInBackend = true;
      return linked;
    });

    const gate = renderHook(() => useAuth());
    const dashboard = renderHook(() => useAuth());

    await waitFor(() => expect(gate.result.current.needsOnboarding).toBe(true));
    await waitFor(() => expect(dashboard.result.current.needsOnboarding).toBe(true));

    await gate.result.current.linkProfile("III");

    await waitFor(() => expect(dashboard.result.current.currentUser?.id).toBe(15));
    await waitFor(() => expect(dashboard.result.current.needsOnboarding).toBe(false));
    expect(getProfile.mock.calls.length).toBeGreaterThanOrEqual(4);
  });

  it("restaure la session BFF au montage quand VITE_BFF_URL est défini", async () => {
    vi.stubEnv("VITE_BFF_URL", "http://bff.test");
    try {
      const { result } = renderHook(() => useAuth());

      await waitFor(() => expect(mocks.restoreSessionFromBff).toHaveBeenCalled());
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.isLoggedIn).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
