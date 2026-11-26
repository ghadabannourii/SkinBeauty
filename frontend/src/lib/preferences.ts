/**
 * Préférences d'interface par compte.
 *
 * Le backend n'expose pas encore de champ `goals`/`skin` d'interface dans
 * `/api/v1/me/profile` : ces réglages restent locaux au navigateur, mais ils
 * sont désormais réellement persistés (plus un simple toast factice) et
 * isolés par identifiant Keycloak/profil.
 */

export const SKIN_TYPES = ["Dry", "Combination", "Oily", "Sensitive", "Normal"] as const;
export const BEAUTY_GOALS = [
  "Hydration",
  "Brightening",
  "Anti-aging",
  "Acne care",
  "Even tone",
  "Glow",
] as const;

export type SkinType = (typeof SKIN_TYPES)[number];
export type BeautyGoal = (typeof BEAUTY_GOALS)[number];

export interface UiPreferences {
  name: string;
  skin: SkinType;
  picked: BeautyGoal[];
}

export function preferencesKey(userId: number): string {
  return `skinbeauty:preferences:${userId}`;
}

export function readPreferences(userId: number, fallback: UiPreferences): UiPreferences {
  try {
    const raw = localStorage.getItem(preferencesKey(userId));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<UiPreferences>;
    return {
      name: typeof parsed.name === "string" && parsed.name.trim() ? parsed.name : fallback.name,
      skin: SKIN_TYPES.includes(parsed.skin as SkinType)
        ? (parsed.skin as SkinType)
        : fallback.skin,
      picked: Array.isArray(parsed.picked)
        ? parsed.picked.filter((goal): goal is BeautyGoal =>
            BEAUTY_GOALS.includes(goal as BeautyGoal),
          )
        : fallback.picked,
    };
  } catch {
    return fallback;
  }
}

export function writePreferences(userId: number, preferences: UiPreferences): void {
  localStorage.setItem(preferencesKey(userId), JSON.stringify(preferences));
}
