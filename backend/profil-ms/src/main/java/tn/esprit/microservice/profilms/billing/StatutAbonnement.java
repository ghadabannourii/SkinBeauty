package tn.esprit.microservice.profilms.billing;

/** État persisté d'un abonnement. L'accès Premium dépend aussi de la date de fin. */
public enum StatutAbonnement {
    ACTIVE,
    CANCELLED,
    EXPIRED
}
