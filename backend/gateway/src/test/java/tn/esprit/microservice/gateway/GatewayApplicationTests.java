package tn.esprit.microservice.gateway;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.InputStream;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.stream.Collectors;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

/**
 * Tests réels de la passerelle (ex-`contextLoads()` vide supprimé) :
 *  - conversion des rôles Keycloak en autorités Spring Security ;
 *  - contrat de configuration des routes et du resource server JWT.
 */
class GatewayApplicationTests {

    private final KeycloakRoleConverter converter = new KeycloakRoleConverter();

    private Jwt jwtAvecRealmAccess(Object realmAccess) {
        Jwt.Builder builder = Jwt.withTokenValue("token-de-test")
                .header("alg", "none")
                .issuedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(300));
        if (realmAccess != null) {
            builder.claim("realm_access", realmAccess);
        }
        return builder.build();
    }

    @Test
    @DisplayName("Les rôles realm_access de Keycloak deviennent des autorités ROLE_*")
    void rolesKeycloakConvertisEnAutorites() {
        Jwt jwt = jwtAvecRealmAccess(Map.of("roles", List.of("user", "admin")));

        Set<String> authorities = converter.convert(jwt).stream()
                .map(GrantedAuthority::getAuthority)
                .collect(Collectors.toSet());

        assertEquals(Set.of("ROLE_user", "ROLE_admin"), authorities);
    }

    @Test
    @DisplayName("Un JWT sans realm_access n'obtient aucun rôle (fail-closed)")
    void jwtSansRealmAccessSansRole() {
        assertTrue(converter.convert(jwtAvecRealmAccess(null)).isEmpty());
    }

    @Test
    @DisplayName("Un realm_access sans clé 'roles' n'obtient aucun rôle")
    void realmAccessSansRolesSansAutorite() {
        assertTrue(converter.convert(jwtAvecRealmAccess(Map.of("other", "value"))).isEmpty());
    }

    @Test
    @DisplayName("La passerelle route PROFIL-MS, ROUTINE-MS et ai-service, avec priorité sur /api/v1/ai/**")
    void contratDeConfigurationDeLaPasserelle() throws Exception {
        Properties props = new Properties();
        try (InputStream in = getClass().getResourceAsStream("/application.properties")) {
            assertTrue(in != null, "application.properties doit être sur le classpath");
            props.load(in);
        }

        assertEquals("lb://PROFIL-MS", props.getProperty("spring.cloud.gateway.routes[0].uri"));
        assertEquals("lb://ROUTINE-MS", props.getProperty("spring.cloud.gateway.routes[1].uri"));
        assertTrue(props.getProperty("spring.cloud.gateway.routes[0].predicates[0]")
                .contains("/analyses/**"));
        assertEquals("http://ai-service:8000", props.getProperty("spring.cloud.gateway.routes[2].uri"));
        assertTrue(props.getProperty("spring.cloud.gateway.routes[2].predicates[0]")
                .contains("/api/v1/ai/**"));
        // Sans cet ordre, /api/v1/** de PROFIL-MS capturerait les appels IA.
        assertEquals("0", props.getProperty("spring.cloud.gateway.routes[2].order"));
        assertTrue(Integer.parseInt(props.getProperty("spring.cloud.gateway.routes[0].order"))
                > Integer.parseInt(props.getProperty("spring.cloud.gateway.routes[2].order")));
        assertFalse(String.valueOf(props.get("spring.security.oauth2.resourceserver.jwt.jwk-set-uri"))
                .isEmpty(), "Le JWK set URI doit être configuré (JWT vérifié, pas decoding naïf)");
        assertEquals("9999", props.getProperty("server.port"));
    }
}
