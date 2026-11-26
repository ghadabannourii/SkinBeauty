package tn.esprit.microservice.profilms.billing;

/** Cycle de vie d'une tentative de paiement du sandbox. */
public enum StatutPaiement {
    PENDING,
    SUCCEEDED,
    FAILED
}
