/**
 * Hook d'authentification — identité dérivée du « sub » Keycloak.
 *
 * L'ancienne version chargeait TOUS les utilisateurs et devinait lequel
 * correspondait au préfixe de l'email du token. C'était une usurpation
 * d'identité possible (deux comptes peuvent partager un préfixe).
 *
 * Désormais : GET /api/v1/me/profile. Aucun userId n'est deviné côté client.
 * Si aucun profil n'est lié, `needsOnboarding = true` : le parcours d'accueil
 * (phase 7) appellera meApi.createOrLink(typePeau) avec un choix explicite.
 */
import { useCallback, useEffect, useState } from "react";
import { getUserRoles, isAuthenticated, logout as keycloakLogout } from "@/lib/keycloak";
import { meApi } from "@/lib/api";
import type { Utilisateur } from "@/lib/api";

/**
 * Émis après une liaison JIT réussie. Plusieurs composants utilisent `useAuth`
 * (RequireAuth, Dashboard, ...) avec un état local indépendant : sans cet
 * événement, le tableau de bord resterait affiché avec un profil vide alors
 * que POST /me/profile a bien créé le profil.
 */
export const PROFILE_LINKED_EVENT = "skinbeauty:profile-linked";

/**
 * Miroir du flag de keycloak.ts. Import dynamique volontaire : quand le flag
 * est absent, aucun nouveau symbole de `@/lib/keycloak` n'est accédé (les
 * tests historiques mockent ce module avec trois exports seulement).
 */
function bffConfigured(): boolean {
  const url = import.meta.env.VITE_BFF_URL;
  return typeof url === "string" && url.trim() !== "";
}

export interface AuthState {
  isLoggedIn: boolean;
  isAdmin: boolean;
  currentUser: Utilisateur | null;
  /** Vrai si le JWT est valide mais aucun profil n'est lié à son « sub ». */
  needsOnboarding: boolean;
  loading: boolean;
  /** Liaison JIT avec un type Fitzpatrick choisi explicitement par l'utilisateur. */
  linkProfile: (typePeau: string, nom?: string, prenom?: string) => Promise<void>;
  logout: () => Promise<void>;
}

export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>({
    isLoggedIn: false,
    isAdmin: false,
    currentUser: null,
    needsOnboarding: false,
    loading: true,
    linkProfile: async () => {},
    logout: async () => {},
  });

  const refresh = useCallback(async () => {
    if (bffConfigured()) {
      // Au montage (F5), le store mémoire est vide : le cookie BFF restaure
      // le JWT réel avant toute lecture du profil.
      try {
        const { restoreSessionFromBff } = await import("@/lib/keycloak");
        await restoreSessionFromBff();
      } catch {
        // BFF momentanément indisponible : on retombe sur le store mémoire.
      }
    }

    const loggedIn = isAuthenticated();
    if (!loggedIn) {
      setState((prev) => ({
        ...prev,
        isLoggedIn: false,
        isAdmin: false,
        currentUser: null,
        needsOnboarding: false,
        loading: false,
      }));
      return;
    }

    const admin = getUserRoles().includes("admin");
    try {
      const profile = await meApi.getProfile();
      setState((prev) => ({
        ...prev,
        isLoggedIn: true,
        isAdmin: admin,
        currentUser: profile,
        needsOnboarding: false,
        loading: false,
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      const nonLie = message.startsWith("404");
      setState((prev) => ({
        ...prev,
        isLoggedIn: true,
        isAdmin: admin,
        currentUser: null,
        needsOnboarding: nonLie,
        loading: false,
      }));
    }
  }, []);

  useEffect(() => {
    void refresh();
    if (typeof window === "undefined") return;
    const onProfileLinked = () => {
      void refresh();
    };
    window.addEventListener(PROFILE_LINKED_EVENT, onProfileLinked);
    return () => {
      window.removeEventListener(PROFILE_LINKED_EVENT, onProfileLinked);
    };
  }, [refresh]);

  const linkProfile = useCallback(async (typePeau: string, nom?: string, prenom?: string) => {
    const profile = await meApi.createOrLink(typePeau, nom, prenom);
    setState((prev) => ({
      ...prev,
      currentUser: profile,
      needsOnboarding: false,
    }));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(PROFILE_LINKED_EVENT));
    }
  }, []);

  const logout = useCallback(async () => {
    await keycloakLogout();
    setState((prev) => ({
      ...prev,
      isLoggedIn: false,
      isAdmin: false,
      currentUser: null,
      needsOnboarding: false,
    }));
  }, []);

  return { ...state, linkProfile, logout };
}
