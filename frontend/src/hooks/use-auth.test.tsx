import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "./use-auth";
import { meApi } from "@/lib/api";

vi.mock("@/lib/keycloak", () => ({
  isAuthenticated: vi.fn(() => true),
  getUserRoles: vi.fn(() => ["user"]),
  logout: vi.fn(async () => {}),
}));

vi.mock("@/lib/api", () => ({
  meApi: {
    getProfile: vi.fn(),
    createOrLink: vi.fn(),
    updateProfile: vi.fn(),
  },
}));

const getProfile = vi.mocked(meApi.getProfile);

describe("useAuth — identité dérivée du sub", () => {
  beforeEach(() => {
    getProfile.mockReset();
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
});
