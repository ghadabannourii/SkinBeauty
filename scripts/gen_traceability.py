from pathlib import Path

ROWS = """
UC-01|01|Register with Email and Password|IMPLEMENTED|Créer un compte email/mot de passe et lier un profil|Utilisateur|auth.tsx, keycloak.ts, auth-callback.tsx|MeController.java, SkinBeautyRealm-realm.json|POST /registrations, POST /api/v1/me/profile|utilisateurs.keycloak_subject|pkce.test.ts, PHASE_9_REPORT|Aucun bloquant|Activer verify-email en production|201 + sub persisté, test exécuté
UC-02|01|Register with Google OAuth|MISSING|Inscription via fournisseur Google|Utilisateur|auth.tsx (bouton absent)|realm JSON (IdP absent)|—|—|0|IdP Google non configuré|Configurer Keycloak + bouton|Parcours OAuth réel vérifié
UC-03|01|Login|PARTIALLY_IMPLEMENTED|Connexion PKCE (ROPC derrière flag)|Utilisateur|keycloak.ts, use-auth.ts|gateway/SecurityConfig.java, profil-ms|/token, /userinfo|JWT claims|pkce.test.ts, use-auth.test.tsx|Session perdue au rechargement (tokens mémoire)|Session restore ou BFF|Connexion + F5 conservée
UC-04|01|Logout|IMPLEMENTED|Déconnexion réelle et révocation|Utilisateur|keycloak.ts::logout|Keycloak|/logout|—|use-auth.test.tsx|—|—|Token invalidé côté serveur
UC-05|01|Recover Password|MISSING|Récupération de mot de passe|Utilisateur|absent|Keycloak SMTP (non configuré)|—|—|0|Flux et email absents|Configurer Keycloak forgot-password|Email reçu + reset fonctionnel
UC-06|01|Verify Email|MISSING|Vérification de l'adresse email|Utilisateur|absent|Keycloak verify email (désactivé)|—|—|0|Non activé|Activer l'action et SMTP|Compte vérifié avant accès
UC-61|01|Admin Login|PARTIALLY_IMPLEMENTED|Connexion avec rôle administrateur|Admin|auth.tsx|KeycloakRoleConverter, gateway hasRole("admin")|/token|realm_access.roles|AllowedIssuersValidatorTests|Pas de console admin dédiée|UI admin dédiée|403 sur ressources non autorisées
UC-07|02|Complete Progressive Onboarding|PARTIALLY_IMPLEMENTED|Étapes profil + Fitzpatrick + sauvegarde|Utilisateur|onboarding.tsx, RequireAuth.tsx|MeController.java|POST /api/v1/me/profile|utilisateurs(nom, prenom, type_peau)|onboarding.test.ts, RequireAuth.test.tsx|Allergies/objectifs/consent non persistés ; double porte d'entrée|DTO étendu + une seule porte|Champs indispensables en DB après onboarding
UC-08|02|Resume Incomplete Onboarding|MISSING|Reprendre un onboarding interrompu|Utilisateur|absent|absent|—|—|0|Aucun état de progression persisté|Modèle OnboardingProgress|Reprise après déconnexion/rechargement
UC-09|02|Accept Privacy and AI Consent|MISSING|Consentement confidentialité et IA|Utilisateur|absent|absent|—|—|0|Consentement non modélisé|ConsentRecord versionné|Horodatage et version conservés
UC-10|03|View Personal Profile|PARTIALLY_IMPLEMENTED|Consulter profil personnel|Utilisateur|settings.tsx, use-auth.ts|MeController.java|GET /api/v1/me/profile|utilisateurs|api.test.ts, use-auth.test.tsx|Préférences d'interface encore locales (explicitement séparées)|DTO dédié si persistance multi-appareil|Profil réel après rechargement
UC-11|03|Update Personal Information|IMPLEMENTED|Modifier nom/prénom|Utilisateur|settings.tsx (formulaire serveur)|MeController.java::PATCH|PATCH /api/v1/me/profile|utilisateurs|api.test.ts (meApi.updateProfile), IdentitySecurityTests|—|—|Valeurs persistées et relues après rechargement
UC-12|03|Update Skin Profile|PARTIALLY_IMPLEMENTED|Modifier type de peau|Utilisateur|settings.tsx (Fitzpatrick serveur)|MeController, UtilisateurController|PATCH /api/v1/me/profile, PUT /utilisateurs/{id}/type-peau|utilisateurs.type_peau|IdentitySecurityTests, api.test.ts|Écran self-service branché ; champs déclarés limités|Étendre les champs du profil|Ownership vérifié côté backend
UC-13|03|Complete Fitzpatrick Questionnaire|PARTIALLY_IMPLEMENTED|Questionnaire phototype I-VI|Utilisateur|settings.tsx (choix I-VI persisté)|recommendation.service.ts, MeController|POST/PATCH /api/v1/me/profile|utilisateurs.type_peau|onboarding.test.ts, api.test.ts|Choix simple, pas un questionnaire structuré|Questions + validation serveur|Réponses enregistrées et distinctes des observations IA
UC-14|03|Update Skin Preferences|UI_ONLY|Objectifs et préférences|Utilisateur|preferences.ts, settings.tsx|absent|—|—|preferences.test.ts|localStorage uniquement (distinguer du profil serveur)|DTO + endpoints backend|Persistence multi-appareil
UC-15|03|View Subscription Status|IMPLEMENTED|Voir statut Premium|Utilisateur|subscription.tsx|BillingService, BillingController|GET /api/v1/billing/subscription|abonnements|subscription.test.tsx (3), api.test.ts, BillingSecurityTests (11)|—|—|Statut et entitlement dérivés du backend
AS-01|04|Skin Questionnaire|PARTIALLY_IMPLEMENTED|Réponses déclarées par l'utilisateur|Utilisateur|onboarding.tsx|MeController|POST /api/v1/me/profile|utilisateurs|onboarding.test.ts|Champs limités (nom, prénom, type)|Étendre le contrat|Données déclarées séparées des observations IA
AS-02|04|Concerns, habits, sensitivities|MISSING|Préoccupations, habitudes, sensibilités|Utilisateur|analysis.tsx (saisie manuelle)|absent|—|—|0|Non modélisé|Modèle Assessment|Validation + persistance
UC-16|05|Upload Facial Images|PARTIALLY_IMPLEMENTED|1 à 5 photos faciales avec consentement|Utilisateur|ChatPanel.tsx, aiApi.analyzeVision|vision_service.py|POST /api/v1/ai/vision/analyze|Aucune image persistée|ChatPanel.test.tsx, api.test.ts|Pas de stockage privé ni URL signée|Volume chiffré / objet storage|Upload privé + suppression effective
UC-17|05|Validate Uploaded Images|IMPLEMENTED|MIME, taille, dimensions, EXIF, consentement|Utilisateur/Système|ChatPanel.tsx|vision_service.py, router.py::_read_upload_bounded|POST /vision/analyze|—|test_vision.py (12), test_upload_limits.py (4)|—|—|Fichiers invalides rejetés avant lecture intégrale
UC-18|05|Start AI Skin Analysis|PARTIALLY_IMPLEMENTED|Démarrer une analyse d'image|Utilisateur|ChatPanel.tsx|router.py::analyze_vision|POST /vision/analyze|—|test_vision.py|Appel synchrone, pas de statut de job|Job + statut|Statuts visibles et persistés
UC-19|05|Process Facial Images|NEEDS_VALIDATION|Traitement réel des images|Utilisateur|Sans objet|vision_service.py (QUALITY_ONLY)|—|—|12 tests unitaires|Aucun modèle d'analyse cutanée validé|Modèle audité + intégration propre|Résultats reproductibles et documentés
UC-20|05|Generate Skin Analysis Results|MISSING|Scores, grades, détections|Utilisateur|analyses saisies manuellement|absent|—|—|0|Interdit d'inventer des scores|Modèle validé ou statut maintenu MISSING|Aucune donnée fabriquée
UC-21|05|Consolidate Skin Profile|MISSING|Fusion déclarations + observations|Utilisateur|absent|absent|—|—|0|Pas de consolidation|Service dédié|Distinction Déclaré/Observé conservée
UC-22|05|View Skin Analysis Results|PARTIALLY_IMPLEMENTED|Afficher les résultats|Utilisateur|analysis.tsx|AnalyseController|GET /analyses/utilisateur/{id}|analyses|api.test.ts|Valeurs saisies manuellement|Lier à une analyse réelle|Résultat cohérent avec la source
UC-23|05|View Analysis History|PARTIALLY_IMPLEMENTED|Historique des analyses|Utilisateur|analysis.tsx|AnalyseService|GET /analyses/utilisateur/{id}|analyses|api.test.ts|Pas de pagination ni filtres|Pagination et filtres|Liste paginée par propriétaire
UC-24|05|Compare Skin Analyses|MISSING|Comparer deux analyses|Utilisateur|axe temporel à dates réelles (UC-29)|absent|—|—|analysis-chart.test.ts (2)|Dates synthétiques supprimées, comparaison deux analyses absente|Vue comparaison dédiée|Comparaison fondée sur des dates réelles
UC-25|05|Delete Skin Analysis|IMPLEMENTED|Supprimer une analyse|Utilisateur|analysis.tsx (Dialog)|AnalyseController ownership|DELETE /analyses/{id}|analyses|api.test.ts (204)|—|—|Seul le propriétaire supprime, 204
CO-01|06|Consolidation, confidence, history|MISSING|Niveau de confiance et historique des modifications|Utilisateur|absent|absent|—|—|0|Module absent|Event store + DTO dédié|Versioning visible et non destructif
UC-26|07|View Dashboard|PARTIALLY_IMPLEMENTED|Données dynamiques et états vides|Utilisateur|dashboard.tsx|AnalyseController, AlerteV1Controller|GET /analyses, GET /alertes|analyses, alertes|api.test.ts|« Live sync » et « Ce soir » statiques ; pas d'état d'erreur|Brancher routine/progress|États vides/chargement/erreur réels
UC-27|07|View Skin Health Score|PARTIALLY_IMPLEMENTED|Score 0-100|Utilisateur|GlowRing.tsx|AnalyseCutanee.score|GET /analyses|analyses.score|0|Score saisi manuellement|Calcul et méthode documentés|Score dérivé d'une méthode réelle
UC-28|07|View Skin Age Comparison|PARTIALLY_IMPLEMENTED|Âge réel vs âge peau|Utilisateur|dashboard.tsx, analysis.tsx|AnalyseCutanee|GET /analyses|age_reel, age_peau|0|Valeurs saisies manuellement|Expliquer la méthode|Comparaison réelle
UC-29|07|Track Skin Evolution|IMPLEMENTED|Suivi temporel|Utilisateur|analysis.tsx, analysis-chart.ts|AnalyseService|GET /analyses|analyses.dateAnalyse|analysis-chart.test.ts (2), api.test.ts|—|—|Chronologie réelle, triée, sans date synthétique
UC-30|07|View Personalized Insights|UI_ONLY|Recommandations personnalisées|Utilisateur|analysis.tsx (Objectifs)|absent|—|—|0|Formule cosmétique calculée localement|Service d'insights serveur|Insights fondés sur des données persistées
HI-01|08|History list, filters, pagination|PARTIALLY_IMPLEMENTED|Liste, filtres, consultation|Utilisateur|analysis.tsx|AnalyseService|GET /analyses/utilisateur/{id}|analyses|api.test.ts|Pas de filtres ni pagination|Endpoint paginé|Contrôle de propriété maintenu
UC-31|09|Generate AM Routine|IMPLEMENTED|Génération déterministe AM|Utilisateur|routine.tsx|recommendation.service.ts, routines.service.ts|POST /utilisateurs/{id}/routine/regenerer|routines MongoDB|Jest 53|—|—|Routine persistée et relue
UC-32|09|Generate PM Routine|IMPLEMENTED|Génération déterministe PM|Utilisateur|routine.tsx|idem|idem|idem|Jest 53|—|—|Routine persistée et relue
UC-33|09|View Skincare Routine|IMPLEMENTED|Affichage AM/PM|Utilisateur|routine.tsx|routine-ms|GET /routines/user/{id}|routines|guards.spec.ts, ownership.spec.ts|—|—|Affichage après rechargement
UC-34|10|Customize Routine|PARTIALLY_IMPLEMENTED|Mode édition des étapes|Utilisateur|routine.tsx|routines.service.ts|PUT /routines/user/{id}/steps|routines.steps|routine-order.test.ts|Pas d'ajout ni suppression d'étape|UI + API dédiées|Modifications persistées
UC-35|10|Reorder Routine Steps|IMPLEMENTED|Réordonnancement persisté|Utilisateur|routine.tsx, routine-order.ts|routines.service.ts|PUT /routines/user/{id}/steps|routines.steps|routine-order.test.ts|DnD souris uniquement|Équivalent clavier/tactile|Ordre relu après rechargement
UC-36|10|Add Routine Step|MISSING|Ajouter une étape|Utilisateur|absent|absent|—|—|0|Pas d'UI ni d'endpoint|Endpoint + UI|Étape ajoutée persistée
UC-37|10|Remove Routine Step|MISSING|Retirer une étape|Utilisateur|absent|absent|—|—|0|Idem|Idem|Étape supprimée persistée
UC-38|10|Save Routine Changes|PARTIALLY_IMPLEMENTED|Enregistrement des changements|Utilisateur|routine.tsx (steps), settings.tsx (local)|routine-ms|PUT /routines/user/{id}/steps|routines|tests|Préférences personnelles restent locales|Brancher toutes les écritures|Tout est persisté côté serveur
UC-39|11|Detect Ingredient Conflicts|IMPLEMENTED|8 règles déterministes + RabbitMQ|Utilisateur|routine.tsx (conflicts)|RabbitMQConfig, AlerteService|GET /routines/user/{id}/conflicts|alertes|RabbitMQReliabilityTests (5)|—|—|Règles testées et idempotentes
UC-40|11|View Conflict Details|PARTIALLY_IMPLEMENTED|Sévérité et explication|Utilisateur|routine.tsx|AlerteV1Controller.java|GET /api/v1/alertes|alertes|AlertReadAndPaginationTests|Détails limités|Enrichir le DTO|Explication lisible
UC-41|11|Alternative Recommendations|PARTIALLY_IMPLEMENTED|Solutions alternatives|Utilisateur|absent|règles d'ingrédients|—|—|0|Non affiché|UI + source révisable|Alternative proposée
UC-42|12|Start AI Conversation|PARTIALLY_IMPLEMENTED|Créer une conversation|Utilisateur|ChatPanel::startNew|router.py|POST /conversations|conversations|test_conversation_persistence|createConversation non utilisé|Brancher la création explicite|Conversation créée avant le 1er message
UC-43|12|Ask General Skincare Question|PARTIALLY_IMPLEMENTED|Question générale|Utilisateur|ChatPanel|router.py, chat_service.py|POST /chat|messages|test_chat.py (12)|Ollama non exécuté réellement|Valider le modèle|Réponse sourcée et sûre
UC-44|12|Ask Personalized Question|PARTIALLY_IMPLEMENTED|Question avec contexte autorisé|Utilisateur|ChatPanel|router.py, chat_service.py|POST /chat|messages|test_chat.py|Contexte profil non connecté|Adaptateur autorisé|Contexte minimal et isolé par sub
UC-45|12|Retrieve User Context|PARTIALLY_IMPLEMENTED|Profil/routine autorisés|Utilisateur|—|chat_service, tools/registry|—|—|test_tools.py (17)|Pas d'adaptateur réel vers profil/routine|Connecteur en lecture seule|Données autorisées uniquement
UC-46|12|Generate AI Response|PARTIALLY_IMPLEMENTED|Génération LLM sécurisée|Utilisateur|ChatPanel, AiMarkdown|router.py, rag_service.py|POST /chat|messages|test_chat.py, test_safety.py|LLM mocké en CI|Validation réelle avec Ollama|Réponse testable sans invention
UC-47|12|View Conversation History|IMPLEMENTED|Historique persistant|Utilisateur|ChatPanel|conversation_store.py|GET /conversations/{id}|conversations, messages|test_conversation_persistence.py (5)|—|—|Messages rechargés après redémarrage
UC-48|12|Clear Conversation History|IMPLEMENTED|Suppression de l'historique|Utilisateur|ChatPanel|conversation_store.py|DELETE /conversations/{id}|messages (cascade)|test_conversations_idor.py (10)|—|—|204 et ownership respecté
UC-49|12|Upgrade for Premium AI Features|PARTIALLY_IMPLEMENTED|Passer à Premium depuis le chat|Utilisateur|Navbar Premium, subscription.tsx|billing + ai-service|POST /api/v1/billing/checkout|paiements PENDING|subscription.test.tsx, api.test.ts|Checkout sandbox branché ; quotas IA non différenciés par plan|Entitlement serveur côté IA|Limites Standard/Premium appliquées côté IA
UC-50|13|View Subscription Plans|IMPLEMENTED|Plans, prix, durée, avantages|Utilisateur|subscription.tsx|BillingPlan, BillingController|GET /api/v1/billing/plans|catalogue serveur immuable|subscription.test.tsx, api.test.ts|—|—|Plans renvoyés par le backend
UC-51|13|Compare Subscription Plans|MISSING|Comparaison Free/Premium|Utilisateur|absent|—|—|—|0|Absent|UI de comparaison|Avantages comparés depuis le backend
UC-52|13|Subscribe to Premium|PARTIALLY_IMPLEMENTED|Initier une souscription|Utilisateur|subscription.tsx (checkout)|BillingService::checkout|POST /api/v1/billing/checkout|paiements PENDING|subscription.test.tsx, api.test.ts, checkoutNeActivePasPremium|Aucun provider réel ; activation par webhook uniquement|Configurer un provider réel|Activation uniquement après webhook valide
UC-57|13|View Subscription Details|IMPLEMENTED|Début/fin/statut|Utilisateur|subscription.tsx|BillingService::subscription|GET /api/v1/billing/subscription|abonnements|subscription.test.tsx, api.test.ts|—|—|Dates réelles et entitlement serveur
UC-58|13|Renew Subscription|PARTIALLY_IMPLEMENTED|Renouvellement|Utilisateur|absent|BillingService::handleWebhook|POST /api/v1/billing/webhook|abonnements|webhookValideActivePremium, extensionSansEcrasement|Sandbox uniquement|Valider un provider réel|endDate prolongée après confirmation
UC-59|13|Cancel Subscription Renewal|IMPLEMENTED|Annuler le renouvellement|Utilisateur|subscription.tsx|BillingService::cancelRenewal|PATCH /api/v1/billing/subscription/cancel|abonnements.annule_le|subscription.test.tsx, api.test.ts, annulationConserveAcces|—|—|Accès conservé jusqu'à endDate
UC-60|13|View Payment History|IMPLEMENTED|Historique des paiements|Utilisateur|subscription.tsx|BillingService::payments|GET /api/v1/billing/payments|paiements|subscription.test.tsx, api.test.ts, BillingSecurityTests (11)|—|—|Liste filtrée par sub du JWT
UC-53|14|Initiate Payment|PARTIALLY_IMPLEMENTED|Créer une transaction|Utilisateur|absent|BillingService::checkout|POST /api/v1/billing/checkout|paiements PENDING|checkoutNeActivePasPremium, catalogueServeur|Aucun provider réel|Brancher provider + UI|Montant serveur, aucun montant frontend accepté
UC-54|14|Process Payment|NEEDS_VALIDATION|Traitement par le fournisseur|Utilisateur/Fournisseur|absent|sandbox serveur + provider réel|—|payments|0|Pas d'accès à un provider réel|Configurer sandbox externe|Transaction confirmée par le fournisseur
UC-55|14|Validate Payment Webhook|PARTIALLY_IMPLEMENTED|Signature HMAC et idempotence|Fournisseur|absent|BillingService::handleWebhook|POST /api/v1/billing/webhook|payment_webhook_events|signatureInvalide, rejeuWebhookIgnore, montantIncoherentRefuse|Sandbox vérifié, provider réel non validé|Configurer le provider réel|Signature invalide → 401 ; rejeu sans effet
UC-56|14|Activate Premium Subscription|PARTIALLY_IMPLEMENTED|Activation après confirmation|Utilisateur|absent|BillingService::activerAbonnement|webhook SUCCEEDED|abonnements ACTIVE|webhookValideActivePremium, paiementEchoueSansActivation|Sandbox vérifié, provider réel non validé|Configurer le provider réel|Seul un webhook valide active Premium
UC-62|15|View Admin Dashboard|MISSING|Statistiques plateforme|Admin|absent|absent|—|—|0|Absent|P3-01|KPI issus de données réelles
UC-63|15|View User List|IMPLEMENTED|Liste des utilisateurs|Admin|settings.tsx|UtilisateurController|GET /utilisateurs|utilisateurs|api.test.ts|—|—|Rôle admin vérifié côté serveur
UC-64|15|Search User|PARTIALLY_IMPLEMENTED|Recherche utilisateur|Admin|settings.tsx (filtre client)|absent|—|—|0|Pas de recherche serveur|Pagination + filtre API|Recherche paginée côté backend
UC-65|15|View User Account Details|IMPLEMENTED|Détail d'un compte|Admin|settings.tsx|UtilisateurController|GET /utilisateurs/{id}|utilisateurs|api.test.ts|—|—|Détail réel, admin seulement
UC-66|15|Suspend User Account|MISSING|Suspendre un compte|Admin|absent|absent|—|—|0|Aucun champ de statut|Champ actif + endpoint|Compte suspendu sans accès
UC-67|15|Reactivate User Account|MISSING|Réactiver un compte|Admin|absent|absent|—|—|0|Idem|Idem|Accès restauré
UC-68|15|View Subscription List|PARTIALLY_IMPLEMENTED|Liste des abonnements|Admin|settings.tsx (AdminBillingTables)|AdminBillingController|GET /api/v1/admin/billing/subscriptions|abonnements|api.test.ts, adminListingsProteger|UI branchée, test de rendu admin absent|Ajouter un test UI admin|403 pour un utilisateur standard
UC-69|15|Manage Subscription Plans|MISSING|Créer/modifier des plans|Admin|absent|PlanCatalog immuable (Phase 3)|GET /billing/plans|—|0|Pas d'écran ni d'écriture|P3-01|CRUD admin persisté
UC-70|15|View Payment Transactions|PARTIALLY_IMPLEMENTED|Transactions|Admin|settings.tsx (AdminBillingTables)|AdminBillingController|GET /api/v1/admin/billing/payments|paiements|api.test.ts, adminListingsProteger|UI branchée, test de rendu admin absent|Ajouter un test UI admin|Liste admin filtrée
UC-71|15|View System Logs|MISSING|Journaux système|Admin|absent|absent|—|—|0|Absent|P3-01|Logs horodatés et consultables
UC-72|15|Configure Platform Settings|MISSING|Paramètres plateforme|Admin|absent|absent|—|—|0|Absent|P3-01|Configuration persistée
UC-73|16|Upload Knowledge Document|PARTIALLY_IMPLEMENTED|Ingestion d'un document|Admin|aucune UI|knowledge/ingest|POST /api/v1/ai/knowledge/ingest|vector store|test_rag.py (28)|Pas d'interface admin|UI + client|Ingestion tracée avec métadonnées
UC-74|16|Validate Knowledge Document|PARTIALLY_IMPLEMENTED|Validation et licence|Admin|aucune UI|KnowledgeMetadata|—|—|test_rag.py|Validation des champs serveur seulement|Workflow de validation|validated_by obligatoire et tracé
UC-75|16|Index Knowledge Document|PARTIALLY_IMPLEMENTED|Chunking et indexation|Admin|aucune UI|ingestion_service|POST /knowledge/ingest|chunks|test_rag.py|Store mémoire par défaut|Valider Chroma|Index persistant
UC-76|16|Search Knowledge Base|PARTIALLY_IMPLEMENTED|Recherche sémantique|Utilisateur|citations du chat|retrieval_service|POST /chat|chunks|test_rag.py|Embeddings lexiques de repli|Embeddings Ollama réels|Passages pertinents sourcés
UC-77|16|Generate Answer with Citations|IMPLEMENTED|Réponse avec citations vérifiées|Utilisateur|ChatPanel|rag_service, citation_service|POST /chat|messages|test_rag.py|—|—|Citations validées, abstention si preuve faible
UC-78|16|Manage Knowledge Documents|MISSING|Lister/modifier/supprimer|Admin|absent|absent|—|—|0|Absent|P3-02|CRUD documentaire admin
UC-79|16|Monitor AI Service|PARTIALLY_IMPLEMENTED|Health, readiness, métriques, modèle|Ops|absent|/health, /ready, /metrics, middleware|GET /health, GET /ready, GET /metrics|—|test_health_metrics.py (8), test_readiness.py (2)|Dashboards actifs absents|P3-04|/ready explicite et dashboards actifs
NT-01|17|Routine reminders|MISSING|Rappels de routine|Utilisateur|notifications.tsx (état explicite « aucun service branché »)|absent|—|—|0|Données fictives retirées ; aucun backend de rappel|Modèle de rappel réel|Rappels issus du backend
NT-02|17|Analysis complete notification|MISSING|Analyse terminée|Utilisateur|absent|absent|—|—|0|Absent|Événement + notification|Notification livrée et tracée
NT-03|17|Preferences and mark-as-read|PARTIALLY_IMPLEMENTED|Préférences et historique|Utilisateur|notifications.tsx, api.ts|AlerteV1Controller|PATCH /api/v1/alertes/{id}/read, PATCH /api/v1/alertes/read-all|alertes.lu|AlertReadAndPaginationTests (5), api.test.ts (2)|Préférences encore locales|P2-03|Lecture marquée persistée
SEC-01|18|Audit log of sensitive actions|PARTIALLY_IMPLEMENTED|Journalisation des actions|Admin/Ops|aucune UI|ai-service/audit_log.py|—|—|tests AI|Pas de journal centralisé Java|P3-01|Événements horodatés sans PII
SEC-02|18|Correlation IDs|IMPLEMENTED|Traçabilité des requêtes|Ops|—|core/middleware.py|—|—|test_middleware|—|—|ID présent dans les logs
SEC-03|18|Metrics and monitoring|PARTIALLY_IMPLEMENTED|Métriques et readiness|Ops|absent|/metrics AI, /ready AI, Prometheus|GET /metrics, GET /ready|—|test_health_metrics.py, test_readiness.py|Cibles Prometheus/dashboards à valider|P3-04|Dashboards et alertes opérationnels
SEC-04|18|Rate limiting|IMPLEMENTED|Limitation des requêtes IA|Ops|—|ai-service/app/core/rate_limit.py, config.py|POST /chat, POST /vision/analyze (429)|—|test_rate_limit.py (9)|Limiteur local non distribué, quotas non différenciés Premium|Store partagé + quotas par plan|429 après seuil configuré
SEC-05|18|Demo credentials and exposed ports|MISSING|Secrets par défaut et exposition réseau|Ops|absent|docker-compose.yml, application.properties, realm JSON|—|—|0|Identifiants de démonstration versionnés, ports hôte larges|Injecter des secrets et restreindre à la Gateway|Secret externe et surface réseau minimale
SEC-06|18|TLS and HSTS|MISSING|Transport chiffré et en-têtes de sécurité|Ops|absent|Gateway, reverse-proxy|—|—|0|HTTP seul, aucun HSTS|Certificat + redirection HTTPS + HSTS|HTTPS enforced
SEC-07|18|Blocking CI checks|PARTIALLY_IMPLEMENTED|Vérifications CI bloquantes et cohérentes|Ops|absent|.github/workflows/ci.yml, ci-cd.yml|—|—|docker compose config --quiet (×2) exécuté en local|Aucun run GitHub live vérifié localement|Examiner le prochain run ; garder les audits bloquants|Aucun continue-on-error, JDK aligné, profil AI validé
INT-01|08|RabbitMQ producer exchange contract|IMPLEMENTED|Exchange et routing keys explicites|Système|absent|AnalyseService, UtilisateurService, RabbitMQConfig|skinbeauty.exchange|—|RabbitMQPublisherContractTests (2)|—|—|Java → NestJS livré sans perte silencieuse
AI-01|05|Bounded upload reads|IMPLEMENTED|Limiter la lecture avant validation de taille|Utilisateur/Système|ChatPanel.tsx|router.py::_read_upload_bounded|POST /vision/analyze, POST /knowledge/ingest|—|test_upload_limits.py (4)|—|—|Aucun corps surdimensionné matérialisé
"""

header = (
    "| ID | Module | Use case | Description | Acteur | Statut | Fichiers frontend | "
    "Fichiers backend | Endpoints | Entités / tables | Tests existants | Problèmes constatés | "
    "Travail restant | Critères d'acceptation |\n"
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n"
)
lines = []
counts = {}
invalid = []
for raw in ROWS.strip().splitlines():
    parts = raw.split("|")
    if len(parts) != 14:
        invalid.append(f"{len(parts)} champs: {raw}")
        continue
    parts = [p.strip() if p.strip() not in ("", "-") else "—" for p in parts]
    status = parts[3]
    counts[status] = counts.get(status, 0) + 1
    ordered = [parts[0], parts[1], parts[2], parts[4], parts[5], parts[3]] + parts[6:]
    lines.append("| " + " | ".join(ordered) + " |")

out = [
    "# CDC_TRACEABILITY — DeepSkyn / SkinBeauty\n\n",
    "> Matrice de traçabilité produite en Phase 1 (2026-11-26) puis mise à jour après implémentation. "
    "Générateur reproductible : `python scripts/gen_traceability.py` depuis la racine du dépôt. "
    "Source fonctionnelle : cahier des charges officiel (`Project 07 _DeepSkyn – AI-Powered Dermatological Companion.pdf`). "
    "Source architecturale : documentation technique du dépôt. Preuve : code et tests exécutés.\n\n",
    "## Règles appliquées\n\n",
    "- `IMPLEMENTED` : parcours de bout en bout vérifié, persistance, gestion d'erreur et tests exécutés.\n",
    "- `PARTIALLY_IMPLEMENTED` : éléments réels mais chaîne incomplète.\n",
    "- `UI_ONLY` : interface sans backend réel. `MOCKED` : données simulées. `MISSING` : absent. "
    "`BROKEN` : existant défectueux. `NEEDS_VALIDATION` : présent mais non prouvé.\n",
    "- Les identifiants `UC-16..25`, `UC-42..49`, `UC-73..79` n'existent pas dans le dépôt. "
    "Ils sont conservés ici tels que demandés dans la mission et rapprochés des exigences réelles "
    "`R-01..R-26` / `M-01..M-20` de `docs/audit/REQUIREMENTS_TRACEABILITY.md`. "
    "Les lignes `AS-*`, `CO-*`, `HI-*`, `NT-*`, `SEC-*` couvrent les modules sans numérotation d'UC fournie.\n",
    "- Le cahier impose React/TS/Tailwind, NestJS/Prisma, PostgreSQL, Vertex AI/Gemini, Cloud Storage et Konnect. "
    "Le dépôt utilise TanStack React/TS/Tailwind, Keycloak, Spring Boot, NestJS, FastAPI/Ollama, MySQL/MongoDB/SQLite. "
    "Déviation architecturale documentée, non un motif pour déclarer un module terminé.\n\n",
    "## Matrice\n\n",
    header,
    "\n".join(lines),
    "\n\n## Synthèse\n\n| Statut | Nombre |\n|---|---:|\n",
]
if invalid:
    raise SystemExit("Lignes invalides:\n" + "\n".join(invalid))

for status in ("IMPLEMENTED", "PARTIALLY_IMPLEMENTED", "UI_ONLY", "MOCKED", "MISSING", "BROKEN", "NEEDS_VALIDATION"):
    out.append(f"| {status} | {counts.get(status, 0)} |\n")
out.append(f"\n**Total exigences tracées : {len(lines)}**\n")

Path("docs/CDC_TRACEABILITY.md").write_text("".join(out), encoding="utf-8")
print(f"CDC_TRACEABILITY.md: {len(lines)} lignes, {counts}")
