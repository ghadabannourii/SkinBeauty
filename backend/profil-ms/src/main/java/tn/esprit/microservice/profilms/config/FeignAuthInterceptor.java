package tn.esprit.microservice.profilms.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import feign.RequestInterceptor;
import feign.RequestTemplate;
import jakarta.servlet.http.HttpServletRequest;

/**
 * Propage le JWT de l'utilisateur dans les appels Feign (profil-ms → routine-ms).
 *
 * Sans cela, routine-ms recevrait des appels internes sans identité et devrait
 * soit les laisser passer (IDOR), soit exiger un secret partagé. La propagation
 * du token conservé en mémoire côté navigateur permet à routine-ms de résoudre
 * le profil via GET /api/v1/me/profile et de vérifier l'appartenance.
 *
 * Les threads sans requête HTTP (consumers RabbitMQ, seeder) n'ont pas de
 * contexte : aucun header n'est ajouté, ce qui est correct car ces flux ne
 * passent pas par les endpoints HTTP protégés.
 */
@Configuration
public class FeignAuthInterceptor implements RequestInterceptor {

    @Override
    public void apply(RequestTemplate template) {
        if (!(RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attributes)) {
            return;
        }
        HttpServletRequest request = attributes.getRequest();
        String authorization = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (authorization != null && authorization.startsWith("Bearer ")) {
            template.header(HttpHeaders.AUTHORIZATION, authorization);
        }
    }
}
