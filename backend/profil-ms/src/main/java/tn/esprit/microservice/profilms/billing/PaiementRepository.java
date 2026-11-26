package tn.esprit.microservice.profilms.billing;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface PaiementRepository extends JpaRepository<Paiement, Long> {

    Optional<Paiement> findByCheckoutId(String checkoutId);

    List<Paiement> findByUtilisateurIdOrderByDateCreationDesc(Long utilisateurId);

    List<Paiement> findAllByOrderByDateCreationDesc();
}
