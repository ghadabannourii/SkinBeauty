package tn.esprit.microservice.profilms.billing;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface AbonnementRepository extends JpaRepository<Abonnement, Long> {

    Optional<Abonnement> findByUtilisateurId(Long utilisateurId);

    List<Abonnement> findAllByOrderByDateFinDesc();
}
