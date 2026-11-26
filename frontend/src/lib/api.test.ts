import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAccessToken } from "./keycloak";
import {
  adminBillingApi,
  aiApi,
  alerteApi,
  billingApi,
  configApi,
  formatAlerteDate,
  meApi,
  routineApi,
  utilisateurApi,
} from "./api";

vi.mock("./keycloak", () => ({
  getAccessToken: vi.fn(),
}));

const tokenMock = vi.mocked(getAccessToken);
const fetchMock = vi.fn();

describe("couche API — transport et identité", () => {
  beforeEach(() => {
    tokenMock.mockResolvedValue("jwt-de-test");
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockReset();
  });

  it("gère une réponse 204 sans lever de SyntaxError sur res.json()", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await expect(utilisateurApi.delete(3)).resolves.toBeUndefined();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/utilisateurs/3");
    expect(init.method).toBe("DELETE");
  });

  it("injecte le JWT sur DELETE (anciennement appel fetch brut sans token)", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await utilisateurApi.delete(3);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt-de-test");
  });

  it("meApi.updateProfile persiste nom/prénom/Fitzpatrick sans envoyer d'identifiant", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: 7, nom: "Dupont", prenom: "Marie", typePeau: "III" }), {
        status: 200,
      }),
    );

    const profil = await meApi.updateProfile({ nom: "Dupont", prenom: "Marie", typePeau: "III" });

    expect(profil.typePeau).toBe("III");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/me/profile");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body as string)).toEqual({
      nom: "Dupont",
      prenom: "Marie",
      typePeau: "III",
    });
  });

  it("lève une erreur lisible sur une réponse en échec", async () => {
    fetchMock.mockResolvedValue(new Response("accès refusé", { status: 403 }));

    await expect(meApi.getProfile()).rejects.toThrow("403: accès refusé");
  });

  it("getWelcome renvoie du texte brut et reste authentifié", async () => {
    fetchMock.mockResolvedValue(new Response("Bienvenue", { status: 200 }));

    await expect(configApi.getWelcome()).resolves.toBe("Bienvenue");

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt-de-test");
  });

  it("meApi n'envoie AUCUN userId : l'identité vient du JWT côté backend", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: 7, typePeau: "III" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const profil = await meApi.getProfile();

    expect(profil.id).toBe(7);
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toBe("/api/v1/me/profile");
  });

  it("lit le suivi journalier avec filtres date/period explicites", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify([]), { status: 200 }));

    await routineApi.getProgress(7, "2026-11-26", "AM");

    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toBe("/routines/user/7/progress?date=2026-11-26&period=AM");
  });

  it("persiste les ordres accomplis sans envoyer de userId dans le corps", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ completed: true }), { status: 201 }));

    await routineApi.upsertProgress(7, {
      date: "2026-11-26",
      period: "PM",
      routineId: "routine-id",
      completedStepOrders: [1, 2],
      totalSteps: 2,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/routines/user/7/progress");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      date: "2026-11-26",
      period: "PM",
      routineId: "routine-id",
      completedStepOrders: [1, 2],
      totalSteps: 2,
    });
  });

  it("aiApi.chat passe par la Gateway et n'envoie aucun userId", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          conversationId: "conv-1",
          messageId: "m-1",
          answer: "...",
          status: "ANSWER",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await aiApi.chat({ conversationId: "conv-1", message: "Question", language: "fr" });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/ai/chat");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      conversationId: "conv-1",
      message: "Question",
      language: "fr",
    });
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt-de-test");
  });

  it("aiApi.analyzeVision envoie un FormData signé sans Content-Type JSON", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          analysisId: "v-1",
          status: "QUALITY_ONLY",
          questionReceived: true,
          questionStatus: "NOT_INTERPRETED",
        }),
        { status: 200 },
      ),
    );
    const image = new File(["png"], "photo.png", { type: "image/png" });

    const response = await aiApi.analyzeVision({
      images: [image],
      consent: true,
      question: "  Est-ce un bouton ?  ",
      language: "fr",
    });

    expect(response.status).toBe("QUALITY_ONLY");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/ai/vision/analyze");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer jwt-de-test");
    expect(headers["Content-Type"]).toBeUndefined();

    const body = init.body as FormData;
    expect(body.get("files")).toBeInstanceOf(File);
    expect(body.get("imageConsent")).toBe("true");
    expect(body.get("language")).toBe("fr");
    expect(body.get("question")).toBe("Est-ce un bouton ?");
    expect(body.get("analysisId")).toBeNull();
  });

  it("aiApi.analyzeVision n'envoie pas de champ question vide", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ status: "QUALITY_ONLY" }), { status: 200 }),
    );

    await aiApi.analyzeVision({
      images: [new File(["png"], "photo.png", { type: "image/png" })],
      consent: true,
      question: "   ",
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.body as FormData).get("question")).toBeNull();
  });

  it("aiApi liste, archive et supprime via les contrats /api/v1/ai", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));

    await aiApi.listConversations(true, 2, 10);

    const [listUrl] = fetchMock.mock.calls[0] as [string];
    expect(listUrl).toBe("/api/v1/ai/conversations?page=2&pageSize=10&archived=true");

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: "conv-1", archivedAt: "2026-11-26T00:00:00Z" }), {
        status: 200,
      }),
    );
    await aiApi.setArchived("conv/1", true);
    const [archiveUrl, archiveInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(archiveUrl).toBe("/api/v1/ai/conversations/conv%2F1/archive");
    expect(archiveInit.method).toBe("PATCH");
    expect(JSON.parse(archiveInit.body as string)).toEqual({ archived: true });

    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await aiApi.deleteConversation("conv-1");
    const [deleteUrl, deleteInit] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(deleteUrl).toBe("/api/v1/ai/conversations/conv-1");
    expect(deleteInit.method).toBe("DELETE");
  });

  it("formate la date d'alerte renvoyée par profil-ms (dateCreation)", () => {
    const raw = "2026-11-25T23:45:30.068447";

    expect(formatAlerteDate({ dateCreation: raw })).toBe(new Date(raw).toLocaleString("fr-FR"));
  });

  it("accepte l'ancien alias dateAlerte et ne renvoie jamais Invalid Date", () => {
    const raw = "2026-11-25T23:21:46.737052";

    expect(formatAlerteDate({ dateCreation: "", dateAlerte: raw })).toBe(
      new Date(raw).toLocaleString("fr-FR"),
    );
    expect(formatAlerteDate({ dateCreation: "", dateAlerte: "pas-une-date" })).toBe("—");
  });

  it("marque une alerte comme lue sans envoyer de userId", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: 4, lu: true }), { status: 200 }));

    const alerte = await alerteApi.markAsRead(4);

    expect(alerte.lu).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/alertes/4/read");
    expect(init.method).toBe("PATCH");
    expect(init.body).toBeUndefined();
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt-de-test");
  });

  it("marque toutes les alertes du propriétaire comme lues", async () => {
    fetchMock.mockResolvedValue(new Response("3", { status: 200 }));

    await expect(alerteApi.markAllAsRead()).resolves.toBe(3);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/alertes/read-all");
    expect(init.method).toBe("PATCH");
  });
});

describe("couche API — abonnement et paiements", () => {
  beforeEach(() => {
    tokenMock.mockResolvedValue("jwt-de-test");
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockReset();
  });

  it("lit les plans, l'abonnement et l'historique depuis le catalogue serveur", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify([]), { status: 200 })),
    );

    await billingApi.plans();
    await billingApi.subscription();
    await billingApi.payments();

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/v1/billing/plans",
      "/api/v1/billing/subscription",
      "/api/v1/billing/payments",
    ]);
    for (const [, init] of fetchMock.mock.calls as [string, RequestInit][]) {
      expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt-de-test");
    }
  });

  it("le checkout n'envoie QUE le planCode : aucun montant ni statut venant du client", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          checkoutId: "chk-1",
          planCode: "PREMIUM_MONTHLY",
          montant: 9.99,
          devise: "EUR",
          sandbox: true,
          instructions: "Sandbox",
        }),
        { status: 200 },
      ),
    );

    const checkout = await billingApi.checkout("PREMIUM_MONTHLY");

    expect(checkout.sandbox).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/billing/checkout");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ planCode: "PREMIUM_MONTHLY" });
  });

  it("annule le renouvellement via PATCH sans toucher à l'accès payé", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ premium: true, renouvellementAnnule: true }), { status: 200 }),
    );

    const subscription = await billingApi.cancelRenewal();

    expect(subscription.renouvellementAnnule).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/billing/subscription/cancel");
    expect(init.method).toBe("PATCH");
    expect(init.body).toBeUndefined();
  });

  it("les lectures admin utilisent leurs propres endpoints protégés", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify([]), { status: 200 })),
    );

    await adminBillingApi.subscriptions();
    await adminBillingApi.payments();

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/v1/admin/billing/subscriptions",
      "/api/v1/admin/billing/payments",
    ]);
  });
});

describe("couche API — ajout et suppression d'étapes de routine", () => {
  beforeEach(() => {
    tokenMock.mockResolvedValue("jwt-de-test");
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockReset();
  });

  it("addStep envoie un corps plat sans ordre et retourne la routine mise à jour", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          userId: 7,
          amSteps: [{ order: 2, category: "serum" }],
          pmSteps: [],
          conflicts: [],
        }),
        { status: 201 },
      ),
    );

    const routine = await routineApi.addStep(7, "AM", {
      category: "serum",
      productName: "Sérum niacinamide",
      activeIngredient: "Niacinamide",
      notes: "Matin uniquement",
    });

    expect(routine.amSteps[0].order).toBe(2);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/routines/user/7/steps");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      period: "AM",
      category: "serum",
      productName: "Sérum niacinamide",
      activeIngredient: "Niacinamide",
      notes: "Matin uniquement",
    });
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt-de-test");
  });

  it("deleteStep transmet la période pour cibler AM ou PM", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ userId: 7, amSteps: [], pmSteps: [] }), {
        status: 200,
      }),
    );

    await routineApi.deleteStep(7, 3, "PM");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/routines/user/7/steps/3?period=PM");
    expect(init.method).toBe("DELETE");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt-de-test");
  });

  it("deleteStep sans période appelle l'endpoint nu et propage les erreurs", async () => {
    fetchMock.mockResolvedValue(new Response("Aucune étape AM à l'ordre 9", { status: 400 }));

    await expect(routineApi.deleteStep(7, 9)).rejects.toThrow("400: Aucune étape AM à l'ordre 9");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/routines/user/7/steps/9");
    expect(init.method).toBe("DELETE");
  });
});
