# FRONTEND_AUDIT — DeepSkyn / SkinBeauty

> Audit du code réel, Phase 1 le 2026-11-26 puis consolidé le 2026-11-26 après implémentation. Ce document remplace `docs/audit/FRONTEND_AUDIT.md` (obsolète : il affirmait à tort « pas de tests », « ROPC uniquement », « userId=1 »).
> Preuves : `frontend/src/**`, exécution réelle de `npm test` (**55 tests**, 11 fichiers), `npx tsc --noEmit`, `npm run lint` (6 avertissements préexistants, 0 erreur), `npm run build`. Les **51 tests** cités dans la Phase 1 sont antérieurs aux ajouts (API alertes, graphique).

## 1. Stack et routes réelles

React 19 + TypeScript 5.8 + TanStack Router/Start + Tailwind 4 + Vite 8 + Vitest 5.
Dix routes (`frontend/src/routeTree.gen.ts`) :

| Route | Fichier | Statut | Preuve |
|---|---|---|---|
| `/` | `src/routes/index.tsx` | `UI_ONLY` | Marketing statique : « 10k+ glowing women », « Dermatologist-backed », « Glow Score 84/100 », témoignages, boutons « Social 1..3 » sans action. |
| `/auth` | `src/routes/auth.tsx` | `IMPLEMENTED` | Authorization Code + PKCE S256 réels vers Keycloak ; ROPC uniquement si `VITE_ENABLE_ROPC_LOGIN=true`. |
| `/auth-callback` | `src/routes/auth-callback.tsx` | `IMPLEMENTED` | Consomme `code`/`state`, appelle `completeAuthorizationFlow`, navigue vers `/dashboard`. |
| `/dashboard` | `src/routes/dashboard.tsx` | `PARTIALLY_IMPLEMENTED` | Requêtes réelles `analyseApi.getByUtilisateur`, `alerteApi.getByUtilisateur` ; badges « Live sync », « Statut du jour », « Ce soir » codés en dur ; pas d'état loading/error. |
| `/analysis` | `src/routes/analysis.tsx` | `PARTIALLY_IMPLEMENTED` | CRUD réel `POST/GET/DELETE /analyses`, mais `score`, `ageReel`, `agePeau` saisis manuellement ; axe X désormais basé sur `dateAnalyse` (`analysis-chart.ts`, 2 tests). |
| `/routine` | `src/routes/routine.tsx` | `PARTIALLY_IMPLEMENTED` | Fetch, régénération, `PUT .../steps`, progression persistés. Pas d'ajout/suppression d'étape ; DnD souris uniquement ; `<button>` imbriqués. |
| `/onboarding` | `src/routes/onboarding.tsx` | `PARTIALLY_IMPLEMENTED` | Persiste `nom`/`prenom`/`typePeau` via `POST /api/v1/me/profile` ; allergies/objectifs/consentement non modélisés ; court-circuité par le formulaire minimal de `RequireAuth`. |
| `/chat` | `src/routes/chat.tsx`, `ChatPanel.tsx` | `PARTIALLY_IMPLEMENTED` | Chat réel, conversation rechargée/archivée/supprimée, citations, vision `QUALITY_ONLY`. Résultats vision non persistés. |
| `/notifications` | `src/routes/notifications.tsx` | `PARTIALLY_IMPLEMENTED` | Alertes réelles, filtrage par propriétaire et suivi de lecture câblé (`PATCH .../read`, `PATCH .../read-all`, 2 tests API) ; 5 « Rappels beauté » et dates relatives toujours inventés. |
| `/settings` | `src/routes/settings.tsx` | `PARTIALLY_IMPLEMENTED` | CRUD admin utilisateurs réel ; préférences personnelles (`name`, `skin`, `picked`) uniquement dans `localStorage`. |

**Routes absentes** (`MISSING`) : abonnement, checkout, résultat de paiement, admin dédié, comparaison d'analyses, gestion de la base de connaissances, audit/monitoring.

## 2. Ce qui est réellement câblé

- `src/lib/keycloak.ts` : PKCE S256, `state` + expiry, endpoint `/registrations`, refresh, logout, rôles décodés côté client (indication seulement).
- `src/lib/api.ts` : `apiFetch` injecte `Bearer <token>` ; `204` et corps vides gérés ; `apiFetchForm` sans `Content-Type` manuel ; `meApi` n'envoie **aucun** `userId` ; `alerteApi.markAsRead`/`markAllAsRead` sans `userId` non plus.
- `src/components/skin-beauty/RequireAuth.tsx` : garde réelle, aucun contenu privé avant résolution du `sub`.
- `src/components/skin-beauty/AiMarkdown.tsx` : Markdown GFM avec HTML brut neutralisé, liens `javascript:` non cliquables.
- `src/lib/analysis-chart.ts` : série temporelle triée à partir des `dateAnalyse` réelles, sans libellé `J1..J7`.
- Clients associés : `/api/v1/ai/**` via Gateway (order=0), `/utilisateurs`, `/analyses`, `/alertes`, `/routines` via proxy Vite (développement uniquement).

## 3. Faux « terminés » identifiés

1. **Onboarding riche non atteint** : `RequireAuth` intercepte `needsOnboarding` avec un formulaire Fitzpatrick minimal avant `/onboarding`.
2. **Préférences locales** : `settings.tsx::save()` → `writePreferences(...)`, toast « sur cet appareil ». `meApi.updateProfile` existe mais n'est pas utilisé.
3. **Dashboard partiellement statique** : « Live sync », « Statut du jour », « Voir routine », « Ce soir » non branchés.
4. **Rappels inventés** : `notifications.tsx` contient 5 entrées codées en dur ; les écritures d'alertes sont désormais branchées, mais ces rappels restent hors backend.
5. **Cohérence de suivi fictive** : « Cohérence de suivi » = `analyses.length * 25` ; indépendant de la chronologie réelle désormais affichée.
6. **Vision non persistée** : résultat `QUALITY_ONLY` ajouté à l'état local du chat, pas à une conversation/analyse.
7. **Landing** : chiffres et témoignages non sourcés ; à étiqueter comme illustration ou à retirer.

## 4. Qualité, accessibilité, états

- `<html lang="en">` (`__root.tsx`, `error-page.ts`) alors que l'UI est principalement en français.
- `Navbar.tsx` : liens `hidden md:flex`, aucun menu mobile.
- `routine.tsx` : DnD HTML5 uniquement (ni clavier ni tactile), `<button>` imbriqués invalides.
- `dashboard.tsx` / `notifications.tsx` : pas de rendu d'erreur de requête.
- Aucun `prefers-reduced-motion` détecté malgré les animations Framer Motion.
- Couverture Vitest centrée sur `api.ts`, `keycloak.ts`, `use-auth.ts`, `RequireAuth.tsx`, `analysis-chart.ts` ; les pages et `ChatPanel` ont des tests comportementaux mais sont hors collecte de couverture.

## 5. Correctifs apportés aux anciens audits

| Ancienne affirmation | Code réel |
|---|---|
| « aucun guard de route » | `RequireAuth.tsx` + tests `RequireAuth.test.tsx` |
| « pas de tests / script test » | `package.json` : `test`, `test:watch`, `test:coverage` ; 11 fichiers, 55 tests verts |
| « ROPC uniquement » | PKCE S256 par défaut, ROPC derrière un flag |
| « inscription factice » | `/protocol/openid-connect/registrations` Keycloak, testé dans `pkce.test.ts` |
| « userId=1 codé en dur » | identité issue de `/api/v1/me/profile` ; tests API dédiés |
| « progression locale uniquement » | `POST/GET /routines/user/:id/progress` persistant |
| « alertes jamais marquées comme lues » | `alerteApi.markAsRead` / `markAllAsRead` + mutations dans `notifications.tsx` |
| « axe J1..J7 synthétique » | `buildAnalysisChartData` à partir de `dateAnalyse`, testé |

## 6. Verdict

Le frontend n'est **pas une maquette** : auth, identité, analyses, routines, alertes, CRUD admin et chat IA sont branchés sur de vrais endpoints et testés. Restent `MISSING` : abonnement, paiement, administration large, RAG UI, audit UI ; et `PARTIALLY_IMPLEMENTED` : onboarding, profil, personnalisation, conflits, dashboard, notifications, vision. Le statut global des exigences est dans `docs/CDC_TRACEABILITY.md`.
