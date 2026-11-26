-- =============================================================================
-- V1 — Schéma initial (non destructif)
--
-- Les noms de tables/colonnes sont ceux produits par les entités JPA :
--   Utilisateur     -> utilisateurs
--   AnalyseCutanee  -> analyses_cutanees
--   AlerteConflit   -> alertes_conflits + alerte_details (@ElementCollection)
--   Abonnement      -> abonnements (package billing, lecture seule ici)
--   Paiement        -> paiements
--   PaymentWebhookEvent -> payment_webhook_events
--
-- CREATE TABLE IF NOT EXISTS : sur une base déjà existante (historiquement
-- gérée par hibernate ddl-auto=update), cette migration ne modifie aucune
-- ligne et ne supprime aucun objet. Les évolutions de colonnes sont traitées
-- par V2 et V3, également de façon conditionnelle.
-- =============================================================================

CREATE TABLE IF NOT EXISTS utilisateurs (
    id BIGINT NOT NULL AUTO_INCREMENT,
    nom VARCHAR(255) NOT NULL,
    prenom VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL,
    type_peau VARCHAR(255) NOT NULL,
    last_updated_at DATETIME(6) NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_utilisateur_email UNIQUE (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS analyses_cutanees (
    id BIGINT NOT NULL AUTO_INCREMENT,
    utilisateur_id BIGINT NOT NULL,
    score INT NOT NULL,
    age_reel INT NOT NULL,
    age_peau INT NOT NULL,
    date_analyse DATE NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_analyse_utilisateur FOREIGN KEY (utilisateur_id) REFERENCES utilisateurs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS alertes_conflits (
    id BIGINT NOT NULL AUTO_INCREMENT,
    utilisateur_id BIGINT NOT NULL,
    routine_id VARCHAR(255) NOT NULL,
    severite VARCHAR(255) NOT NULL,
    date_creation DATETIME(6) NOT NULL,
    event_id VARCHAR(64) NULL,
    correlation_id VARCHAR(64) NULL,
    lu BIT(1) NOT NULL DEFAULT b'0',
    PRIMARY KEY (id),
    CONSTRAINT uk_alerte_event_id UNIQUE (event_id),
    CONSTRAINT fk_alerte_utilisateur FOREIGN KEY (utilisateur_id) REFERENCES utilisateurs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS alerte_details (
    alerte_id BIGINT NOT NULL,
    detail VARCHAR(255) NULL,
    CONSTRAINT fk_alerte_details_alerte FOREIGN KEY (alerte_id) REFERENCES alertes_conflits (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS abonnements (
    id BIGINT NOT NULL AUTO_INCREMENT,
    utilisateur_id BIGINT NOT NULL,
    plan_code VARCHAR(40) NOT NULL,
    statut VARCHAR(20) NOT NULL,
    date_debut DATETIME(6) NOT NULL,
    date_fin DATETIME(6) NOT NULL,
    annule_le DATETIME(6) NULL,
    fournisseur VARCHAR(30) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_abonnement_utilisateur UNIQUE (utilisateur_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS paiements (
    id BIGINT NOT NULL AUTO_INCREMENT,
    utilisateur_id BIGINT NOT NULL,
    checkout_id VARCHAR(64) NOT NULL,
    plan_code VARCHAR(40) NOT NULL,
    montant DECIMAL(10,2) NOT NULL,
    devise VARCHAR(3) NOT NULL,
    statut VARCHAR(20) NOT NULL,
    fournisseur VARCHAR(30) NOT NULL,
    reference_fournisseur VARCHAR(120) NULL,
    date_creation DATETIME(6) NOT NULL,
    date_paiement DATETIME(6) NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_paiement_checkout UNIQUE (checkout_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_webhook_events (
    event_id VARCHAR(120) NOT NULL,
    event_type VARCHAR(60) NOT NULL,
    checkout_id VARCHAR(64) NOT NULL,
    received_at DATETIME(6) NOT NULL,
    PRIMARY KEY (event_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
