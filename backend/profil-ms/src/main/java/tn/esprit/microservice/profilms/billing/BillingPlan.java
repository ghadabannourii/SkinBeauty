package tn.esprit.microservice.profilms.billing;

import java.math.BigDecimal;
import java.util.List;

import lombok.Getter;

/**
 * Catalogue immuable des plans du sandbox de facturation.
 *
 * Les montants et durées sont définis CÔTÉ SERVEUR : le client ne transmet
 * qu'un code de plan. Aucun montant reçu du navigateur n'est accepté.
 */
@Getter
public enum BillingPlan {

    FREE("FREE", "Gratuit", "0.00", 0,
            List.of("Profil de base", "Routine de base", "Chat IA limité")),
    PREMIUM_MONTHLY("PREMIUM_MONTHLY", "Premium mensuel", "9.99", 30,
            List.of("Chat IA étendu", "Historique complet", "Insights personnalisés")),
    PREMIUM_YEARLY("PREMIUM_YEARLY", "Premium annuel", "99.00", 365,
            List.of("Chat IA étendu", "Historique complet", "Insights personnalisés", "Économie 2 mois"));

    private final String code;
    private final String libelle;
    private final BigDecimal montant;
    private final int dureeJours;
    private final List<String> avantages;

    BillingPlan(String code, String libelle, String montant, int dureeJours, List<String> avantages) {
        this.code = code;
        this.libelle = libelle;
        this.montant = new BigDecimal(montant);
        this.dureeJours = dureeJours;
        this.avantages = List.copyOf(avantages);
    }

    public boolean estPremium() {
        return this != FREE;
    }

    public static BillingPlan fromCode(String code) {
        if (code == null) {
            return null;
        }
        for (BillingPlan plan : values()) {
            if (plan.code.equalsIgnoreCase(code.trim())) {
                return plan;
            }
        }
        return null;
    }
}
