package tn.esprit.microservice.gateway;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.reactive.EnableWebFluxSecurity;
import org.springframework.security.config.web.server.ServerHttpSecurity;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.NimbusReactiveJwtDecoder;
import org.springframework.security.oauth2.jwt.ReactiveJwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.ReactiveJwtGrantedAuthoritiesConverterAdapter;
import org.springframework.security.oauth2.server.resource.authentication.ReactiveJwtAuthenticationConverter;
import org.springframework.security.web.server.SecurityWebFilterChain;

/**
 * Configuration de sécurité de la Gateway DeepSkyn.
 *
 * ── Sécurité Keycloak avec gestion des rôles ──────────────────────────────
 *
 * Le JWT émis par Keycloak contient les rôles dans :
 *   "realm_access": { "roles": ["user", "admin"] }
 *
 * KeycloakRoleConverter extrait ces rôles et les transforme en authorities :
 *   "user"  → ROLE_user  → hasRole("user")  ou hasAnyRole("USER", "ADMIN")
 *   "admin" → ROLE_admin → hasRole("admin")
 *
 * ── Politique d'accès ─────────────────────────────────────────────────────
 *   - /actuator/**, /eureka/** → public (monitoring interne)
 *   - GET sur les ressources   → ROLE_user ou ROLE_admin
 *   - CRUD utilisateurs        → ROLE_admin uniquement
 *   - Sous-ressources appartenant à l'utilisateur connecté
 *     (type-peau, routine/regenerer) → ROLE_user ou ROLE_admin ; l'ownership
 *     est vérifiée dans profil-ms à partir du claim « sub »
 *   - POST /analyses           → ROLE_user ou ROLE_admin (profil-ms vérifie
 *                                l'appartenance depuis le claim « sub »)
 *   - Tout le reste            → authentifié (token JWT valide)
 */
@Configuration
@EnableWebFluxSecurity
public class SecurityConfig {

    @Value("${spring.security.oauth2.resourceserver.jwt.jwk-set-uri}")
    private String jwkSetUri;

    @Value("${skinbeauty.jwt.allowed-issuers}")
    private String allowedIssuers;

    /**
     * Même liste fermée d'issuers que profil-ms : le token obtenu par le
     * navigateur (issuer localhost) doit traverser la Gateway comme le token
     * interne (issuer keycloak). Signature JWKS et expiration restent vérifiées.
     */
    @Bean
    public ReactiveJwtDecoder reactiveJwtDecoder() {
        NimbusReactiveJwtDecoder decoder =
                NimbusReactiveJwtDecoder.withJwkSetUri(jwkSetUri).build();
        OAuth2TokenValidator<Jwt> validator = new DelegatingOAuth2TokenValidator<>(
                new JwtTimestampValidator(),
                AllowedIssuersValidator.fromCommaSeparated(allowedIssuers));
        decoder.setJwtValidator(validator);
        return decoder;
    }

    /**
     * Converter JWT → AuthenticationToken avec extraction des rôles Keycloak.
     * Utilise KeycloakRoleConverter pour lire realm_access.roles.
     */
    @Bean
    public ReactiveJwtAuthenticationConverter jwtAuthenticationConverter() {
        ReactiveJwtAuthenticationConverter converter = new ReactiveJwtAuthenticationConverter();
        // Injection du converter de rôles Keycloak personnalisé
        converter.setJwtGrantedAuthoritiesConverter(
            new ReactiveJwtGrantedAuthoritiesConverterAdapter(new KeycloakRoleConverter())
        );
        return converter;
    }

    @Bean
    public SecurityWebFilterChain springSecurityFilterChain(ServerHttpSecurity http) {
        http
            // Désactiver CSRF — API REST stateless, JWT suffit
            .csrf(ServerHttpSecurity.CsrfSpec::disable)

            // ── Règles d'autorisation ─────────────────────────────────────
            .authorizeExchange(exchanges -> exchanges

                // Endpoints publics : monitoring + découverte de services
                .pathMatchers("/actuator/**", "/eureka/**").permitAll()

                // Documentation Swagger : publique pour la démo
                .pathMatchers("/api-docs/**", "/swagger-ui/**", "/v3/api-docs/**").permitAll()

                // Webhook de paiement : authentifié par signature HMAC dans profil-ms,
                // pas par un JWT navigateur.
                .pathMatchers(HttpMethod.POST, "/api/v1/billing/webhook").permitAll()

                // Administration de la facturation : rôle vérifié aussi côté profil-ms.
                .pathMatchers("/api/v1/admin/**").hasRole("admin")

                // ── Lecture : rôle user ou admin ──────────────────────────
                // Tous les utilisateurs authentifiés peuvent consulter
                .pathMatchers(HttpMethod.GET, "/utilisateurs/**").hasAnyRole("user", "admin")
                .pathMatchers(HttpMethod.GET, "/analyses/**").hasAnyRole("user", "admin")
                .pathMatchers(HttpMethod.GET, "/alertes/**").hasAnyRole("user", "admin")
                .pathMatchers(HttpMethod.GET, "/routines/**").hasAnyRole("user", "admin")
                .pathMatchers(HttpMethod.GET, "/welcome").hasAnyRole("user", "admin")
                .pathMatchers(HttpMethod.GET, "/health").hasAnyRole("user", "admin")

                // ── Sous-ressources personnelles : le propriétaire peut agir ─
                // Ces chemins sont plus spécifiques que les règles CRUD ci-dessous.
                // profil-ms applique assertOwnership(jwt, id) : un user ne peut
                // modifier que SON type de peau / SA routine.
                .pathMatchers(HttpMethod.PUT, "/utilisateurs/*/type-peau")
                    .hasAnyRole("user", "admin")
                .pathMatchers(HttpMethod.POST, "/utilisateurs/*/routine/regenerer")
                    .hasAnyRole("user", "admin")

                // ── Écriture : rôle admin requis pour l'annuaire ──────────
                .pathMatchers(HttpMethod.POST, "/utilisateurs/**").hasRole("admin")
                .pathMatchers(HttpMethod.PUT, "/utilisateurs/**").hasRole("admin")
                .pathMatchers(HttpMethod.DELETE, "/utilisateurs/**").hasRole("admin")

                // Chaque utilisateur peut créer SA propre analyse : l'ownership
                // est vérifiée côté profil-ms à partir du « sub » du JWT.
                .pathMatchers(HttpMethod.POST, "/analyses/**").hasAnyRole("user", "admin")
                // Chaque utilisateur peut supprimer SES analyses ; profil-ms
                // vérifie l'appartenance à partir du « sub » du JWT.
                .pathMatchers(HttpMethod.DELETE, "/analyses/**").hasAnyRole("user", "admin")

                // Génération de routine : user peut déclencher sur lui-même
                .pathMatchers(HttpMethod.POST, "/routines/**").hasAnyRole("user", "admin")

                // Tout le reste : authentifié
                .anyExchange().authenticated()
            )

            // ── Resource Server JWT avec converter Keycloak ───────────────
            .oauth2ResourceServer(oauth2 -> oauth2
                .jwt(jwt -> jwt
                    .jwtAuthenticationConverter(jwtAuthenticationConverter())
                )
            );

        return http.build();
    }
}
