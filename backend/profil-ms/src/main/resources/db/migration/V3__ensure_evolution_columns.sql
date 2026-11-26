-- =============================================================================
-- V3 — Colonnes ajoutées au fil des versions (non destructif, idempotent)
--
-- V1 ne touche pas aux tables déjà existantes. Cette migration garantit que
-- les colonnes introduites après la première version du schéma sont présentes
-- avant le passage de Hibernate en ddl-auto=validate en production.
-- Aucune colonne n'est modifiée ni supprimée : uniquement des ADD CONDITIONNELS.
-- =============================================================================

-- Utilisateur : horodatage de dernière modification.
SET @exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'utilisateurs'
                 AND COLUMN_NAME = 'last_updated_at');
SET @ddl = IF(@exists = 0,
              'ALTER TABLE utilisateurs ADD COLUMN last_updated_at DATETIME(6) NULL',
              'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Alertes : corrélation, idempotence et état de lecture.
SET @exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'alertes_conflits'
                 AND COLUMN_NAME = 'event_id');
SET @ddl = IF(@exists = 0,
              'ALTER TABLE alertes_conflits ADD COLUMN event_id VARCHAR(64) NULL',
              'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'alertes_conflits'
                 AND COLUMN_NAME = 'correlation_id');
SET @ddl = IF(@exists = 0,
              'ALTER TABLE alertes_conflits ADD COLUMN correlation_id VARCHAR(64) NULL',
              'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'alertes_conflits'
                 AND COLUMN_NAME = 'lu');
SET @ddl = IF(@exists = 0,
              'ALTER TABLE alertes_conflits ADD COLUMN lu BIT(1) NOT NULL DEFAULT b''0''',
              'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Facturation : champs optionnels apparus avec le sandbox de paiement.
SET @exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'abonnements'
                 AND COLUMN_NAME = 'annule_le');
SET @ddl = IF(@exists = 0,
              'ALTER TABLE abonnements ADD COLUMN annule_le DATETIME(6) NULL',
              'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'paiements'
                 AND COLUMN_NAME = 'reference_fournisseur');
SET @ddl = IF(@exists = 0,
              'ALTER TABLE paiements ADD COLUMN reference_fournisseur VARCHAR(120) NULL',
              'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'paiements'
                 AND COLUMN_NAME = 'date_paiement');
SET @ddl = IF(@exists = 0,
              'ALTER TABLE paiements ADD COLUMN date_paiement DATETIME(6) NULL',
              'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
