-- =============================================================================
-- V2 — Identité Keycloak (migration JIT, non destructive)
--
-- La colonne est nullable : aucune ligne existante n'est modifiée ni supprimée.
-- Une ALTER TABLE ne pouvant pas être conditionnée directement en MySQL, on
-- passe par INFORMATION_SCHEMA + PREPARE/EXECUTE (équivalent d'une procédure
-- stockée, sans laisser d'objet persistant dans la base).
-- =============================================================================

-- 1. Ajout de la colonne uniquement si elle est absente.
SET @keycloak_column_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'utilisateurs'
      AND COLUMN_NAME = 'keycloak_subject'
);
SET @add_keycloak_column = IF(
    @keycloak_column_exists = 0,
    'ALTER TABLE utilisateurs ADD COLUMN keycloak_subject VARCHAR(255) NULL',
    'SELECT 1'
);
PREPARE add_keycloak_column_stmt FROM @add_keycloak_column;
EXECUTE add_keycloak_column_stmt;
DEALLOCATE PREPARE add_keycloak_column_stmt;

-- 2. Index de recherche attendu par @Index(name = "idx_utilisateur_keycloak_subject").
SET @keycloak_index_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'utilisateurs'
      AND INDEX_NAME = 'idx_utilisateur_keycloak_subject'
);
SET @add_keycloak_index = IF(
    @keycloak_index_exists = 0,
    'CREATE INDEX idx_utilisateur_keycloak_subject ON utilisateurs (keycloak_subject)',
    'SELECT 1'
);
PREPARE add_keycloak_index_stmt FROM @add_keycloak_index;
EXECUTE add_keycloak_index_stmt;
DEALLOCATE PREPARE add_keycloak_index_stmt;

-- 3. Unicité : seulement si aucune contrainte unique n'existe déjà ET si les
--    données historiques ne contiennent pas de doublons. En cas de doublons,
--    la migration reste non destructive : elle n'échoue pas et ne corrige rien.
SET @keycloak_unique_exists = (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'utilisateurs'
      AND COLUMN_NAME = 'keycloak_subject'
      AND NON_UNIQUE = 0
);
SET @keycloak_duplicate_groups = (
    SELECT COUNT(*) FROM (
        SELECT keycloak_subject FROM utilisateurs
        WHERE keycloak_subject IS NOT NULL
        GROUP BY keycloak_subject HAVING COUNT(*) > 1
    ) AS doublons
);
SET @add_keycloak_unique = IF(
    @keycloak_unique_exists = 0 AND @keycloak_duplicate_groups = 0,
    'CREATE UNIQUE INDEX uk_utilisateur_keycloak_subject ON utilisateurs (keycloak_subject)',
    'SELECT 1'
);
PREPARE add_keycloak_unique_stmt FROM @add_keycloak_unique;
EXECUTE add_keycloak_unique_stmt;
DEALLOCATE PREPARE add_keycloak_unique_stmt;
