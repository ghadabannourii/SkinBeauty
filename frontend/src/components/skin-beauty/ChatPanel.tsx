/**
 * Assistant conversationnel — UI branchée sur `/api/v1/ai/**` via la Gateway.
 *
 * Aucune réponse n'est fabriquée côté navigateur : le message part vers
 * ai-service avec le JWT du sub, et les réponses (y compris refus, orientation
 * et citations) sont celles renvoyées par le backend. Le chargement d'une
 * conversation relit les messages persistés, pas un état local inventé.
 */
import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  Image as ImageIcon,
  Loader2,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  aiApi,
  type AiCitation,
  type AiConversation,
  type AiVisionResponse,
  type AnalyzeVisionInput,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AiMarkdown } from "./AiMarkdown";

interface DisplayMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  status?: string;
  citations?: AiCitation[];
  vision?: AiVisionResponse;
}

const STATUS_LABEL: Record<string, string> = {
  ANSWER: "Réponse sourcée",
  REFUSAL: "Refus de sécurité",
  REFERRAL: "Orientation vers un professionnel",
  INSUFFICIENT_EVIDENCE: "Preuves insuffisantes",
  QUALITY_ONLY: "Contrôle qualité image",
};

const MAX_VISION_FILES = 5;
const MAX_VISION_BYTES = 5_000_000;
const VISION_TYPES = ["image/png", "image/jpeg"];

function visionSelectionError(files: File[]): string | null {
  if (files.length === 0) return "Sélectionnez au moins une image.";
  if (files.length > MAX_VISION_FILES) return "5 images maximum.";
  if (files.some((file) => !VISION_TYPES.includes(file.type))) {
    return "Seuls les PNG et JPEG sont acceptés.";
  }
  if (files.some((file) => file.size > MAX_VISION_BYTES)) {
    return "Chaque image doit faire moins de 5 Mo.";
  }
  return null;
}

/** Contenu construit uniquement à partir du DTO renvoyé par ai-service. */
function visionMessageContent(response: AiVisionResponse): string {
  const lines = [
    response.explanation,
    `Qualité de l'image : ${response.imageQuality.status}.`,
    ...response.imageQuality.warnings.map((warning) => `Avertissement : ${warning}`),
    ...response.limitations.map((limitation) => `Limite : ${limitation}`),
    ...response.recommendations.map((recommendation) => `Recommandation : ${recommendation}`),
  ];
  return lines.join("\n\n");
}

function VisionDetails({ result }: { result: AiVisionResponse }) {
  return (
    <div className="mt-3 space-y-2 border-t border-border/50 pt-2 text-xs">
      <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
        Qualité {result.imageQuality.status} · analyse {result.analysisId}
      </p>
      <ul className="space-y-1">
        {result.imageQuality.checks.map((check) => (
          <li key={check.name}>
            {check.name} :{" "}
            {check.passed === null ? "non mesuré" : check.passed ? "OK" : "à corriger"} —{" "}
            {check.detail}
          </li>
        ))}
      </ul>
      {result.questionReceived && (
        <p className="font-mono text-[10px] uppercase tracking-widest text-rose">
          Question non interprétée ({result.questionStatus})
        </p>
      )}
    </div>
  );
}

export function ChatPanel() {
  const queryClient = useQueryClient();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [input, setInput] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [visionFiles, setVisionFiles] = useState<File[]>([]);
  const [visionQuestion, setVisionQuestion] = useState("");
  const [visionConsent, setVisionConsent] = useState(false);
  const [visionError, setVisionError] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Array<{ name: string; url: string | null }>>([]);

  useEffect(() => {
    const canPreview =
      typeof URL.createObjectURL === "function" && typeof URL.revokeObjectURL === "function";
    const created = visionFiles.map((file) => ({
      name: file.name,
      url: canPreview ? URL.createObjectURL(file) : null,
    }));
    setPreviews(created);
    return () => {
      if (canPreview) {
        created.forEach(({ url }) => {
          if (url) URL.revokeObjectURL(url);
        });
      }
    };
  }, [visionFiles]);

  const conversations = useQuery({
    queryKey: ["ai-conversations", showArchived],
    queryFn: () => aiApi.listConversations(showArchived),
    retry: 1,
  });

  const refreshConversations = () => {
    void queryClient.invalidateQueries({ queryKey: ["ai-conversations"] });
  };

  const chat = useMutation({
    mutationFn: (message: string) =>
      aiApi.chat({
        ...(conversationId ? { conversationId } : {}),
        message,
        language: "fr",
      }),
    onSuccess: (response) => {
      setConversationId(response.conversationId);
      setMessages((current) => [
        ...current,
        {
          id: response.messageId,
          role: "assistant",
          content: response.answer,
          status: response.status,
          citations: response.citations,
        },
      ]);
      refreshConversations();
    },
    onError: (error: Error) => toast.error(`Erreur : ${error.message}`),
  });

  const vision = useMutation({
    mutationFn: (payload: AnalyzeVisionInput) => aiApi.analyzeVision(payload),
    onSuccess: (response) => {
      setMessages((current) => [
        ...current,
        {
          id: `vision-user-${Date.now()}`,
          role: "user",
          content: response.questionReceived
            ? "Images transmises pour contrôle qualité (question non interprétée)."
            : "Images transmises pour contrôle qualité.",
        },
        {
          id: response.analysisId,
          role: "assistant",
          content: visionMessageContent(response),
          status: response.status,
          vision: response,
        },
      ]);
      setVisionError(null);
      setVisionFiles([]);
      setVisionQuestion("");
      setVisionConsent(false);
    },
    onError: (error: Error) => setVisionError(error.message),
  });

  const openConversation = useMutation({
    mutationFn: (id: string) => aiApi.getConversation(id),
    onSuccess: (conversation) => {
      setConversationId(conversation.id);
      setMessages(
        (conversation.messages ?? []).map((message) => ({
          id: message.id,
          role: message.role === "assistant" ? "assistant" : "user",
          content: message.content,
          citations: message.citations,
        })),
      );
    },
    onError: (error: Error) => toast.error(`Erreur : ${error.message}`),
  });

  const archive = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      aiApi.setArchived(id, archived),
    onSuccess: () => {
      if (showArchived) {
        setConversationId(null);
        setMessages([]);
      }
      toast.success("Conversation archivée");
      refreshConversations();
    },
    onError: (error: Error) => toast.error(`Erreur : ${error.message}`),
  });

  const remove = useMutation({
    mutationFn: (id: string) => aiApi.deleteConversation(id),
    onSuccess: (_, id) => {
      if (conversationId === id) {
        setConversationId(null);
        setMessages([]);
      }
      toast.success("Conversation supprimée");
      refreshConversations();
    },
    onError: (error: Error) => toast.error(`Erreur : ${error.message}`),
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = input.trim();
    if (!text || chat.isPending) return;
    setMessages((current) => [
      ...current,
      { id: `local-${Date.now()}`, role: "user", content: text },
    ]);
    setInput("");
    chat.mutate(text);
  };

  const handleVisionSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (vision.isPending) return;
    const selectionError = visionSelectionError(visionFiles);
    if (selectionError) {
      setVisionError(selectionError);
      return;
    }
    if (!visionConsent) {
      setVisionError("Consentement image explicite requis.");
      return;
    }
    setVisionError(null);
    vision.mutate({
      images: visionFiles,
      consent: visionConsent,
      question: visionQuestion,
      language: "fr",
    });
  };

  const startNew = () => {
    setConversationId(null);
    setMessages([]);
    setInput("");
    setVisionFiles([]);
    setVisionQuestion("");
    setVisionConsent(false);
    setVisionError(null);
  };

  const toggleArchive = (conversation: AiConversation) => {
    archive.mutate({ id: conversation.id, archived: !conversation.archivedAt });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      <aside className="glass rounded-3xl border border-border/60 p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-serif text-xl">Conversations</h2>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={startNew}
            aria-label="Nouvelle conversation"
          >
            <Plus className="size-4" />
          </Button>
        </div>

        <button
          type="button"
          className="mt-3 text-[10px] font-mono uppercase tracking-widest text-muted-foreground hover:text-rose"
          onClick={() => setShowArchived((value) => !value)}
        >
          {showArchived ? "Voir les actives" : "Voir les archivées"}
        </button>

        {conversations.isLoading && (
          <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Chargement…
          </p>
        )}
        {conversations.isError && (
          <p className="mt-4 flex items-start gap-2 text-sm text-rose">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {(conversations.error as Error).message}
          </p>
        )}
        {conversations.data?.items.length === 0 && !conversations.isLoading && (
          <p className="mt-4 text-sm text-muted-foreground">Aucune conversation pour le moment.</p>
        )}

        <ul className="mt-4 space-y-2">
          {(conversations.data?.items ?? []).map((conversation) => (
            <li key={conversation.id} className="rounded-xl border border-border/60 p-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left text-sm hover:text-rose"
                  onClick={() => openConversation.mutate(conversation.id)}
                >
                  {conversation.title}
                </button>
                <button
                  type="button"
                  onClick={() => toggleArchive(conversation)}
                  aria-label={conversation.archivedAt ? "Désarchiver" : "Archiver"}
                  className="text-muted-foreground hover:text-rose"
                >
                  <Archive className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => remove.mutate(conversation.id)}
                  aria-label="Supprimer"
                  className="text-muted-foreground hover:text-rose"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
              <p className="mt-1 text-[10px] font-mono text-muted-foreground">
                {conversation.messageCount} message(s)
              </p>
            </li>
          ))}
        </ul>
      </aside>

      <section className="glass flex min-h-[60vh] flex-col rounded-3xl border border-border/60 p-6">
        <div className="flex-1 space-y-4 overflow-y-auto" aria-live="polite">
          {messages.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Posez une question cosmétique générale. L'assistant refuse les diagnostics et
              n'invente aucune source.
            </p>
          )}
          {messages.map((message) => (
            <article
              key={message.id}
              className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                message.role === "user"
                  ? "ml-auto bg-rose/15 text-foreground"
                  : "mr-auto border border-border/60 bg-background/50"
              }`}
            >
              <p className="mb-1 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                {message.role === "user"
                  ? "Vous"
                  : (STATUS_LABEL[message.status ?? ""] ?? "Assistant")}
              </p>
              <AiMarkdown
                content={message.content}
                className="[&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-5"
              />
              {message.vision && <VisionDetails result={message.vision} />}
              {message.citations && message.citations.length > 0 && (
                <ul className="mt-2 space-y-1 border-t border-border/50 pt-2 text-xs text-muted-foreground">
                  {message.citations.map((citation) => (
                    <li key={`${citation.sourceId}-${citation.chunkId}`}>
                      Source : {citation.title} — {citation.sourceId}
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}
          {chat.isPending && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Réponse en cours…
            </p>
          )}
          {vision.isPending && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Contrôle qualité en cours…
            </p>
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="mt-6 flex items-end gap-3 border-t border-border/60 pt-5"
        >
          <Textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Posez votre question cosmétique…"
            maxLength={4000}
            aria-label="Message"
            className="resize-none"
          />
          <Button type="submit" disabled={chat.isPending || input.trim().length === 0}>
            {chat.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Send className="size-4" />
            )}
            Envoyer
          </Button>
        </form>

        <form
          onSubmit={handleVisionSubmit}
          aria-label="Contrôle qualité d'image"
          className="mt-5 space-y-3 border-t border-border/60 pt-5"
        >
          <div className="flex items-center gap-2">
            <ImageIcon className="size-4 text-rose" />
            <h3 className="font-serif text-lg">Contrôle qualité d’image</h3>
          </div>
          <p className="text-xs text-muted-foreground">
            PNG ou JPEG, 5 images maximum. Seule la qualité est vérifiée : aucun diagnostic, score
            ou âge de peau n’est produit.
          </p>
          <input
            type="file"
            accept="image/png,image/jpeg"
            multiple
            aria-label="Images à analyser"
            onChange={(event) => {
              setVisionFiles(Array.from(event.target.files ?? []));
              setVisionError(null);
            }}
            className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-lg file:border file:border-border/60 file:bg-background/50 file:px-3 file:py-1.5 file:text-foreground"
          />
          {previews.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Aperçu des images sélectionnées">
              {previews.map((preview, index) => (
                <li
                  key={`${preview.name}-${index}`}
                  className="flex items-center gap-2 rounded-xl border border-border/60 p-1.5 text-[10px]"
                >
                  {preview.url && (
                    <img
                      src={preview.url}
                      alt={`Aperçu de ${preview.name}`}
                      className="size-10 rounded-lg object-cover"
                    />
                  )}
                  <span className="max-w-[9rem] truncate">{preview.name}</span>
                </li>
              ))}
            </ul>
          )}
          <Textarea
            value={visionQuestion}
            onChange={(event) => setVisionQuestion(event.target.value)}
            placeholder="Question facultative (non interprétée)…"
            maxLength={500}
            aria-label="Question (non interprétée)"
            className="resize-none"
          />
          <label className="flex items-start gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={visionConsent}
              onChange={(event) => {
                setVisionConsent(event.target.checked);
                setVisionError(null);
              }}
              className="mt-0.5"
            />
            J’autorise le traitement temporaire de ces images pour le contrôle de qualité.
          </label>
          {visionError && (
            <p role="alert" className="flex items-start gap-2 text-xs text-rose">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              {visionError}
            </p>
          )}
          <Button type="submit" disabled={vision.isPending}>
            {vision.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ImageIcon className="size-4" />
            )}
            Analyser la qualité
          </Button>
        </form>

        <p className="mt-3 text-[10px] text-muted-foreground">
          Cet assistant donne des informations cosmétiques générales : il ne constitue pas un
          diagnostic et ne remplace pas un dermatologue.
        </p>
      </section>
    </div>
  );
}
