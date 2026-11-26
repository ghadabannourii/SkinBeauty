package tn.esprit.microservice.profilms.billing;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.util.matcher.AntPathRequestMatcher;

/**
 * Chaîne de sécurité dédiée au webhook Stripe : Stripe n'a pas de JWT, il
 * prouve son identité via la signature HMAC vérifiée dans StripeBillingService.
 *
 * @Order(0) rend cette chaîne prioritaire pour CETTE URL uniquement ; toute
 * autre requête continue d'utiliser la configuration de sécurité existante.
 */
@Configuration
public class StripeWebhookSecurityConfig {

    @Bean
    @Order(0)
    public SecurityFilterChain stripeWebhookFilterChain(HttpSecurity http) throws Exception {
        http.securityMatcher(new AntPathRequestMatcher("/api/v1/billing/webhook/stripe", "POST"))
                .csrf(csrf -> csrf.disable())
                .sessionManagement(session ->
                        session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth.anyRequest().permitAll());
        return http.build();
    }
}
