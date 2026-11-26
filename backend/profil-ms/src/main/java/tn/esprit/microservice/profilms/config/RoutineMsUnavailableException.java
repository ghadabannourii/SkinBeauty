package tn.esprit.microservice.profilms.config;

/**
 * Erreur explicite émise par le fallback Feign quand routine-ms est indisponible.
 *
 * Aucune routine vide, liste vide ou valeur par défaut n'est fabriquée : le
 * contrôleur existant traduit cette RuntimeException en HTTP 503. Le message
 * est volontairement fixe (pas de détails internes exposés au client) ; la
 * cause reste attachée pour les logs serveur.
 */
public class RoutineMsUnavailableException extends RuntimeException {

    public static final String MESSAGE =
            "routine-ms indisponible : aucune donnée de routine n'est fabriquée localement";

    public RoutineMsUnavailableException(Throwable cause) {
        super(MESSAGE, cause);
    }
}
