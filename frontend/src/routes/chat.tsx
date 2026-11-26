import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/skin-beauty/AppShell";
import { ChatPanel } from "@/components/skin-beauty/ChatPanel";

export const Route = createFileRoute("/chat")({
  head: () => ({
    meta: [
      { title: "Assistant IA — SkinBeauty" },
      {
        name: "description",
        content:
          "Assistant cosmétique sourcé, conversations persistées sous votre identité Keycloak.",
      },
    ],
  }),
  component: Chat,
});

function Chat() {
  return (
    <AppShell>
      <header className="mb-10">
        <p className="text-[10px] font-mono tracking-[0.3em] text-rose uppercase">
          Assistant DeepSkyn
        </p>
        <h1 className="mt-2 font-serif text-4xl italic">Parlez de votre peau 🌿</h1>
        <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
          Vos conversations sont enregistrées côté serveur sous le <code>sub</code> de votre token
          Keycloak. Aucun identifiant utilisateur n'est choisi dans l'interface.
        </p>
      </header>
      <ChatPanel />
    </AppShell>
  );
}
