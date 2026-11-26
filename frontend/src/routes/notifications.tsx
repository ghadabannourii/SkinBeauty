import { createFileRoute } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { Droplet, Heart, Sparkles, Bell, Sun, AlertTriangle, Loader2 } from "lucide-react";
import { AppShell } from "@/components/skin-beauty/AppShell";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { alerteApi, formatAlerteDate } from "@/lib/api";
import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/use-auth";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/notifications")({
  head: () => ({
    meta: [
      { title: "Alertes & Notifications — SkinBeauty" },
      { name: "description", content: "Alertes de conflits d'ingrédients reçues via RabbitMQ." },
    ],
  }),
  component: Notifications,
});

function Notifications() {
  const { isAdmin, currentUser, loading: authLoading } = useAuth();
  const [selectedUserId, setSelectedUserId] = useState<number | "all">("all");

  // Un utilisateur simple voit uniquement ses propres alertes
  useEffect(() => {
    if (!authLoading) {
      if (!isAdmin && currentUser) {
        setSelectedUserId(currentUser.id);
      }
      // admin : "all" par défaut
    }
  }, [authLoading, isAdmin, currentUser]);

  const { data: toutes = [], isLoading: loadingAll } = useQuery({
    queryKey: ["alertes-all"],
    queryFn: alerteApi.getAll,
    enabled: isAdmin && selectedUserId === "all",
    retry: 1,
  });

  const { data: alertesUser = [], isLoading: loadingUser } = useQuery({
    queryKey: ["alertes", selectedUserId],
    queryFn: () => alerteApi.getByUtilisateur(selectedUserId as number),
    enabled: typeof selectedUserId === "number",
    retry: 1,
  });

  const alertes = isAdmin && selectedUserId === "all" ? toutes : alertesUser;
  const isLoading = loadingAll || loadingUser;
  const queryClient = useQueryClient();

  // La vue agrégée admin n'autorise pas d'écriture sur les alertes d'autrui :
  // les actions de lecture ne sont proposées que sur la vue du propriétaire.
  const canMarkRead = typeof selectedUserId === "number";

  const invalidateAlertes = () => {
    void queryClient.invalidateQueries({ queryKey: ["alertes", selectedUserId] });
    void queryClient.invalidateQueries({ queryKey: ["alertes-all"] });
  };

  const markOne = useMutation({
    mutationFn: (id: number) => alerteApi.markAsRead(id),
    onSuccess: invalidateAlertes,
  });

  const markAll = useMutation({
    mutationFn: () => alerteApi.markAllAsRead(),
    onSuccess: invalidateAlertes,
  });

  // Notifications statiques (rappels beauté)
  const staticNotes = [
    {
      icon: Heart,
      c: "bg-rose/30",
      title: "Rituel AM complété",
      time: "Il y a 2h",
      body: "Vous avez terminé votre rituel du matin. Votre peau vous remercie.",
    },
    {
      icon: Sparkles,
      c: "bg-lavender/40",
      title: "Suggestion de routine",
      time: "Hier",
      body: "Basé sur votre progression, ajoutez un exfoliant doux deux fois par semaine.",
    },
    {
      icon: Sun,
      c: "bg-peach/40",
      title: "Rappel matin",
      time: "Hier",
      body: "N'oubliez pas votre SPF — c'est le plus beau cadeau pour votre peau future.",
    },
    {
      icon: Bell,
      c: "bg-mint/40",
      title: "Rapport hebdomadaire disponible",
      time: "Il y a 2 jours",
      body: "Votre score de peau a progressé cette semaine. Un beau progrès silencieux.",
    },
    {
      icon: Droplet,
      c: "bg-skyaura/40",
      title: "Hydratation en hausse",
      time: "Il y a 3 jours",
      body: "Votre peau semble plus hydratée. Continuez votre routine actuelle.",
    },
  ];

  return (
    <AppShell>
      <header className="mb-12">
        <p className="text-[10px] font-mono tracking-[0.3em] text-rose uppercase">
          Alertes & Notifications
        </p>
        <h1 className="text-4xl md:text-5xl font-serif italic mt-2">Messages de votre peau</h1>
        <p className="text-muted-foreground mt-2">Alertes RabbitMQ + rappels beauté.</p>
      </header>

      {/* Vue d'ensemble admin uniquement. Les boutons par utilisateur ont été
          retirés : GET /alertes/utilisateur/{id} renvoie 403 pour autrui.
          L'admin conserve uniquement la vue agrégée GET /alertes (rôle admin). */}
      {isAdmin && (
        <div className="flex flex-wrap gap-2 mb-8">
          <button
            onClick={() => setSelectedUserId("all")}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
              selectedUserId === "all"
                ? "bg-foreground text-background border-foreground"
                : "border-border text-muted-foreground hover:border-foreground/40"
            }`}
          >
            Tous les utilisateurs (vue admin)
          </button>
        </div>
      )}

      {/* Tableau des alertes conflits (RabbitMQ) */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="mb-12 p-8 rounded-[32px] glass shadow-soft border border-border"
      >
        <div className="flex justify-between items-end mb-6">
          <div>
            <h2 className="text-lg font-serif mb-1 flex items-center gap-2">
              <AlertTriangle className="size-4 text-rose" />
              Alertes de conflits d'ingrédients
            </h2>
            <span className="text-xs text-muted-foreground font-sans font-normal">
              (RabbitMQ → profil-ms)
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground">{alertes.length} alerte(s)</span>
            {canMarkRead && alertes.length > 0 && (
              <button
                type="button"
                disabled={markAll.isPending}
                onClick={() => markAll.mutate()}
                className="px-3 py-1.5 rounded-full text-xs font-medium border border-border text-muted-foreground hover:border-foreground/40 disabled:opacity-50"
              >
                {markAll.isPending ? "Enregistrement..." : "Tout marquer comme lu"}
              </button>
            )}
            {(markOne.isError || markAll.isError) && (
              <span className="text-xs text-red-500">La mise à jour a échoué.</span>
            )}
          </div>
        </div>

        {isLoading && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground mb-4">
            <Loader2 className="size-4 animate-spin" />
            Chargement depuis profil-ms...
          </div>
        )}

        {alertes.length > 0 && (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Utilisateur</TableHead>
                  <TableHead>Routine</TableHead>
                  <TableHead>Sévérité</TableHead>
                  <TableHead>Détails des conflits</TableHead>
                  <TableHead className="text-center">Date</TableHead>
                  <TableHead className="text-center">Suivi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {alertes.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>
                      <span className="font-medium">Utilisateur #{a.utilisateurId}</span>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{a.routineId}</TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-bold border ${
                          a.severite === "high"
                            ? "border-red-400/50 text-red-500 bg-red-50/20"
                            : "border-amber-400/50 text-amber-500 bg-amber-50/20"
                        }`}
                      >
                        {a.severite.toUpperCase()}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-xs">
                      <ul className="text-sm text-muted-foreground space-y-1">
                        {a.detailsConflits.map((d, j) => (
                          <li key={j} className="flex items-center gap-1">
                            <span className="size-1 rounded-full bg-rose shrink-0" />
                            {d}
                          </li>
                        ))}
                      </ul>
                    </TableCell>
                    <TableCell className="text-center text-xs text-muted-foreground">
                      {formatAlerteDate(a)}
                    </TableCell>
                    <TableCell className="text-center">
                      {a.lu ? (
                        <span className="text-xs text-muted-foreground">Lue</span>
                      ) : canMarkRead ? (
                        <button
                          type="button"
                          disabled={markOne.isPending}
                          onClick={() => markOne.mutate(a.id)}
                          className="px-2 py-1 rounded-full text-xs border border-border hover:border-foreground/40 disabled:opacity-50"
                        >
                          Marquer comme lue
                        </button>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {!isLoading && alertes.length === 0 && (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            Aucune alerte de conflit pour le moment. ✨
          </div>
        )}
      </motion.section>

      {/* Notifications statiques beauté */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
        className="p-8 rounded-[32px] glass shadow-soft border border-border"
      >
        <h2 className="text-lg font-serif mb-6">Rappels beauté</h2>
        <div className="space-y-4 max-w-3xl">
          {staticNotes.map((n, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.08, ease: [0.32, 0.72, 0, 1], duration: 0.6 }}
              whileHover={{ x: 4 }}
              className="p-5 rounded-3xl glass shadow-soft hover:shadow-glow transition-all flex gap-5"
            >
              <div
                className={`size-12 rounded-2xl ${n.c} flex items-center justify-center shrink-0 shadow-soft`}
              >
                <n.icon className="size-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="font-serif text-lg">{n.title}</h3>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground shrink-0">
                    {n.time}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground mt-1">{n.body}</p>
              </div>
            </motion.div>
          ))}
        </div>
      </motion.section>
    </AppShell>
  );
}
