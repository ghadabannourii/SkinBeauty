import { createFileRoute } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { AlertTriangle, Loader2 } from "lucide-react";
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

      {/* Aucune donnée de rappel n'est inventée : aucun backend de notifications
          n'existe encore. On l'explique explicitement à l'utilisateur. */}
      <section className="p-8 rounded-[32px] glass shadow-soft border border-border">
        <h2 className="text-lg font-serif mb-3">Rappels de routine</h2>
        <p className="text-sm text-muted-foreground max-w-3xl">
          Aucun service de rappel n'est branché pour le moment. Seules les alertes réelles issues de
          la détection de conflits sont affichées ci-dessus.
        </p>
      </section>
    </AppShell>
  );
}
