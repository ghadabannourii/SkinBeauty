package tn.esprit.microservice.profilms.billing;

import java.util.List;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import tn.esprit.microservice.profilms.service.CurrentUserService;

/**
 * API de facturation sandbox. Toute identité vient du claim « sub » du JWT :
 * aucun userId n'est accepté dans le corps ou dans l'URL.
 */
@RestController
@RequestMapping("/api/v1/billing")
@RequiredArgsConstructor
@Validated
public class BillingController {

    private final BillingService billingService;
    private final CurrentUserService currentUserService;

    @GetMapping("/plans")
    public List<PlanDto> plans() {
        return billingService.plans();
    }

    @GetMapping("/subscription")
    public SubscriptionDto subscription(@AuthenticationPrincipal Jwt jwt) {
        return billingService.subscription(currentUserService.requireProfile(jwt).getId());
    }

    @GetMapping("/payments")
    public List<PaymentDto> payments(@AuthenticationPrincipal Jwt jwt) {
        return billingService.payments(currentUserService.requireProfile(jwt).getId());
    }

    /**
     * Crée une commande PENDING. Le corps ne contient que le code du plan :
     * aucun montant frontend ne peut déclencher une activation Premium.
     */
    @PostMapping("/checkout")
    public ResponseEntity<CheckoutResponse> checkout(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody CheckoutRequest body) {
        return ResponseEntity.ok(billingService.checkout(
                currentUserService.requireProfile(jwt).getId(), body.getPlanCode()));
    }

    /** Annulation du renouvellement, sans révoquer l'accès déjà payé. */
    @PatchMapping("/subscription/cancel")
    public SubscriptionDto cancel(@AuthenticationPrincipal Jwt jwt) {
        return billingService.cancelRenewal(currentUserService.requireProfile(jwt).getId());
    }

    /**
     * Webhook signé : volontairement public au niveau HTTP car appelé par le
     * provider. L'authenticité est prouvée par HMAC dans le service, jamais
     * par l'absence de JWT.
     */
    @PostMapping("/webhook")
    public WebhookResponse webhook(
            @Valid @RequestBody PaymentWebhookEventDto body,
            @RequestHeader("X-Webhook-Signature") String signature) {
        return billingService.handleWebhook(body, signature);
    }
}
