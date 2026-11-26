import { createFileRoute } from "@tanstack/react-router";
import { motion, AnimatePresence } from "framer-motion";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import {
  Check,
  Sparkles,
  RefreshCw,
  AlertTriangle,
  Loader2,
  Trash2,
  Save,
  Edit,
  Plus,
} from "lucide-react";
import { AppShell } from "@/components/skin-beauty/AppShell";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { utilisateurApi, routineApi } from "@/lib/api";
import type { RoutineStep, Conflict, NewRoutineStep } from "@/lib/api";
import {
  isRoutineComplete,
  ordersToDisplayProgress,
  todayIso,
  toggleStepOrder,
} from "@/lib/routine-progress";
import { reorderSteps } from "@/lib/routine-order";
import { useAuth } from "@/hooks/use-auth";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/routine")({
  head: () => ({
    meta: [
      { title: "Rituels AM/PM — SkinBeauty" },
      {
        name: "description",
        content: "Votre routine de soin personnalisée, générée par l'IA SkinBeauty.",
      },
    ],
  }),
  component: Routine,
});

/** Catégories acceptées par routine-ms (mirroir du schéma Mongo). */
const STEP_CATEGORIES = [
  "cleanser",
  "serum",
  "moisturizer",
  "sunscreen",
  "treatment",
  "toner",
] as const;

const emptyNewStep = (): NewRoutineStep => ({
  category: "cleanser",
  productName: "",
  activeIngredient: "",
  notes: "",
});

function Routine() {
  const [time, setTime] = useState<"AM" | "PM">("AM");
  const [open, setOpen] = useState<number | null>(0);
  /** Ordres métier persisted by routine-ms, jamais des positions de tableau. */
  const [completedOrders, setCompletedOrders] = useState<number[]>([]);
  /** Ordre affiché après drag-and-drop, synchronisé depuis la query backend. */
  const [displaySteps, setDisplaySteps] = useState<RoutineStep[]>([]);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [celebrating, setCelebrating] = useState(false);
  // Aucun utilisateur implicite : l'identité doit être résolue depuis Keycloak.
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingStepIndex, setEditingStepIndex] = useState<number | null>(null);
  const [editedStep, setEditedStep] = useState<RoutineStep | null>(null);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [newStep, setNewStep] = useState<NewRoutineStep>(emptyNewStep);
  const queryClient = useQueryClient();
  const { isAdmin, currentUser, loading: authLoading } = useAuth();

  /** Refuse toute action si l'identité Keycloak n'a pas été résolue. */
  const requireUserId = (): number => {
    if (selectedUserId === null) {
      throw new Error("Identité utilisateur non résolue — reconnectez-vous");
    }
    return selectedUserId;
  };

  // Initialise sur l'utilisateur connecté
  useEffect(() => {
    if (!authLoading && currentUser) {
      setSelectedUserId(currentUser.id);
    }
  }, [authLoading, currentUser]);

  // ── Données backend ──────────────────────────────────────────────────────
  // Aucun sélecteur cross-user : la routine affichée est toujours celle du
  // « sub » authentifié (routine-ms applique un contrôle d'appartenance 403).
  const {
    data: routine,
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: ["routine", selectedUserId],
    queryFn: () => routineApi.getByUserId(requireUserId()),
    enabled: selectedUserId !== null,
    retry: 1,
  });

  const routineId = routine?._id ?? routine?.id;
  const requireRoutineId = (): string => {
    if (!routineId) throw new Error("Routine indisponible — générez d'abord une analyse");
    return routineId;
  };

  const regenererMutation = useMutation({
    mutationFn: () => utilisateurApi.regenererRoutine(requireUserId()),
    onSuccess: (data) => {
      queryClient.setQueryData(["routine", selectedUserId], data);
      toast.success("Routine régénérée avec succès ✨");
    },
    onError: (err: Error) => {
      toast.error(`Erreur : ${err.message}`);
    },
  });

  // Mutation: mettre à jour les étapes (PUT /routines/user/:id/steps)
  const updateStepsMutation = useMutation({
    mutationFn: ({
      period,
      steps,
    }: {
      period: "AM" | "PM";
      steps: RoutineStep[];
      previous: RoutineStep[];
    }) => routineApi.updateSteps(requireUserId(), period, steps),
    onSuccess: (data) => {
      queryClient.setQueryData(["routine", selectedUserId], data);
      toast.success("Étapes mises à jour ✨");
      setEditDialogOpen(false);
    },
    onError: (err: Error, variables) => {
      setDisplaySteps(variables.previous);
      toast.error(`Erreur : ${err.message}`);
    },
  });

  // Ajout d'une étape : l'ordre est calculé et persisté par routine-ms.
  const addStepMutation = useMutation({
    mutationFn: ({ period, step }: { period: "AM" | "PM"; step: NewRoutineStep }) =>
      routineApi.addStep(requireUserId(), period, step),
    onSuccess: (data) => {
      // La réponse contient la routine complète recalculée (conflits inclus).
      queryClient.setQueryData(["routine", selectedUserId], data);
      queryClient.invalidateQueries({ queryKey: ["routine-progress", selectedUserId] });
      setAddDialogOpen(false);
      setNewStep(emptyNewStep());
      toast.success("Étape ajoutée ✨");
    },
    onError: (err: Error) => {
      toast.error(`Ajout non enregistré : ${err.message}`);
    },
  });

  // Suppression d'une étape + réindexation des ordres côté backend.
  const deleteStepMutation = useMutation({
    mutationFn: ({ period, order }: { period: "AM" | "PM"; order: number }) =>
      routineApi.deleteStep(requireUserId(), order, period),
    onSuccess: (data) => {
      queryClient.setQueryData(["routine", selectedUserId], data);
      queryClient.invalidateQueries({ queryKey: ["routine-progress", selectedUserId] });
      toast.success("Étape supprimée 🗑️");
    },
    onError: (err: Error) => {
      toast.error(`Suppression non enregistrée : ${err.message}`);
    },
  });

  // Les cases reviennent du backend : elles survivent au rechargement.
  const progressQuery = useQuery({
    queryKey: ["routine-progress", selectedUserId, time, todayIso()],
    queryFn: () => routineApi.getProgress(requireUserId(), todayIso(), time),
    enabled: selectedUserId !== null && routineId !== undefined,
    retry: 1,
  });

  const progressMutation = useMutation({
    mutationFn: ({ orders }: { orders: number[]; previous: number[] }) =>
      routineApi.upsertProgress(requireUserId(), {
        date: todayIso(),
        period: time,
        routineId: requireRoutineId(),
        completedStepOrders: orders,
        totalSteps: displaySteps.length,
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(["routine-progress", selectedUserId, time, todayIso()], [data]);
      setCompletedOrders(data.completedStepOrders);
    },
    onError: (err: Error, variables) => {
      setCompletedOrders(variables.previous);
      toast.error(`Progression non enregistrée : ${err.message}`);
    },
  });

  // Mutation: supprimer la routine
  const deleteRoutineMutation = useMutation({
    mutationFn: () => routineApi.delete(requireUserId()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routine", selectedUserId] });
      toast.success("Routine supprimée 🗑️");
    },
    onError: (err: Error) => {
      toast.error(`Erreur : ${err.message}`);
    },
  });

  useEffect(() => {
    setDisplaySteps(routine ? (time === "AM" ? routine.amSteps : routine.pmSteps) : []);
    setDraggedIndex(null);
  }, [routine, time]);

  useEffect(() => {
    const entry = progressQuery.data?.find(
      (item) => item.period === time && item.date === todayIso() && item.routineId === routineId,
    );
    setCompletedOrders(entry?.completedStepOrders ?? []);
  }, [progressQuery.data, time, routineId]);

  const steps: RoutineStep[] = displaySteps;
  const conflicts: Conflict[] = routine?.conflicts ?? [];
  const allDone = isRoutineComplete(ordersToDisplayProgress(completedOrders), steps.length);

  const toggleDone = (step: RoutineStep) => {
    const previous = completedOrders;
    const orders = toggleStepOrder(previous, step.order);
    setCompletedOrders(orders);
    progressMutation.mutate({ orders, previous });
  };

  const handleDrop = (toIndex: number) => {
    if (draggedIndex === null) return;
    const previous = displaySteps;
    const reordered = reorderSteps(previous, draggedIndex, toIndex);
    setDisplaySteps(reordered);
    setDraggedIndex(null);
    if (JSON.stringify(reordered) !== JSON.stringify(previous)) {
      updateStepsMutation.mutate({ period: time, steps: reordered, previous });
    }
  };

  // Célébrer uniquement au passage à « tout fait », pas à chaque rendu.
  useEffect(() => {
    if (!allDone) return;
    setCelebrating(true);
    toast.success("Rituel complété ✨");
    const timer = setTimeout(() => setCelebrating(false), 3000);
    return () => clearTimeout(timer);
  }, [allDone]);

  const categoryColor: Record<string, string> = {
    cleanser: "bg-skyaura/40",
    serum: "bg-rose/25",
    moisturizer: "bg-lavender/40",
    sunscreen: "bg-peach/40",
    treatment: "bg-mint/40",
    toner: "bg-accent/40",
  };

  const categoryEmoji: Record<string, string> = {
    cleanser: "💧",
    serum: "✨",
    moisturizer: "🌸",
    sunscreen: "☀️",
    treatment: "🔬",
    toner: "💦",
  };

  const handleEditStep = (index: number, step: RoutineStep) => {
    setEditingStepIndex(index);
    setEditedStep(step);
    setEditDialogOpen(true);
  };

  const handleSaveStep = () => {
    if (!editedStep || editingStepIndex === null) return;
    const newSteps = [...steps];
    newSteps[editingStepIndex] = editedStep;
    updateStepsMutation.mutate({ period: time, steps: newSteps, previous: steps });
  };

  const handleAddStep = () => {
    if (!routine) return;
    if (!newStep.productName.trim() || !newStep.activeIngredient.trim()) return;
    addStepMutation.mutate({
      period: time,
      step: {
        category: newStep.category,
        productName: newStep.productName.trim(),
        activeIngredient: newStep.activeIngredient.trim(),
        notes: newStep.notes.trim(),
      },
    });
  };

  const handleDeleteStep = (step: RoutineStep) => {
    if (!routine) return;
    deleteStepMutation.mutate({ period: time, order: step.order });
  };

  const mutationsPending =
    updateStepsMutation.isPending ||
    addStepMutation.isPending ||
    deleteStepMutation.isPending ||
    regenererMutation.isPending ||
    deleteRoutineMutation.isPending;

  return (
    <AppShell>
      <header className="flex flex-col md:flex-row justify-between items-start md:items-end gap-6 mb-8">
        <div>
          <p className="text-[10px] font-mono tracking-[0.3em] text-rose uppercase">
            Rituel SkinBeauty
          </p>
          <h1 className="text-4xl md:text-5xl font-serif italic mt-2">
            Routine {time === "AM" ? "du matin" : "du soir"}
          </h1>
          <p className="text-muted-foreground mt-2">Générée par le moteur IA à base de règles.</p>
        </div>

        <div className="flex flex-col gap-3 items-end">
          {/* Sélecteur AM/PM */}
          <div className="flex bg-white/70 dark:bg-white/5 p-1 rounded-full border border-border">
            {(["AM", "PM"] as const).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setTime(t);
                  setOpen(0);
                }}
                className={`relative px-6 py-2 rounded-full text-xs font-medium tracking-wider transition-colors ${
                  time === t ? "text-background" : "text-muted-foreground"
                }`}
              >
                {time === t && (
                  <motion.div
                    layoutId="time-pill"
                    className="absolute inset-0 rounded-full bg-foreground"
                    transition={{ type: "spring", stiffness: 350, damping: 30 }}
                  />
                )}
                <span className="relative">{t}</span>
              </button>
            ))}
          </div>

          <div className="flex gap-2">
            {/* Bouton régénérer */}
            <button
              onClick={() => regenererMutation.mutate()}
              disabled={regenererMutation.isPending}
              className="flex items-center gap-2 px-4 py-2 rounded-full border border-border text-xs font-medium hover:bg-foreground/5 transition-colors disabled:opacity-50"
            >
              {regenererMutation.isPending ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <RefreshCw className="size-3" />
              )}
              Régénérer
            </button>

            {/* Bouton mettre à jour les étapes */}
            {routine && (
              <button
                onClick={() => {
                  // Le bouton général doit éditer une étape réelle, sinon le
                  // dialog s'ouvre vide et « Enregistrer » ne fait rien.
                  if (steps.length === 0) return;
                  setEditingStepIndex(0);
                  setEditedStep(steps[0]);
                  setEditDialogOpen(true);
                }}
                disabled={updateStepsMutation.isPending || steps.length === 0}
                className="flex items-center gap-2 px-4 py-2 rounded-full border border-border text-xs font-medium hover:bg-foreground/5 transition-colors disabled:opacity-50"
              >
                {updateStepsMutation.isPending ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Edit className="size-3" />
                )}
                Modifier étapes
              </button>
            )}

            {/* Ajout d'étape : indisponible tant que la routine n'est pas chargée */}
            <button
              onClick={() => setAddDialogOpen(true)}
              disabled={!routine || mutationsPending}
              className="flex items-center gap-2 px-4 py-2 rounded-full border border-border text-xs font-medium hover:bg-foreground/5 transition-colors disabled:opacity-50"
            >
              {addStepMutation.isPending ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Plus className="size-3" />
              )}
              Ajouter une étape
            </button>

            {/* Bouton supprimer (admin uniquement) */}
            {isAdmin && routine && (
              <button
                onClick={() => {
                  if (window.confirm("Supprimer cette routine ?")) {
                    deleteRoutineMutation.mutate();
                  }
                }}
                disabled={deleteRoutineMutation.isPending}
                className="flex items-center gap-2 px-4 py-2 rounded-full border border-red-400/30 text-red-500 font-medium hover:bg-red-500/10 transition-colors disabled:opacity-50"
              >
                {deleteRoutineMutation.isPending ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Trash2 className="size-3" />
                )}
                Supprimer
              </button>
            )}
          </div>
        </div>
      </header>

      {/* État de chargement */}
      {isLoading && (
        <div className="flex items-center gap-3 py-12 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
          Chargement de la routine depuis routine-ms...
        </div>
      )}

      {/* Erreur */}
      {isError && (
        <div className="p-6 rounded-2xl bg-amber-50/40 dark:bg-amber-950/20 border border-amber-400/30 mb-6">
          <div className="flex items-center gap-2 text-amber-600 font-medium mb-2">
            <AlertTriangle className="size-4" />
            routine-ms indisponible
          </div>
          <p className="text-sm text-muted-foreground">{(error as Error)?.message}</p>
          <p className="text-xs text-muted-foreground mt-2">
            Vérifiez que routine-ms est démarré sur localhost:3001. Créez une analyse pour
            déclencher la génération automatique.
          </p>
        </div>
      )}

      {/* Conflits détectés */}
      {conflicts.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6 p-5 rounded-2xl border border-red-400/30 bg-red-50/30 dark:bg-red-950/20"
        >
          <div className="flex items-center gap-2 text-red-500 font-medium mb-3">
            <AlertTriangle className="size-4" />
            {conflicts.length} conflit(s) d'ingrédient(s) détecté(s)
          </div>
          <div className="space-y-2">
            {conflicts.map((c, i) => (
              <div key={i} className="flex items-start gap-2 text-sm">
                <span
                  className={`mt-1 size-2 rounded-full flex-shrink-0 ${
                    c.severity === "high"
                      ? "bg-red-500"
                      : c.severity === "medium"
                        ? "bg-amber-500"
                        : "bg-yellow-400"
                  }`}
                />
                <div>
                  <span className="font-medium">
                    {c.ingredientA} + {c.ingredientB}
                  </span>
                  <span
                    className={`ml-2 text-xs px-2 py-0.5 rounded-full ${
                      c.severity === "high"
                        ? "bg-red-100 text-red-600"
                        : "bg-amber-100 text-amber-600"
                    }`}
                  >
                    {c.severity}
                  </span>
                  <p className="text-muted-foreground">{c.recommendation}</p>
                </div>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {/* Étapes de la routine */}
      {steps.length > 0 && (
        <p className="text-xs text-muted-foreground mb-3">
          Faites glisser les cartes pour changer l'ordre d'application : la nouvelle séquence est
          enregistrée dans routine-ms.
        </p>
      )}
      {steps.length > 0 && (
        <div className="space-y-4">
          {steps.map((step, i) => {
            const isOpen = open === i;
            const isDone = completedOrders.includes(step.order);
            const emoji = categoryEmoji[step.category] ?? "🌿";
            const color = categoryColor[step.category] ?? "bg-accent/40";
            return (
              <motion.div
                key={`${time}-${step.order}-${step.productName}`}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.08 }}
                draggable
                onDragStartCapture={(event) => {
                  setDraggedIndex(i);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", String(i));
                }}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  handleDrop(i);
                }}
                onDragEndCapture={() => setDraggedIndex(null)}
                className={`rounded-[28px] glass shadow-soft overflow-hidden hover:shadow-glow transition-all cursor-grab active:cursor-grabbing ${
                  isDone ? "opacity-70" : ""
                } ${draggedIndex === i ? "ring-2 ring-primary/40" : ""}`}
              >
                {/* Le repli et les actions sont des frères : aucun <button> imbriqué. */}
                <div className="p-6 flex items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : i)}
                    className="flex-1 min-w-0 flex items-center gap-5 text-left"
                  >
                    <div
                      className={`size-14 shrink-0 rounded-2xl ${color} flex items-center justify-center text-2xl shadow-soft`}
                    >
                      {emoji}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-rose">
                        Étape {step.order} · {step.category}
                      </p>
                      <h3 className="font-serif text-2xl truncate">{step.productName}</h3>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Actif : {step.activeIngredient}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEditStep(i, step)}
                      disabled={mutationsPending}
                      className="size-10 rounded-full flex items-center justify-center transition-all border border-border hover:bg-primary/10 disabled:opacity-50"
                      aria-label="Modifier l'étape"
                    >
                      <Edit className="size-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteStep(step)}
                      disabled={!routine || mutationsPending}
                      className="size-10 rounded-full flex items-center justify-center transition-all border border-red-400/30 text-red-500 hover:bg-red-500/10 disabled:opacity-50"
                      aria-label={`Supprimer l'étape ${step.order}`}
                      title="Supprimer cette étape"
                    >
                      {deleteStepMutation.isPending ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Trash2 className="size-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleDone(step)}
                      disabled={progressMutation.isPending}
                      className={`size-10 rounded-full flex items-center justify-center transition-all disabled:opacity-50 ${
                        isDone
                          ? "bg-primary text-primary-foreground shadow-glow"
                          : "border border-primary/40 hover:bg-primary/10"
                      }`}
                      aria-label={isDone ? "Marquer incomplet" : "Marquer fait"}
                    >
                      {isDone && <Check className="size-4" />}
                    </button>
                  </div>
                </div>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      key="content"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
                    >
                      <div className="px-6 pb-6 pt-0 ml-[76px] text-sm text-muted-foreground leading-relaxed border-l border-border pl-6">
                        {step.notes || "Appliquer selon la routine habituelle."}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}
        </div>
      )}

      {steps.length === 0 && routine && !isLoading && !isError && (
        <div className="py-12 text-center text-muted-foreground">
          <p>Aucune étape définie pour ce rituel.</p>
        </div>
      )}

      {/* Célébration */}
      <AnimatePresence>
        {celebrating && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center"
          >
            <div className="absolute inset-0 bg-background/40 backdrop-blur-sm" />
            <motion.div
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.8, opacity: 0 }}
              transition={{ type: "spring", stiffness: 240, damping: 18 }}
              className="relative p-12 rounded-[40px] gradient-aura shadow-glow text-center"
            >
              <Sparkles className="size-10 mx-auto text-foreground" />
              <h3 className="text-4xl font-serif italic mt-4">Rituel complété !</h3>
              <p className="text-sm text-foreground/70 mt-2">Votre peau vous remercie. ✨</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {allDone && !celebrating && (
        <p className="mt-8 text-center text-sm text-muted-foreground">
          Bravo ! Revenez ce soir pour votre rituel PM. 🌙
        </p>
      )}

      {/* Modal modification étape */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Modifier l'étape — {editedStep?.productName}</DialogTitle>
            <DialogDescription>
              Modifiez les détails de cette étape de votre rituel {time === "AM" ? "matin" : "soir"}
              .
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveStep();
            }}
            className="space-y-4"
          >
            <div>
              <label className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground block mb-1">
                Nom du produit
              </label>
              <Input
                value={editedStep?.productName ?? ""}
                onChange={(e) =>
                  setEditedStep((prev) => (prev ? { ...prev, productName: e.target.value } : null))
                }
                className="w-full"
              />
            </div>
            <div>
              <label className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground block mb-1">
                Ingrédient actif
              </label>
              <Input
                value={editedStep?.activeIngredient ?? ""}
                onChange={(e) =>
                  setEditedStep((prev) =>
                    prev ? { ...prev, activeIngredient: e.target.value } : null,
                  )
                }
                className="w-full"
              />
            </div>
            <div>
              <label className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground block mb-1">
                Catégorie
              </label>
              <Input
                value={editedStep?.category ?? ""}
                onChange={(e) =>
                  setEditedStep((prev) => (prev ? { ...prev, category: e.target.value } : null))
                }
                className="w-full"
              />
            </div>
            <div>
              <label className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground block mb-1">
                Ordre d'application
              </label>
              <Input
                type="number"
                value={editedStep?.order ?? 1}
                onChange={(e) =>
                  setEditedStep((prev) =>
                    prev ? { ...prev, order: parseInt(e.target.value) || 1 } : null,
                  )
                }
                className="w-full"
              />
            </div>
            <div>
              <label className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground block mb-1">
                Notes
              </label>
              <Input
                value={editedStep?.notes ?? ""}
                onChange={(e) =>
                  setEditedStep((prev) => (prev ? { ...prev, notes: e.target.value } : null))
                }
                className="w-full"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditDialogOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={updateStepsMutation.isPending}>
                {updateStepsMutation.isPending ? (
                  <Loader2 className="size-3 animate-spin mr-2" />
                ) : (
                  <Save className="size-3 mr-2" />
                )}
                Enregistrer les modifications
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal ajout d'étape */}
      <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ajouter une étape — rituel {time === "AM" ? "matin" : "soir"}</DialogTitle>
            <DialogDescription>
              L'ordre d'application sera calculé par routine-ms ; les conflits seront recalculés.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAddStep();
            }}
            className="space-y-4"
          >
            <div>
              <label
                htmlFor="new-step-category"
                className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground block mb-1"
              >
                Catégorie
              </label>
              <select
                id="new-step-category"
                value={newStep.category}
                onChange={(e) =>
                  setNewStep((prev) => ({
                    ...prev,
                    category: e.target.value as NewRoutineStep["category"],
                  }))
                }
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              >
                {STEP_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="new-step-product"
                className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground block mb-1"
              >
                Nom du produit
              </label>
              <Input
                id="new-step-product"
                required
                maxLength={120}
                value={newStep.productName}
                onChange={(e) => setNewStep((prev) => ({ ...prev, productName: e.target.value }))}
                className="w-full"
              />
            </div>
            <div>
              <label
                htmlFor="new-step-ingredient"
                className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground block mb-1"
              >
                Ingrédient actif
              </label>
              <Input
                id="new-step-ingredient"
                required
                maxLength={80}
                value={newStep.activeIngredient}
                onChange={(e) =>
                  setNewStep((prev) => ({ ...prev, activeIngredient: e.target.value }))
                }
                className="w-full"
              />
            </div>
            <div>
              <label
                htmlFor="new-step-notes"
                className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground block mb-1"
              >
                Notes (optionnel)
              </label>
              <Input
                id="new-step-notes"
                maxLength={500}
                value={newStep.notes}
                onChange={(e) => setNewStep((prev) => ({ ...prev, notes: e.target.value }))}
                className="w-full"
              />
            </div>
            {addStepMutation.isError && (
              <p className="text-xs text-red-500">
                Ajout non enregistré : {(addStepMutation.error as Error).message}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddDialogOpen(false)}
                disabled={addStepMutation.isPending}
              >
                Annuler
              </Button>
              <Button type="submit" disabled={!routine || addStepMutation.isPending}>
                {addStepMutation.isPending ? (
                  <Loader2 className="size-3 animate-spin mr-2" />
                ) : (
                  <Plus className="size-3 mr-2" />
                )}
                Ajouter l'étape
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
