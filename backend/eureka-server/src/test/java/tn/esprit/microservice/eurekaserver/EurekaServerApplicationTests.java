package tn.esprit.microservice.eurekaserver;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.InputStream;
import java.util.Properties;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.netflix.eureka.server.EnableEurekaServer;

/** Tests de configuration du registre (ex-`contextLoads()` vide supprimé). */
class EurekaServerApplicationTests {

    @Test
    @DisplayName("L'application active bien le serveur Eureka et l'auto-configuration Spring Boot")
    void annotationsDeDecouvertePresentes() {
        assertNotNull(EurekaServerApplication.class.getAnnotation(EnableEurekaServer.class));
        assertNotNull(EurekaServerApplication.class.getAnnotation(SpringBootApplication.class));
    }

    @Test
    @DisplayName("Le registre ne s'enregistre pas lui-même et écoute sur 8761")
    void configurationDuRegistre() throws Exception {
        Properties props = new Properties();
        try (InputStream in = getClass().getResourceAsStream("/application.properties")) {
            assertTrue(in != null, "application.properties doit être sur le classpath");
            props.load(in);
        }

        // Le serveur Eureka ne doit PAS se déclarer comme client de lui-même.
        assertEquals("false", props.getProperty("eureka.client.register-with-eureka"));
        assertEquals("false", props.getProperty("eureka.client.fetch-registry"));
        assertEquals("false", props.getProperty("eureka.server.enable-self-preservation"));
        assertEquals("8761", props.getProperty("server.port"));
    }
}
