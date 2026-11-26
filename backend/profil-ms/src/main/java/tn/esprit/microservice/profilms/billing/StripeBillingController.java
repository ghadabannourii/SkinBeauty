package tn.esprit.microservice.profilms.billing;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import tn.esprit.microservice.profilms.service.CurrentUserService;

/**
 * Endpoints Stripe, isolés du sandbox. L'identité du checkout vient du JWT ;
 * le webhook est public mais uniquement activé après signature Stripe valide.
 */
@RestController
@RequestMapping("/api/v1/billing")
@RequiredArgsConstructor
@Validated
public class StripeBillingController {

    private final StripeBillingService stripeBillingService;
    private final CurrentUserService currentUserService;

    /** Même contrat que le sandbox : {planCode} uniquement, jamais de montant. */
    @PostMapping("/checkout/stripe")
    public ResponseEntity<StripeCheckoutResponse> checkoutStripe(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody CheckoutRequest body) {
        return ResponseEntity.ok(stripeBillingService.checkout(
                currentUserService.requireProfile(jwt).getId(), body.getPlanCode()));
    }

    /** Webhook Stripe : signature vérifiée dans le service avant toute écriture. */
    @PostMapping("/webhook/stripe")
    public WebhookResponse webhookStripe(
            @RequestBody String payload,
            @RequestHeader(value = "Stripe-Signature", required = false) String signature) {
        return stripeBillingService.handleWebhook(payload, signature);
    }
}
