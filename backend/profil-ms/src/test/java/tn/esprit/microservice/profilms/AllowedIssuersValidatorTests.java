package tn.esprit.microservice.profilms;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;


import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;

import tn.esprit.microservice.profilms.security.AllowedIssuersValidator;

/** L'issuer du navigateur et celui du Docker doivent être acceptés, les autres non. */
class AllowedIssuersValidatorTests {

    private static final String INTERNAL = "http://keycloak:8099/realms/SkinBeautyRealm";
    private static final String BROWSER = "http://localhost:8099/realms/SkinBeautyRealm";

    private static Jwt jwt(String issuer) {
        return Jwt.withTokenValue("token")
                .header("alg", "RS256")
                .claim("sub", "sub-test")
                .issuer(issuer)
                .build();
    }

    @Test
    void accepteLesDeuxIssuersDuMemeRealm() {
        AllowedIssuersValidator validator =
                AllowedIssuersValidator.fromCommaSeparated(INTERNAL + " , " + BROWSER);

        assertFalse(validator.validate(jwt(INTERNAL)).hasErrors());
        assertFalse(validator.validate(jwt(BROWSER)).hasErrors());
        assertEquals(2, validator.allowedIssuers().size());
    }

    @Test
    void refuseUnRealmEtrangerEtUnIssuerAbsent() {
        AllowedIssuersValidator validator =
                AllowedIssuersValidator.fromCommaSeparated(INTERNAL + "," + BROWSER);

        assertTrue(validator.validate(jwt("http://evil.example/realm")).hasErrors());
        assertTrue(validator.validate(jwt(null)).hasErrors());
    }

    @Test
    void refuseUneConfigurationVide() {
        org.junit.jupiter.api.Assertions.assertThrows(
                IllegalArgumentException.class,
                () -> AllowedIssuersValidator.fromCommaSeparated(" , "));
    }
}
