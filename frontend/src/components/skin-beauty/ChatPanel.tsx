/**
 * Assistant conversationnel — UI branchée sur `/api/v1/ai/**` via la Gateway.
 *
 * Aucune réponse n'est fabriquée côté navigateur : le message part vers
 * ai-service avec le JWT du sub, et les réponses (y compris refus, orientation
 * et citations) sont celles renvoyées par le backend. Le chargement d'une
 * conversation relit les messages persistés, pas un état local inventé.
 */
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Archive, Loader2, Plus, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { aiApi, type AiCitation, type AiConversation } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface DisplayMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  status?: string;
  citations?: AiCitation[];
}

const STATUS_LABEL: Record<string, string> = {
  ANSWER: "Réponse sourcée",
  REFUSAL: "Refus de sécurité",
  REFERRAL: "Orientation vers un professionnel",
  INSUFFICIENT_EVIDENCE: "Preuves insuffisantes",
};

export function ChatPanel() {
  const queryClient = useQueryClient();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [input, setInput] = useState("");
  const [showArchived, setShowArchived] = useState(false);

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

  const startNew = () => {
    setConversationId(null);
    setMessages([]);
    setInput("");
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
              <p className="whitespace-pre-wrap">{message.content}</p>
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
        <p className="mt-3 text-[10px] text-muted-foreground">
          Cet assistant donne des informations cosmétiques générales : il ne constitue pas un
          diagnostic et ne remplace pas un dermatologue.
        </p>
      </section>
    </div>
  );
}
