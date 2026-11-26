package tn.esprit.microservice.configserver;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.InputStream;
import java.util.Properties;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.cloud.client.discovery.EnableDiscoveryClient;
import org.springframework.cloud.config.server.EnableConfigServer;

/** Tests de configuration du serveur de configuration (ex-`contextLoads()` vide supprimé). */
class ConfigServerApplicationTests {

    @Test
    @DisplayName("L'application est bien un Config Server inscrit à Eureka")
    void annotationsDuConfigServerPresentes() {
        assertNotNull(ConfigServerApplication.class.getAnnotation(EnableConfigServer.class));
        assertNotNull(ConfigServerApplication.class.getAnnotation(EnableDiscoveryClient.class));
    }

    @Test
    @DisplayName("Le backend natif classpath:/config est configuré sur le port 8888")
    void configurationNativeDuConfigServer() throws Exception {
        Properties props = new Properties();
        try (InputStream in = getClass().getResourceAsStream("/application.properties")) {
            assertTrue(in != null, "application.properties doit être sur le classpath");
            props.load(in);
        }

        assertEquals("native", props.getProperty("spring.profiles.active"));
        assertEquals("classpath:/config",
                props.getProperty("spring.cloud.config.server.native.searchLocations"));
        assertEquals("8888", props.getProperty("server.port"));
    }
}
