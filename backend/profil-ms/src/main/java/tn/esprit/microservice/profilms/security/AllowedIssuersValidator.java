package tn.esprit.microservice.profilms.security;

import java.util.Arrays;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.stream.Collectors;

import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jwt.Jwt;

/**
 * Valide l'émetteur d'un JWT contre une LISTE d'issuers autorisés.
 *
 * Spring Boot ne configure par défaut qu'un seul issuer (`issuer-uri`). Or le
 * même realm Keycloak est vu sous deux noms selon le côté qui appelle :
 *   - `http://keycloak:8099/...`  pour les services dans Docker et les scripts E2E ;
 *   - `http://localhost:8099/...` pour un token obtenu par le navigateur via le
 *     proxy Vite (l'URL de connexion doit rester joignable par le navigateur).
 *
 * Un `DelegatingOAuth2TokenValidator` avec plusieurs `JwtIssuerValidator`
 * appliquerait un ET logique (aucun token ne pourrait les satisfaire tous) :
 * ce validateur applique explicitement un OU, sans jamais passer d'un issuer
 * inconnu. La liste est donc fermée : aucun jeton d'un autre realm n'est accepté.
 */
public final class AllowedIssuersValidator implements OAuth2TokenValidator<Jwt> {

    private final Set<String> allowed;

    public AllowedIssuersValidator(Collection<String> issuers) {
        Set<String> normalized = issuers.stream()
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .collect(Collectors.toCollection(LinkedHashSet::new));
        if (normalized.isEmpty()) {
            throw new IllegalArgumentException("Au moins un issuer JWT doit être configuré");
        }
        this.allowed = Set.copyOf(normalized);
    }

    public static AllowedIssuersValidator fromCommaSeparated(String value) {
        return new AllowedIssuersValidator(Arrays.asList(value.split(",")));
    }

    @Override
    public OAuth2TokenValidatorResult validate(Jwt token) {
        // getIssuer() lève une NullPointerException si le claim « iss » est
        // absent : on lit le brut pour garantir un 401 propre, jamais un 500.
        Object raw = token.getClaims().get("iss");
        String issuer = raw == null ? null : raw.toString();
        if (issuer != null && allowed.contains(issuer)) {
            return OAuth2TokenValidatorResult.success();
        }
        return OAuth2TokenValidatorResult.failure(new OAuth2Error(
                "invalid_token",
                "Issuer JWT non autorisé : " + (issuer == null ? "(absent)" : issuer),
                null));
    }

    public Set<String> allowedIssuers() {
        return allowed;
    }
}
