package tn.esprit.microservice.profilms.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import tn.esprit.microservice.profilms.entity.AlerteConflit;

@Repository
public interface AlerteConflitRepository extends JpaRepository<AlerteConflit, Long> {

    List<AlerteConflit> findByUtilisateurId(Long utilisateurId);

    /** Utilisé pour l'idempotence : un eventId ne doit créer qu'une seule alerte. */
    boolean existsByEventId(String eventId);

    /** Pagination + filtres optionnels sur une seule requête (owner from JWT). */
    @Query("""
            SELECT a FROM AlerteConflit a
            WHERE a.utilisateurId = :userId
              AND (:lu IS NULL OR a.lu = :lu)
              AND (:severite IS NULL OR a.severite = :severite)
            ORDER BY a.dateCreation DESC
            """)
    Page<AlerteConflit> search(
            @Param("userId") Long userId,
            @Param("lu") Boolean lu,
            @Param("severite") String severite,
            Pageable pageable);

    /** Ownership sur une alerte : on ne marque comme lue que la sienne. */
    Optional<AlerteConflit> findByIdAndUtilisateurId(Long id, Long utilisateurId);

    long countByUtilisateurIdAndLuFalse(Long utilisateurId);

    /** Marquage « tout lu » en une seule requête (non destructif). */
    @Modifying
    @Query("UPDATE AlerteConflit a SET a.lu = true WHERE a.utilisateurId = :userId")
    int markAllAsReadByUtilisateurId(@Param("userId") Long utilisateurId);
}
