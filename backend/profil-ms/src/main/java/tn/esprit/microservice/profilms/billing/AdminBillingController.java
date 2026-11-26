package tn.esprit.microservice.profilms.billing;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import lombok.RequiredArgsConstructor;
import tn.esprit.microservice.profilms.service.CurrentUserService;

/**Lectures administratives de la facturation : rôle vérifié côté serveur. */
@RestController
@RequestMapping("/api/v1/admin/billing")
@RequiredArgsConstructor
public class AdminBillingController {

    private final BillingService billingService;
    private final CurrentUserService currentUserService;

    @GetMapping("/subscriptions")
    public List<SubscriptionDto> subscriptions(@AuthenticationPrincipal Jwt jwt) {
        requireAdmin(jwt);
        return billingService.allSubscriptions();
    }

    @GetMapping("/payments")
    public List<PaymentDto> payments(@AuthenticationPrincipal Jwt jwt) {
        requireAdmin(jwt);
        return billingService.allPayments();
    }

    private void requireAdmin(Jwt jwt) {
        if (!currentUserService.isAdmin(jwt)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Réservé aux administrateurs.");
        }
    }
}
