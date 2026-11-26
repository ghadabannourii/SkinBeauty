import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { ChatPanel } from "./ChatPanel";
import { aiApi } from "@/lib/api";

vi.mock("@/lib/api", () => ({
  aiApi: {
    chat: vi.fn(),
    listConversations: vi.fn(),
    getConversation: vi.fn(),
    setArchived: vi.fn(),
    deleteConversation: vi.fn(),
    analyzeVision: vi.fn(),
  },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const chat = vi.mocked(aiApi.chat);
const listConversations = vi.mocked(aiApi.listConversations);
const getConversation = vi.mocked(aiApi.getConversation);
const analyzeVision = vi.mocked(aiApi.analyzeVision);

const emptyPage = {
  items: [],
  page: 1,
  pageSize: 20,
  totalItems: 0,
  totalPages: 0,
  links: { self: "/api/v1/ai/conversations?page=1", next: null, prev: null },
};

const visionResponse = {
  analysisId: "v-1",
  status: "QUALITY_ONLY" as const,
  imageQuality: {
    status: "PARTIAL" as const,
    checks: [{ name: "format", passed: true, detail: "PNG reconnu." }],
    warnings: ["Contrôles de netteté indisponibles."],
  },
  detectedFeatures: [],
  confidence: null,
  modelVersion: "none" as const,
  limitations: ["Aucune donnée de santé n'est stockée ni journalisée."],
  explanation:
    "Analyse d'image indisponible : aucun modèle validé n'est déployé. Question reçue mais non interprétée : aucun diagnostic ni réponse à cette question n'est fourni.",
  recommendations: [],
  questionReceived: true,
  questionStatus: "NOT_INTERPRETED" as const,
  createdAt: "2026-11-26T12:00:00Z",
  devMode: false,
};

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ChatPanel />
    </QueryClientProvider>,
  );
}

describe("ChatPanel — conversations et réponses réelles du backend", () => {
  beforeEach(() => {
    chat.mockReset();
    listConversations.mockReset();
    getConversation.mockReset();
    analyzeVision.mockReset();
    vi.mocked(toast.error).mockReset();
    listConversations.mockResolvedValue(emptyPage);
  });

  it("envoie le message à /api/v1/ai/chat et affiche la réponse sourcée du backend", async () => {
    chat.mockResolvedValue({
      conversationId: "conv-1",
      messageId: "m-1",
      answer: "Réponse du backend",
      language: "fr",
      status: "ANSWER",
      citations: [
        {
          sourceId: "doc-1",
          title: "Fiche rétinol",
          chunkId: "c1",
          score: 0.9,
          extrait: "extrait",
        },
      ],
      limitations: [],
      modelVersion: "llama3.1:8b",
      degraded: false,
      toolCalls: [],
      devMode: false,
      safetyReasons: [],
    });
    const user = userEvent.setup();
    renderPanel();

    await user.type(screen.getByLabelText("Message"), "Question inoffensive");
    await user.click(screen.getByRole("button", { name: /envoyer/i }));

    await waitFor(() => expect(screen.getByText("Réponse du backend")).toBeInTheDocument());
    expect(chat).toHaveBeenCalledWith({ message: "Question inoffensive", language: "fr" });
    expect(screen.getByText(/Source : Fiche rétinol/)).toBeInTheDocument();
    expect(screen.getByText("Réponse sourcée")).toBeInTheDocument();
  });

  it("signale une erreur backend sans inventer de réponse", async () => {
    chat.mockRejectedValue(new Error("503: SERVICE_UNAVAILABLE"));
    const user = userEvent.setup();
    renderPanel();

    await user.type(screen.getByLabelText("Message"), "Question");
    await user.click(screen.getByRole("button", { name: /envoyer/i }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Erreur : 503: SERVICE_UNAVAILABLE"),
    );
    expect(screen.queryByText(/ne constitue pas un diagnostic/)).toBeInTheDocument();
  });

  it("recharge les messages persistés d'une conversation existante", async () => {
    listConversations.mockResolvedValue({
      ...emptyPage,
      items: [
        {
          id: "conv-1",
          title: "Conversation persistée",
          language: "fr",
          createdAt: "2026-11-26T00:00:00Z",
          updatedAt: "2026-11-26T00:00:00Z",
          messageCount: 2,
        },
      ],
      totalItems: 1,
    });
    getConversation.mockResolvedValue({
      id: "conv-1",
      title: "Conversation persistée",
      language: "fr",
      createdAt: "2026-11-26T00:00:00Z",
      updatedAt: "2026-11-26T00:00:00Z",
      messageCount: 2,
      messages: [
        {
          id: "m-1",
          role: "user",
          content: "Question persistée",
          language: "fr",
          createdAt: "2026-11-26T00:00:00Z",
          citations: [],
          toolCalls: [],
        },
        {
          id: "m-2",
          role: "assistant",
          content: "Réponse persistée",
          language: "fr",
          createdAt: "2026-11-26T00:00:01Z",
          citations: [],
          toolCalls: [],
        },
      ],
    });
    chat.mockResolvedValue({
      conversationId: "conv-1",
      messageId: "m-3",
      answer: "Suite",
      language: "fr",
      status: "ANSWER",
      citations: [],
      limitations: [],
      modelVersion: "llama3.1:8b",
      degraded: false,
      toolCalls: [],
      devMode: false,
      safetyReasons: [],
    });
    const user = userEvent.setup();
    renderPanel();

    await user.click(await screen.findByRole("button", { name: "Conversation persistée" }));
    await waitFor(() => expect(screen.getByText("Réponse persistée")).toBeInTheDocument());

    await user.type(screen.getByLabelText("Message"), "Suite");
    await user.click(screen.getByRole("button", { name: /envoyer/i }));
    // « Suite » apparaît deux fois : message utilisateur puis réponse backend.
    await waitFor(() => expect(screen.getAllByText("Suite").length).toBeGreaterThanOrEqual(2));
    expect(chat).toHaveBeenCalledWith({
      conversationId: "conv-1",
      message: "Suite",
      language: "fr",
    });
  });

  it("analyse les images sans jamais échoer la question non interprétée", async () => {
    analyzeVision.mockResolvedValue(visionResponse);
    const marker = "QUESTION_SENSIBLE_987";
    const user = userEvent.setup();
    renderPanel();
    const image = new File(["png"], "photo.png", { type: "image/png" });

    await user.upload(screen.getByLabelText("Images à analyser"), image);
    await user.type(screen.getByLabelText("Question (non interprétée)"), marker);
    await user.click(screen.getByLabelText(/J’autorise le traitement temporaire/));
    await user.click(screen.getByRole("button", { name: /analyser la qualité/i }));

    await waitFor(() => expect(screen.getByText(/Contrôle qualité image/)).toBeInTheDocument());
    expect(analyzeVision).toHaveBeenCalledWith({
      images: [image],
      consent: true,
      question: marker,
      language: "fr",
    });
    expect(document.body).not.toHaveTextContent(marker);
    expect(screen.getByText(/Question non interprétée/)).toBeInTheDocument();
    expect(screen.getByText(/Analyse d'image indisponible/)).toBeInTheDocument();
    expect(screen.getByText(/format : OK/)).toBeInTheDocument();
  });

  it("exige le consentement avant tout appel vision", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.upload(
      screen.getByLabelText("Images à analyser"),
      new File(["png"], "photo.png", { type: "image/png" }),
    );
    await user.click(screen.getByRole("button", { name: /analyser la qualité/i }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Consentement image explicite requis."),
    );
    expect(analyzeVision).not.toHaveBeenCalled();
  });

  it("affiche l'erreur backend sans inventer de résultat d'analyse", async () => {
    analyzeVision.mockRejectedValue(new Error("422: VALIDATION_ERROR"));
    const user = userEvent.setup();
    renderPanel();

    await user.upload(
      screen.getByLabelText("Images à analyser"),
      new File(["png"], "photo.png", { type: "image/png" }),
    );
    await user.click(screen.getByLabelText(/J’autorise le traitement temporaire/));
    await user.click(screen.getByRole("button", { name: /analyser la qualité/i }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("422: VALIDATION_ERROR"),
    );
    expect(
      screen.getByText(/Cet assistant donne des informations cosmétiques/),
    ).toBeInTheDocument();
  });
});
