/**
 * Couche API — communication avec les microservices SkinBeauty.
 *
 * En développement : appels directs vers les services (sans Gateway).
 * En production (via Gateway port 9999) : JWT Keycloak injecté automatiquement.
 *
 * Le token JWT est récupéré depuis keycloak.ts et injecté dans
 * chaque requête via le header Authorization: Bearer <token>.
 */

import { getAccessToken } from "./keycloak";

// URL de base selon l'environnement
// Si vide → on utilise des chemins relatifs (proxy Vite en dev)
const PROFIL_BASE = import.meta.env.VITE_PROFIL_API_URL ?? "";
const ROUTINE_BASE = import.meta.env.VITE_ROUTINE_API_URL ?? "";
// AI_BASE pointe sur la Gateway (proxy Vite `/api/v1/ai` en dev).
const AI_BASE = import.meta.env.VITE_AI_API_URL ?? "";

// ─── Types miroir des entités backend ────────────────────────────────────────

export interface Utilisateur {
  id: number;
  nom: string;
  prenom: string;
  email: string;
  typePeau: string;
  keycloakSubject?: string;
  lastUpdatedAt?: string;
}

export interface AnalyseCutanee {
  id: number;
  utilisateur: { id: number };
  score: number;
  ageReel: number;
  agePeau: number;
  dateAnalyse: string;
}

export interface AlerteConflit {
  id: number;
  utilisateurId: number;
  routineId: string;
  severite: string;
  detailsConflits: string[];
  /** Champ réel sérialisé par profil-ms (AlerteConflit.dateCreation). */
  dateCreation: string;
  /** Ancien alias rencontré dans les fixtures historiques — toléré à l'affichage. */
  dateAlerte?: string;
  /** Suivi de lecture persisté par profil-ms. */
  lu?: boolean;
}

/**
 * Formate la date d'une alerte sans afficher « Invalid Date ».
 * profil-ms renvoie `dateCreation` ; garder `dateAlerte` en repli évite de
 * casser les anciennes réponses/documents qui utilisaient cet alias.
 */
export function formatAlerteDate(
  alerte: Pick<AlerteConflit, "dateCreation" | "dateAlerte">,
): string {
  const raw = [alerte.dateCreation, alerte.dateAlerte].find(
    (value) => typeof value === "string" && value.trim() !== "",
  );
  if (!raw) return "—";
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString("fr-FR");
}

export interface RoutineStep {
  order: number;
  category: string;
  productName: string;
  activeIngredient: string;
  notes: string;
}

/** Étape à créer : l'ordre est calculé par routine-ms, jamais par le client. */
export type NewRoutineStep = Omit<RoutineStep, "order">;

export interface Conflict {
  ingredientA: string;
  ingredientB: string;
  severity: string;
  recommendation: string;
}

export interface Routine {
  id?: string;
  _id?: string;
  userId: number;
  skinType: string;
  amSteps: RoutineStep[];
  pmSteps: RoutineStep[];
  conflicts: Conflict[];
  generatedAt?: string;
  lastUpdatedAt?: string;
}

/** Suivi journalier persisté par routine-ms (collection routine_daily_progress). */
export interface RoutineProgressEntry {
  id?: string;
  userId: number;
  routineId: string;
  date: string;
  period: "AM" | "PM";
  completedStepOrders: number[];
  totalSteps: number;
  completed: boolean;
}

export interface UpsertRoutineProgress {
  date: string;
  period: "AM" | "PM";
  routineId: string;
  completedStepOrders: number[];
  totalSteps: number;
}

// ─── Helper fetch avec gestion d'erreur + injection JWT ──────────────────────

async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  // Récupération du token Keycloak (null si non connecté ou en mode dev)
  const token = await getAccessToken();

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options?.headers as Record<string, string>),
  };

  // Injection automatique du JWT si disponible
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(url, { ...options, headers });
  return parseJsonResponse<T>(res);
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`${res.status}: ${text}`);
  }
  // Les endpoints DELETE / PUT peuvent répondre 204 (ou un corps vide) :
  // res.json() leverait une SyntaxError alors que l'opération a réussi.
  if (res.status === 204) return undefined as T;
  const body = await res.text();
  return body ? (JSON.parse(body) as T) : (undefined as T);
}

/** Variante texte authentifiée (config-server /welcome renvoie du texte brut). */
async function apiFetchText(url: string, options?: RequestInit): Promise<string> {
  const token = await getAccessToken();
  const headers: Record<string, string> = {
    ...(options?.headers as Record<string, string>),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`${res.status}: ${text}`);
  }
  return res.text();
}

/**
 * Variante multipart : le navigateur doit poser lui-même le boundary de
 * Content-Type. Ajouter "application/json" casserait l'upload d'images.
 */
async function apiFetchForm<T>(url: string, body: FormData): Promise<T> {
  const token = await getAccessToken();
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const res = await fetch(url, { method: "POST", body, headers });
  return parseJsonResponse<T>(res);
}

// ═══════════════════════════════════════════════════════════════════════════════
// IDENTITÉ COURANTE (/api/v1/me) — remplace l'ancien matching par préfixe d'email
// ═══════════════════════════════════════════════════════════════════════════════

export const meApi = {
  /** Profil lié au « sub » du JWT. Aucun userId n'est transmis par le client. */
  getProfile: () => apiFetch<Utilisateur>(`${PROFIL_BASE}/api/v1/me/profile`),

  /** Liaison JIT idempotente (migration non destructive des lignes existantes). */
  createOrLink: (typePeau: string, nom?: string, prenom?: string) =>
    apiFetch<Utilisateur>(`${PROFIL_BASE}/api/v1/me/profile`, {
      method: "POST",
      body: JSON.stringify({ typePeau, nom, prenom }),
    }),

  updateProfile: (patch: Partial<Pick<Utilisateur, "nom" | "prenom" | "typePeau">>) =>
    apiFetch<Utilisateur>(`${PROFIL_BASE}/api/v1/me/profile`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
};

// ═══════════════════════════════════════════════════════════════════════════════
// ABONNEMENT / PAIEMENT (profil-ms) — catalogue serveur, identité par JWT
// ═══════════════════════════════════════════════════════════════════════════════

export interface BillingPlan {
  code: string;
  libelle: string;
  /** Montant catalogue, formaté côté serveur (BigDecimal JSON). */
  montant: number;
  devise: string;
  dureeJours: number;
  avantages: string[];
  premium: boolean;
}

export interface BillingSubscription {
  planCode: string;
  statut: string;
  /** Calculé côté backend à partir d'un abonnement actif et non expiré. */
  actif: boolean;
  premium: boolean;
  dateDebut: string | null;
  dateFin: string | null;
  annuleLe: string | null;
  renouvellementAnnule: boolean;
  fournisseur: string | null;
}

export interface BillingPayment {
  id: number;
  checkoutId: string;
  planCode: string;
  montant: number;
  devise: string;
  statut: string;
  fournisseur: string;
  referenceFournisseur: string | null;
  dateCreation: string;
  datePaiement: string | null;
}

export interface BillingCheckout {
  checkoutId: string;
  planCode: string;
  montant: number;
  devise: string;
  sandbox: boolean;
  instructions: string;
}

export const billingApi = {
  plans: () => apiFetch<BillingPlan[]>(`${PROFIL_BASE}/api/v1/billing/plans`),
  subscription: () => apiFetch<BillingSubscription>(`${PROFIL_BASE}/api/v1/billing/subscription`),
  payments: () => apiFetch<BillingPayment[]>(`${PROFIL_BASE}/api/v1/billing/payments`),

  /** Uniquement un code de plan : le montant et le statut sont serveur. */
  checkout: (planCode: string) =>
    apiFetch<BillingCheckout>(`${PROFIL_BASE}/api/v1/billing/checkout`, {
      method: "POST",
      body: JSON.stringify({ planCode }),
    }),

  /** Annule le renouvellement, pas l'accès déjà payé. */
  cancelRenewal: () =>
    apiFetch<BillingSubscription>(`${PROFIL_BASE}/api/v1/billing/subscription/cancel`, {
      method: "PATCH",
    }),
};

/** Lectures administratives : le rôle est vérifié à nouveau côté serveur. */
export const adminBillingApi = {
  subscriptions: () =>
    apiFetch<BillingSubscription[]>(`${PROFIL_BASE}/api/v1/admin/billing/subscriptions`),
  payments: () => apiFetch<BillingPayment[]>(`${PROFIL_BASE}/api/v1/admin/billing/payments`),
};

// ═══════════════════════════════════════════════════════════════════════════════
// UTILISATEURS (profil-ms)
// ═══════════════════════════════════════════════════════════════════════════════

export const utilisateurApi = {
  /** Liste tous les utilisateurs */
  getAll: () => apiFetch<Utilisateur[]>(`${PROFIL_BASE}/utilisateurs`),

  /** Un utilisateur par id */
  getById: (id: number) => apiFetch<Utilisateur>(`${PROFIL_BASE}/utilisateurs/${id}`),

  /** Créer un utilisateur */
  create: (u: Omit<Utilisateur, "id">) =>
    apiFetch<Utilisateur>(`${PROFIL_BASE}/utilisateurs`, {
      method: "POST",
      body: JSON.stringify(u),
    }),

  /** Modifier un utilisateur */
  update: (id: number, u: Partial<Utilisateur>) =>
    apiFetch<Utilisateur>(`${PROFIL_BASE}/utilisateurs/${id}`, {
      method: "PUT",
      body: JSON.stringify(u),
    }),

  /** Supprimer un utilisateur (JWT injecté comme pour tous les appels) */
  delete: (id: number) => apiFetch<void>(`${PROFIL_BASE}/utilisateurs/${id}`, { method: "DELETE" }),

  /** Mettre à jour le type de peau + publish sur profil_maj_queue */
  updateTypePeau: (id: number, typePeau: string) =>
    apiFetch<Utilisateur>(`${PROFIL_BASE}/utilisateurs/${id}/type-peau`, {
      method: "PUT",
      body: JSON.stringify({ typePeau }),
    }),

  /** Récupère la routine via Feign (appel synchrone profil-ms → routine-ms) */
  getRoutine: (id: number) => apiFetch<Routine>(`${PROFIL_BASE}/utilisateurs/${id}/routine`),

  /** Récupère les conflits via Feign */
  getConflits: (id: number) => apiFetch<Conflict[]>(`${PROFIL_BASE}/utilisateurs/${id}/conflits`),

  /** Régénère la routine via Feign */
  regenererRoutine: (id: number) =>
    apiFetch<Routine>(`${PROFIL_BASE}/utilisateurs/${id}/routine/regenerer`, {
      method: "POST",
    }),
};

// ═══════════════════════════════════════════════════════════════════════════════
// ANALYSES (profil-ms)
// ═══════════════════════════════════════════════════════════════════════════════

export const analyseApi = {
  getAll: () => apiFetch<AnalyseCutanee[]>(`${PROFIL_BASE}/analyses`),

  getById: (id: number) => apiFetch<AnalyseCutanee>(`${PROFIL_BASE}/analyses/${id}`),

  getByUtilisateur: (userId: number) =>
    apiFetch<AnalyseCutanee[]>(`${PROFIL_BASE}/analyses/utilisateur/${userId}`),

  /** Créer une analyse + publish sur analyse_terminee_queue */
  create: (analyse: {
    utilisateur: { id: number };
    score: number;
    ageReel: number;
    agePeau: number;
    dateAnalyse: string;
  }) =>
    apiFetch<AnalyseCutanee>(`${PROFIL_BASE}/analyses`, {
      method: "POST",
      body: JSON.stringify(analyse),
    }),

  /** Supprimer une analyse */
  delete: (id: number) =>
    apiFetch<void>(`${PROFIL_BASE}/analyses/${id}`, {
      method: "DELETE",
    }),
};

// ═══════════════════════════════════════════════════════════════════════════════
// ALERTES (profil-ms)
// ═══════════════════════════════════════════════════════════════════════════════

export const alerteApi = {
  getAll: () => apiFetch<AlerteConflit[]>(`${PROFIL_BASE}/alertes`),

  getByUtilisateur: (userId: number) =>
    apiFetch<AlerteConflit[]>(`${PROFIL_BASE}/alertes/utilisateur/${userId}`),

  /** L'identité reste dans le JWT : aucun userId n'est envoyé au serveur. */
  markAsRead: (id: number) =>
    apiFetch<AlerteConflit>(`/api/v1/alertes/${id}/read`, { method: "PATCH" }),

  markAllAsRead: () => apiFetch<number>(`/api/v1/alertes/read-all`, { method: "PATCH" }),
};

// ═══════════════════════════════════════════════════════════════════════════════
// ROUTINES (routine-ms direct)
// ═══════════════════════════════════════════════════════════════════════════════

export const routineApi = {
  getAll: () => apiFetch<Routine[]>(`${ROUTINE_BASE}/routines`),

  getById: (id: string) => apiFetch<Routine>(`${ROUTINE_BASE}/routines/${id}`),

  getByUserId: (userId: number) => apiFetch<Routine>(`${ROUTINE_BASE}/routines/user/${userId}`),

  getConflicts: (userId: number) =>
    apiFetch<Conflict[]>(`${ROUTINE_BASE}/routines/user/${userId}/conflicts`),

  generate: (payload: {
    userId: number;
    skinType: string;
    skinScore: number;
    realAge: number;
    skinAge: number;
  }) =>
    apiFetch<Routine>(`${ROUTINE_BASE}/routines/generate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  /** Mettre à jour les étapes AM ou PM + recalcul des conflits */
  updateSteps: (userId: number, period: "AM" | "PM", steps: RoutineStep[]) =>
    apiFetch<Routine>(`${ROUTINE_BASE}/routines/user/${userId}/steps`, {
      method: "PUT",
      body: JSON.stringify({ period, steps }),
    }),

  /** Ajoute une étape ; l'ordre est calculé côté backend. */
  addStep: (userId: number, period: "AM" | "PM", step: NewRoutineStep) =>
    apiFetch<Routine>(`${ROUTINE_BASE}/routines/user/${userId}/steps`, {
      method: "POST",
      body: JSON.stringify({
        period,
        category: step.category,
        productName: step.productName,
        activeIngredient: step.activeIngredient,
        notes: step.notes,
      }),
    }),

  /** Supprime l'étape à cet ordre ; `period` lève l'ambiguïté AM/PM. */
  deleteStep: (userId: number, order: number, period?: "AM" | "PM") =>
    apiFetch<Routine>(
      `${ROUTINE_BASE}/routines/user/${userId}/steps/${order}${period ? `?period=${period}` : ""}`,
      { method: "DELETE" },
    ),

  delete: (userId: number) =>
    apiFetch<{ message: string }>(`${ROUTINE_BASE}/routines/user/${userId}`, {
      method: "DELETE",
    }),

  /** Lit le suivi du jour pour une période ; les cases reviennent du backend. */
  getProgress: (userId: number, date: string, period: "AM" | "PM") =>
    apiFetch<RoutineProgressEntry[]>(
      `${ROUTINE_BASE}/routines/user/${userId}/progress?date=${encodeURIComponent(date)}&period=${period}`,
    ),

  /** Persiste les étapes accomplies ; le backend recalcule `completed`. */
  upsertProgress: (userId: number, payload: UpsertRoutineProgress) =>
    apiFetch<RoutineProgressEntry>(`${ROUTINE_BASE}/routines/user/${userId}/progress`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  health: () => apiFetch<{ status: string; service: string }>(`${ROUTINE_BASE}/health`),
};

// ═══════════════════════════════════════════════════════════════════════════════
// CONFIG-SERVER welcome
// ═══════════════════════════════════════════════════════════════════════════════

export const configApi = {
  getWelcome: () => apiFetchText(`${PROFIL_BASE}/welcome`),
};

// ═══════════════════════════════════════════════════════════════════════════════
// ASSISTANT IA (Gateway → ai-service) — miroir des DTO camelCase du backend
// ═══════════════════════════════════════════════════════════════════════════════

export interface AiCitation {
  sourceId: string;
  title: string;
  chunkId: string;
  score: number;
  extrait: string;
}

export interface AiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  language: string;
  createdAt: string;
  citations: AiCitation[];
  toolCalls: Array<{ name: string; decision: string; reason?: string; resultSummary?: string }>;
}

export interface AiConversation {
  id: string;
  title: string;
  language: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
  messageCount: number;
  messages?: AiMessage[];
}

export interface AiConversationPage {
  items: AiConversation[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  links: { self: string; next: string | null; prev: string | null };
}

export interface AiChatResponse {
  conversationId: string;
  messageId: string;
  answer: string;
  language: string;
  status: "ANSWER" | "REFUSAL" | "REFERRAL" | "INSUFFICIENT_EVIDENCE";
  citations: AiCitation[];
  limitations: string[];
  modelVersion: string;
  degraded: boolean;
  toolCalls: Array<{ name: string; decision: string }>;
  devMode: boolean;
  safetyReasons: string[];
}

export interface AiVisionQualityCheck {
  name: string;
  passed: boolean | null;
  detail: string;
}

/** Miroir du contrat QUALITY_ONLY : aucun score, pathologie ou âge de peau. */
export interface AiVisionResponse {
  analysisId: string;
  status: "QUALITY_ONLY";
  imageQuality: {
    status: "ACCEPTED" | "REJECTED" | "PARTIAL";
    checks: AiVisionQualityCheck[];
    warnings: string[];
  };
  detectedFeatures: unknown[];
  confidence: null;
  modelVersion: "none";
  limitations: string[];
  explanation: string;
  recommendations: string[];
  questionReceived: boolean;
  questionStatus: "NOT_INTERPRETED";
  createdAt: string;
  devMode: boolean;
}

export interface AnalyzeVisionInput {
  images: File[];
  consent: boolean;
  question?: string;
  language?: string;
  analysisId?: string;
}

export const aiApi = {
  /** Le `sub` est déduit côté backend du JWT : aucun userId n'est transmis. */
  chat: (payload: { conversationId?: string; message: string; language?: string }) =>
    apiFetch<AiChatResponse>(`${AI_BASE}/api/v1/ai/chat`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  /**
   * Contrôle qualité d'images uniquement. La question est transmise pour la UX
   * mais le backend la marque explicitement NOT_INTERPRETED.
   */
  analyzeVision: ({
    images,
    consent,
    question,
    language = "fr",
    analysisId,
  }: AnalyzeVisionInput) => {
    const body = new FormData();
    images.forEach((image) => body.append("files", image, image.name));
    body.append("imageConsent", String(consent));
    body.append("language", language);
    if (question?.trim()) body.append("question", question.trim());
    if (analysisId) body.append("analysisId", analysisId);
    return apiFetchForm<AiVisionResponse>(`${AI_BASE}/api/v1/ai/vision/analyze`, body);
  },

  listConversations: (archived = false, page = 1, pageSize = 20) =>
    apiFetch<AiConversationPage>(
      `${AI_BASE}/api/v1/ai/conversations?page=${page}&pageSize=${pageSize}&archived=${archived}`,
    ),

  createConversation: (payload: { title?: string; language?: string }) =>
    apiFetch<AiConversation>(`${AI_BASE}/api/v1/ai/conversations`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getConversation: (id: string) =>
    apiFetch<AiConversation>(`${AI_BASE}/api/v1/ai/conversations/${encodeURIComponent(id)}`),

  setArchived: (id: string, archived: boolean) =>
    apiFetch<AiConversation>(
      `${AI_BASE}/api/v1/ai/conversations/${encodeURIComponent(id)}/archive`,
      {
        method: "PATCH",
        body: JSON.stringify({ archived }),
      },
    ),

  deleteConversation: (id: string) =>
    apiFetch<void>(`${AI_BASE}/api/v1/ai/conversations/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
};
