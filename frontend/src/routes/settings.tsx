import { createFileRoute } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/skin-beauty/AppShell";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  adminBillingApi,
  meApi,
  utilisateurApi,
  type BillingPayment,
  type BillingSubscription,
  type Utilisateur,
} from "@/lib/api";
import {
  BEAUTY_GOALS as goals,
  SKIN_TYPES as skinTypes,
  readPreferences,
  writePreferences,
  type BeautyGoal,
  type SkinType,
} from "@/lib/preferences";
import { Save, Loader2, Plus, Trash2, Edit3, UserPlus, CreditCard } from "lucide-react";
import { PROFILE_LINKED_EVENT, useAuth } from "@/hooks/use-auth";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import * as z from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Paramètres — SkinBeauty" },
      { name: "description", content: "Gérez vos utilisateurs et préférences SkinBeauty." },
    ],
  }),
  component: Settings,
});

const fitzpatrickTypes = ["I", "II", "III", "IV", "V", "VI"] as const;

function formatBillingAmount(amount: number, devise: string): string {
  try {
    return new Intl.NumberFormat("fr-FR", { style: "currency", currency: devise }).format(amount);
  } catch {
    return `${amount} ${devise}`;
  }
}

function formatBillingDate(value: string | null): string {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString("fr-FR");
}

/** Lectures admin : aucun bouton d'activation manuelle, le droit reste serveur. */
function AdminBillingTables({
  subscriptions,
  payments,
  loadingSubscriptions,
  loadingPayments,
}: {
  subscriptions: BillingSubscription[];
  payments: BillingPayment[];
  loadingSubscriptions: boolean;
  loadingPayments: boolean;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="mb-8 p-8 rounded-[32px] glass shadow-soft border border-border"
    >
      <div className="mb-6">
        <h2 className="font-serif text-2xl flex items-center gap-2">
          <CreditCard className="size-5" aria-hidden /> Abonnements & paiements
        </h2>
        <p className="text-sm text-muted-foreground mt-1">
          Lectures administratives via{" "}
          <code className="bg-foreground/10 px-1 rounded">/api/v1/admin/billing/**</code>. Le rôle
          est vérifié à nouveau côté serveur.
        </p>
      </div>

      <h3 className="font-medium text-sm mb-3">Abonnements ({subscriptions.length})</h3>
      {loadingSubscriptions ? (
        <p className="text-sm text-muted-foreground flex items-center">
          <Loader2 className="size-4 mr-2 animate-spin" /> Chargement…
        </p>
      ) : subscriptions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucun abonnement.</p>
      ) : (
        <div className="overflow-x-auto mb-8">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Plan</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead>Premium</TableHead>
                <TableHead>Fin</TableHead>
                <TableHead>Renouvellement</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {subscriptions.map((subscription) => (
                <TableRow key={`${subscription.planCode}-${subscription.dateFin ?? ""}`}>
                  <TableCell>{subscription.planCode}</TableCell>
                  <TableCell>{subscription.statut}</TableCell>
                  <TableCell>{subscription.premium ? "Oui" : "Non"}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatBillingDate(subscription.dateFin)}
                  </TableCell>
                  <TableCell>{subscription.renouvellementAnnule ? "Annulé" : "Actif"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <h3 className="font-medium text-sm mb-3">Transactions ({payments.length})</h3>
      {loadingPayments ? (
        <p className="text-sm text-muted-foreground flex items-center">
          <Loader2 className="size-4 mr-2 animate-spin" /> Chargement…
        </p>
      ) : payments.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune transaction.</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Commande</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Montant</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead>Date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((payment) => (
                <TableRow key={payment.id}>
                  <TableCell className="font-mono text-xs">{payment.checkoutId}</TableCell>
                  <TableCell>{payment.planCode}</TableCell>
                  <TableCell>{formatBillingAmount(payment.montant, payment.devise)}</TableCell>
                  <TableCell>{payment.statut}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatBillingDate(payment.datePaiement ?? payment.dateCreation)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </motion.section>
  );
}

// ═════════════════════════════════════════════════════════════════════
// SCHEMAS DE VALIDATION
// ═════════════════════════════════════════════════════════════════════

const userSchema = z.object({
  nom: z.string().min(2, "Le nom est requis"),
  prenom: z.string().min(2, "Le prénom est requis"),
  email: z.string().email("Email invalide"),
  typePeau: z.enum(["I", "II", "III", "IV", "V", "VI"]),
});

type UserFormValues = z.infer<typeof userSchema>;

// ═════════════════════════════════════════════════════════════════════
// COMPOSANT FORMULAIRE UTILISATEUR (Modal)
// ═════════════════════════════════════════════════════════════════════

function UserFormDialog({
  open,
  onOpenChange,
  onSubmit,
  editingUser,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: UserFormValues) => void;
  editingUser: Utilisateur | null;
}) {
  const form = useForm<UserFormValues>({
    resolver: zodResolver(userSchema),
    defaultValues: {
      nom: editingUser?.nom ?? "",
      prenom: editingUser?.prenom ?? "",
      email: editingUser?.email ?? "",
      typePeau: (editingUser?.typePeau as "I" | "II" | "III" | "IV" | "V" | "VI") ?? "I",
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {editingUser ? "Modifier l'utilisateur" : "Créer un utilisateur"}
          </DialogTitle>
          <DialogDescription>
            {editingUser
              ? `Modifiez les informations de ${editingUser.prenom} ${editingUser.nom}`
              : "Ajoutez un nouvel utilisateur au système SkinBeauty"}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="nom"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nom</FormLabel>
                  <FormControl>
                    <Input {...field} placeholder="Nom" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="prenom"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Prénom</FormLabel>
                  <FormControl>
                    <Input {...field} placeholder="Prénom" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl>
                    <Input {...field} type="email" placeholder="prenom@exemple.com" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="typePeau"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Type de peau (Fitzpatrick)</FormLabel>
                  <FormControl>
                    <Select onValueChange={(value) => field.onChange(value)}>
                      <SelectTrigger>
                        <SelectValue placeholder="Sélectionner" />
                      </SelectTrigger>
                      <SelectContent>
                        {fitzpatrickTypes.map((t) => (
                          <SelectItem key={t} value={t}>
                            Type {t}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? (
                  <Loader2 className="size-3 animate-spin mr-2" />
                ) : null}
                {editingUser ? "Enregistrer les modifications" : "Créer l'utilisateur"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ═════════════════════════════════════════════════════════════════════
// PAGE SETTINGS
// ═════════════════════════════════════════════════════════════════════

function Settings() {
  const [name, setName] = useState("");
  const [skin, setSkin] = useState<SkinType>("Combination");
  const [picked, setPicked] = useState<BeautyGoal[]>(["Hydration", "Glow"]);
  // Aucun utilisateur implicite : l'identité doit être résolue depuis Keycloak.
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [selectedFitzpatrick, setSelectedFitzpatrick] = useState<string>("I");
  // Champs persistés côté serveur via PATCH /api/v1/me/profile.
  const [nom, setNom] = useState("");
  const [prenom, setPrenom] = useState("");
  const [serverFitzpatrick, setServerFitzpatrick] = useState<string>("I");
  const queryClient = useQueryClient();
  const { isAdmin, currentUser, loading: authLoading } = useAuth();

  // ═══════ GESTION UTILISATEURS (TABLEAU) ═══════
  const [userDialogOpen, setUserDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<{
    id: number;
    nom: string;
    prenom: string;
    email: string;
    typePeau: string;
  } | null>(null);

  const { data: utilisateurs = [], isLoading: loadingUsers } = useQuery({
    queryKey: ["utilisateurs"],
    queryFn: utilisateurApi.getAll,
    retry: 1,
    enabled: isAdmin,
  });

  //Lectures administratives : le serveur revérifie le rôle sur chaque endpoint.
  const { data: adminSubscriptions = [], isLoading: loadingAdminSubscriptions } = useQuery({
    queryKey: ["admin", "billing", "subscriptions"],
    queryFn: adminBillingApi.subscriptions,
    retry: 1,
    enabled: isAdmin,
  });
  const { data: adminPayments = [], isLoading: loadingAdminPayments } = useQuery({
    queryKey: ["admin", "billing", "payments"],
    queryFn: adminBillingApi.payments,
    retry: 1,
    enabled: isAdmin,
  });

  const profileMutation = useMutation({
    mutationFn: () => meApi.updateProfile({ nom, prenom, typePeau: serverFitzpatrick }),
    onSuccess: (updated) => {
      setNom(updated.nom);
      setPrenom(updated.prenom);
      setServerFitzpatrick(updated.typePeau);
      void queryClient.invalidateQueries({ queryKey: ["utilisateurs"] });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(PROFILE_LINKED_EVENT));
      }
      toast.success("Profil enregistré sur le serveur ✨");
    },
    onError: (err: Error) => toast.error(`Enregistrement impossible : ${err.message}`),
  });

  // Create / Update user mutation
  const saveUserMutation = useMutation({
    mutationFn: async (values: UserFormValues) => {
      if (editingUser) {
        return utilisateurApi.update(editingUser.id, {
          nom: values.nom,
          prenom: values.prenom,
          email: values.email,
          typePeau: values.typePeau,
        });
      }
      return utilisateurApi.create({
        nom: values.nom,
        prenom: values.prenom,
        email: values.email,
        typePeau: values.typePeau,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["utilisateurs"] });
      setUserDialogOpen(false);
      setEditingUser(null);
      toast.success(editingUser ? "Utilisateur modifié ✨" : "Utilisateur créé ✨");
    },
    onError: (err: Error) => {
      toast.error(`Erreur : ${err.message}`);
    },
  });

  // Delete user mutation
  const deleteUserMutation = useMutation({
    mutationFn: (id: number) => utilisateurApi.delete(id),
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: ["utilisateurs"] });
      if (selectedUserId === id) {
        setSelectedUserId(utilisateurs[0]?.id ?? 1);
      }
      toast.success("Utilisateur supprimé 🗑️");
    },
    onError: (err: Error) => {
      toast.error(`Erreur : ${err.message}`);
    },
  });

  const handleSaveUser = (values: UserFormValues) => {
    saveUserMutation.mutate(values);
  };

  const handleEditUser = (u: {
    id: number;
    nom: string;
    prenom: string;
    email: string;
    typePeau: string;
  }) => {
    setEditingUser(u);
    setUserDialogOpen(true);
  };

  const handleDeleteUser = (id: number, nom: string, prenom: string) => {
    if (window.confirm(`Supprimer l'utilisateur ${prenom} ${nom} ?`)) {
      deleteUserMutation.mutate(id);
    }
  };

  // ═══════ INITIALISATION ═══════
  useEffect(() => {
    if (!authLoading && currentUser) {
      setSelectedUserId(currentUser.id);
      setSelectedFitzpatrick(currentUser.typePeau);
      setNom(currentUser.nom);
      setPrenom(currentUser.prenom);
      setServerFitzpatrick(currentUser.typePeau);
      // Les préférences d'interface (thème d'affichage, objectifs UI) restent
      // locales et clairement séparées du profil persisté côté serveur.
      const prefs = readPreferences(currentUser.id, {
        name: `${currentUser.prenom} ${currentUser.nom}`.trim(),
        skin: "Combination",
        picked: ["Hydration", "Glow"],
      });
      setName(prefs.name);
      setSkin(prefs.skin);
      setPicked(prefs.picked);
    }
  }, [authLoading, currentUser]);

  const firstUser = utilisateurs[0];
  const effectiveFitzpatrick = selectedFitzpatrick || firstUser?.typePeau || "I";

  const togglePick = (g: BeautyGoal) =>
    setPicked((p) => (p.includes(g) ? p.filter((x) => x !== g) : [...p, g]));

  // ═══════ MISE À JOUR TYPE FITZPATRICK ═══════
  const updateTypePeauMutation = useMutation({
    mutationFn: () => {
      if (selectedUserId === null) {
        throw new Error("Identité utilisateur non résolue — reconnectez-vous");
      }
      return utilisateurApi.updateTypePeau(selectedUserId, effectiveFitzpatrick);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["utilisateurs"] });
      toast.success(
        `Type de peau mis à jour → ${effectiveFitzpatrick} ✨ (message envoyé sur profil_maj_queue)`,
      );
    },
    onError: (err: Error) => toast.error(`Erreur : ${err.message}`),
  });

  const save = () => {
    if (!currentUser) {
      toast.error("Connectez-vous pour sauvegarder vos préférences");
      return;
    }
    writePreferences(currentUser.id, { name, skin, picked });
    toast.success("Préférences d'interface enregistrées sur cet appareil 💖");
  };

  const selectedUser = utilisateurs.find((u) => u.id === selectedUserId);

  return (
    <AppShell>
      <header className="mb-12">
        <p className="text-[10px] font-mono tracking-[0.3em] text-rose uppercase">Your aura</p>
        <h1 className="text-4xl md:text-5xl font-serif italic mt-2">Settings & preferences</h1>
        <p className="text-muted-foreground mt-2">Gently tune your ritual.</p>
      </header>

      {/* ═══════ SECTION GESTION UTILISATEURS (ADMIN) ═══════ */}
      {isAdmin && (
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-12 p-8 rounded-[32px] glass shadow-soft border border-border"
        >
          <div className="flex flex-col md:flex-row justify-between items-end md:items-center gap-4 mb-6">
            <div>
              <h2 className="font-serif text-2xl">Gestion des utilisateurs</h2>
              <p className="text-sm text-muted-foreground">
                {utilisateurs.length} utilisateur(s) enregistré(s)
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                onClick={() => {
                  setEditingUser(null);
                  setUserDialogOpen(true);
                }}
              >
                <UserPlus className="size-4 mr-2" />
                Nouvel utilisateur
              </Button>
            </div>
          </div>

          {loadingUsers ? (
            <div className="flex items-center justify-center py-8 text-muted-foreground">
              <Loader2 className="size-5 animate-spin mr-2" />
              Chargement des utilisateurs...
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nom</TableHead>
                    <TableHead>Prénom</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Type de peau</TableHead>
                    <TableHead className="text-center">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {utilisateurs.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell>{u.nom}</TableCell>
                      <TableCell>{u.prenom}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{u.email}</TableCell>
                      <TableCell>
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-foreground/10 text-xs font-mono border border-border/50">
                          Type {u.typePeau}
                        </span>
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="flex justify-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`Modifier ${u.prenom} ${u.nom}`}
                            title={`Modifier ${u.prenom} ${u.nom}`}
                            onClick={() => handleEditUser(u)}
                          >
                            <Edit3 className="size-3" />
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            aria-label={`Supprimer ${u.prenom} ${u.nom}`}
                            title={`Supprimer ${u.prenom} ${u.nom}`}
                            onClick={() => handleDeleteUser(u.id, u.nom, u.prenom)}
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </motion.section>
      )}

      {isAdmin && (
        <AdminBillingTables
          subscriptions={adminSubscriptions}
          payments={adminPayments}
          loadingSubscriptions={loadingAdminSubscriptions}
          loadingPayments={loadingAdminPayments}
        />
      )}

      {/* ═══════ SECTION PROFIL PERSISTÉ (SERVEUR) ═══════ */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="mb-8 p-8 rounded-[32px] glass shadow-soft border border-border space-y-5"
      >
        <div>
          <h2 className="font-serif text-2xl">Profil enregistré</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Nom, prénom et phototype Fitzpatrick sont persistés via{" "}
            <code className="bg-foreground/10 px-1 rounded">PATCH /api/v1/me/profile</code>. Aucun
            identifiant utilisateur n'est transmis par le navigateur.
          </p>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Nom" value={nom} onChange={(e) => setNom(e.target.value)} maxLength={100} />
          <Field
            label="Prénom"
            value={prenom}
            onChange={(e) => setPrenom(e.target.value)}
            maxLength={100}
          />
        </div>
        <div>
          <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground mb-3">
            Phototype Fitzpatrick (serveur)
          </p>
          <div className="flex flex-wrap gap-2">
            {fitzpatrickTypes.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={serverFitzpatrick === t}
                onClick={() => setServerFitzpatrick(t)}
                className={`px-4 py-2 rounded-full text-xs font-mono border transition-all ${
                  serverFitzpatrick === t
                    ? "bg-foreground text-background border-foreground"
                    : "border-border text-muted-foreground hover:border-foreground/40"
                }`}
              >
                Type {t}
              </button>
            ))}
          </div>
        </div>
        <Button
          type="button"
          onClick={() => profileMutation.mutate()}
          disabled={profileMutation.isPending || !nom.trim() || !prenom.trim()}
        >
          {profileMutation.isPending ? (
            <Loader2 className="size-4 mr-2 animate-spin" />
          ) : (
            <Save className="size-4 mr-2" />
          )}
          Enregistrer le profil
        </Button>
      </motion.section>

      {/* ═══════ SECTION PRÉFÉRENCES D'INTERFACE (LOCAL) ═══════ */}
      <div className="grid lg:grid-cols-3 gap-6">
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="lg:col-span-2 p-8 rounded-[32px] glass shadow-soft space-y-6"
        >
          <div>
            <h2 className="font-serif text-2xl">Préférences d'interface</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Ces réglages sont propres à cet appareil et à ce compte. Ils ne modifient pas votre
              profil serveur ci-dessus.
            </p>
          </div>
          <Field label="Display name" value={name} onChange={(e) => setName(e.target.value)} />
          <div>
            <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground mb-3">
              Skin type (interface)
            </p>
            <div className="flex flex-wrap gap-2">
              {skinTypes.map((t) => (
                <button
                  key={t}
                  onClick={() => setSkin(t)}
                  className={`px-4 py-2 rounded-full text-xs font-medium tracking-wide transition-all ${
                    skin === t
                      ? "bg-primary text-primary-foreground shadow-glow"
                      : "bg-white/60 dark:bg-white/5 hover:bg-white"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground mb-3">
              Objectifs beauté
            </p>
            <div className="flex flex-wrap gap-2">
              {goals.map((g) => {
                const on = picked.includes(g);
                return (
                  <button
                    key={g}
                    onClick={() => togglePick(g)}
                    className={`px-4 py-2 rounded-full text-xs font-medium tracking-wide transition-all ${
                      on
                        ? "bg-foreground text-background"
                        : "bg-white/60 dark:bg-white/5 hover:bg-white"
                    }`}
                  >
                    {g}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            onClick={save}
            className="mt-2 px-8 py-3 rounded-full bg-primary text-primary-foreground font-medium shadow-glow hover:scale-[1.02] active:scale-95 transition-all"
          >
            Sauvegarder ✨
          </button>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="p-8 rounded-[32px] glass shadow-soft space-y-6"
        >
          <h2 className="font-serif text-2xl">Thème</h2>
          <p className="text-sm text-muted-foreground">
            Basculez entre lumière douce et aura du soir. Utilisez la lune dans la navbar.
          </p>
          <div className="p-5 rounded-2xl gradient-aura animate-shimmer text-center">
            <p className="font-serif italic text-lg">
              "La beauté est une pratique quotidienne et silencieuse."
            </p>
          </div>
        </motion.section>
      </div>

      {/* ═══════ SECTION TYPE FITZPATRICK ═══════ */}
      {utilisateurs.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="mt-8 p-8 rounded-[32px] glass shadow-soft border border-border"
        >
          <div className="flex justify-between items-start mb-6">
            <div>
              <h2 className="font-serif text-2xl mb-2">Mise à jour du type Fitzpatrick</h2>
              <p className="text-sm text-muted-foreground">
                Met à jour le type de peau en base MySQL et publie automatiquement sur{" "}
                <code className="bg-foreground/10 px-1 rounded">profil_maj_queue</code> → routine-ms
                réajuste l'écran solaire (SPF50 vs SPF30).
              </p>
            </div>
          </div>

          {/* Sélecteur utilisateur */}
          <div className="mb-6">
            <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground mb-2">
              Utilisateur
            </p>
            {isAdmin ? (
              <div className="flex flex-wrap gap-2">
                {utilisateurs.map((u) => (
                  <button
                    key={u.id}
                    onClick={() => {
                      setSelectedUserId(u.id);
                      setSelectedFitzpatrick(u.typePeau);
                    }}
                    className={`px-4 py-2 rounded-full text-xs font-medium border transition-all ${
                      selectedUserId === u.id
                        ? "bg-foreground text-background border-foreground"
                        : "border-border text-muted-foreground hover:border-foreground/40"
                    }`}
                  >
                    {u.prenom} {u.nom} — Type actuel : {u.typePeau}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-sm text-foreground font-medium">
                {selectedUser ? `${selectedUser.prenom} ${selectedUser.nom}` : "—"}
                <span className="ml-2 text-xs text-muted-foreground">
                  (Type actuel : {selectedUser?.typePeau})
                </span>
              </p>
            )}
          </div>

          {/* Sélecteur Fitzpatrick */}
          <div className="mb-6">
            <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground mb-2">
              Nouveau type Fitzpatrick
            </p>
            <div className="flex gap-2 flex-wrap">
              {fitzpatrickTypes.map((t) => (
                <button
                  key={t}
                  onClick={() => setSelectedFitzpatrick(t)}
                  className={`px-5 py-2.5 rounded-full text-xs font-mono font-bold tracking-wider border transition-all ${
                    selectedFitzpatrick === t
                      ? "bg-foreground text-background border-foreground"
                      : "border-border text-muted-foreground hover:border-foreground/40"
                  }`}
                >
                  Type {t}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={() => updateTypePeauMutation.mutate()}
            disabled={
              updateTypePeauMutation.isPending ||
              !selectedUser ||
              selectedUser.typePeau === selectedFitzpatrick
            }
            className="flex items-center gap-2 px-6 py-3 bg-foreground text-background rounded-full text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {updateTypePeauMutation.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Save className="size-4" />
            )}
            Mettre à jour le type de peau
          </button>
        </motion.section>
      )}

      {/* Modal création/modification utilisateur */}
      <UserFormDialog
        open={userDialogOpen}
        onOpenChange={setUserDialogOpen}
        onSubmit={handleSaveUser}
        editingUser={editingUser}
      />
    </AppShell>
  );
}

function Field({
  label,
  ...rest
}: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-muted-foreground">
        {label}
      </span>
      <input
        {...rest}
        className="mt-1.5 w-full px-4 py-3 rounded-2xl bg-white/70 dark:bg-white/5 border border-border focus:outline-none focus:border-rose focus:shadow-[0_0_0_4px_oklch(0.83_0.14_5/0.15)] transition-all"
      />
    </label>
  );
}
