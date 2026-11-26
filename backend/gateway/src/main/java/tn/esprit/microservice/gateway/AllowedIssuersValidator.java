package tn.esprit.microservice.gateway;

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
 * Valide l'émetteur d'un JWT contre une liste fermée d'issuers autorisés.
 *
 * Deux noms désignent le même realm selon l'appelant :
 *   - `http://keycloak:8099/...`  usage interne (Docker, E2E) ;
 *   - `http://localhost:8099/...` token obtenu par le navigateur via le proxy Vite.
 *
 * L'opération est un OU explicite entre les valeurs autorisées (et non un ET,
 * ce que produiraient plusieurs JwtIssuerValidator dans un validateur délégué).
 * Tout issuer hors liste — y compris un autre realm — reste rejeté.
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
