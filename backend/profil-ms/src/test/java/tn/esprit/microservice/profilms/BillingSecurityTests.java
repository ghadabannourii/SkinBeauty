package tn.esprit.microservice.profilms;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import tn.esprit.microservice.profilms.billing.Abonnement;
import tn.esprit.microservice.profilms.billing.AbonnementRepository;
import tn.esprit.microservice.profilms.billing.AdminBillingController;
import tn.esprit.microservice.profilms.billing.BillingService;
import tn.esprit.microservice.profilms.billing.CheckoutRequest;
import tn.esprit.microservice.profilms.billing.CheckoutResponse;
import tn.esprit.microservice.profilms.billing.Paiement;
import tn.esprit.microservice.profilms.billing.PaiementRepository;
import tn.esprit.microservice.profilms.billing.PaymentWebhookEvent;
import tn.esprit.microservice.profilms.billing.PaymentWebhookEventDto;
import tn.esprit.microservice.profilms.billing.PaymentWebhookEventRepository;
import tn.esprit.microservice.profilms.billing.PlanDto;
import tn.esprit.microservice.profilms.billing.StatutAbonnement;
import tn.esprit.microservice.profilms.billing.StatutPaiement;
import tn.esprit.microservice.profilms.billing.SubscriptionDto;
import tn.esprit.microservice.profilms.billing.WebhookResponse;
import tn.esprit.microservice.profilms.service.CurrentUserService;

/** Preuves exécutables du sandbox de facturation et de ses garde-fous. */
class BillingSecurityTests {

    private static final String SECRET = "sandbox-webhook-secret-unittest";
    private static final String CHECKOUT = "checkout-1234";
    private static final String EVENT_ID = "evt-paiement-1234";

    private Jwt jwt(String sub, String... roles) {
        Jwt.Builder builder = Jwt.withTokenValue("token-de-test")
                .header("alg", "none")
                .claim("sub", sub)
                .claim("email", sub + "@deepskyn.tn");
        if (roles.length > 0) {
            builder.claim("realm_access", Map.of("roles", List.of(roles)));
        }
        return builder.build();
    }

    private HttpStatusCode statusOf(Runnable action) {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class, action::run);
        return ex.getStatusCode();
    }

    private BillingService service(AbonnementRepository abonnements,
                                   PaiementRepository paiements,
                                   PaymentWebhookEventRepository events,
                                   String secret) {
        BillingService service = new BillingService(abonnements, paiements, events);
        ReflectionTestUtils.setField(service, "webhookSecret", secret);
        return service;
    }

    private Paiement paiementEnAttente() {
        return new Paiement(
                7L, 7L, CHECKOUT, "PREMIUM_MONTHLY", new BigDecimal("9.99"), "EUR",
                StatutPaiement.PENDING, "SANDBOX", null, LocalDateTime.now().minusMinutes(2), null);
    }

    private PaymentWebhookEventDto evenement(String type, String statut, BigDecimal montant) {
        return new PaymentWebhookEventDto(
                EVENT_ID, type, CHECKOUT, "pay-provider-1", statut, montant, "EUR");
    }

    private String signer(PaymentWebhookEventDto event, String secret) throws Exception {
        String payload = String.join("|",
                event.getEventId(),
                event.getEventType(),
                event.getCheckoutId(),
                event.getStatus(),
                event.getMontant().toPlainString(),
                event.getDevise());
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return HexFormat.of().formatHex(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)));
    }

    @Test
    @DisplayName("Le catalogue et les montants viennent du serveur, pas du client")
    void catalogueServeur() {
        BillingService service = service(mock(AbonnementRepository.class),
                mock(PaiementRepository.class), mock(PaymentWebhookEventRepository.class), SECRET);

        List<PlanDto> plans = service.plans();

        assertEquals(3, plans.size());
        assertEquals(new BigDecimal("9.99"), plans.stream()
                .filter(plan -> "PREMIUM_MONTHLY".equals(plan.getCode()))
                .findFirst().orElseThrow().getMontant());
        assertFalse(plans.stream().filter(plan -> "FREE".equals(plan.getCode()))
                .findFirst().orElseThrow().isPremium());
        // Aucun champ montant n'est exposé dans la demande de checkout.
        assertEquals(1, CheckoutRequest.class.getDeclaredFields().length);
    }

    @Test
    @DisplayName("Un checkout ne crée qu'une commande PENDING : Premium reste inactif")
    void checkoutNeActivePasPremium() {
        AbonnementRepository abonnements = mock(AbonnementRepository.class);
        PaiementRepository paiements = mock(PaiementRepository.class);
        when(abonnements.findByUtilisateurId(7L)).thenReturn(Optional.empty());
        BillingService service = service(abonnements, paiements,
                mock(PaymentWebhookEventRepository.class), SECRET);

        CheckoutResponse response = service.checkout(7L, "premium_monthly");

        assertTrue(response.isSandbox());
        assertEquals(new BigDecimal("9.99"), response.getMontant());
        ArgumentCaptor<Paiement> captor = ArgumentCaptor.forClass(Paiement.class);
        verify(paiements).save(captor.capture());
        assertEquals(StatutPaiement.PENDING, captor.getValue().getStatut());
        assertEquals(new BigDecimal("9.99"), captor.getValue().getMontant());
        assertEquals(7L, captor.getValue().getUtilisateurId());
        assertFalse(service.subscription(7L).isPremium());
        verify(abonnements, never()).save(any());
    }

    @Test
    @DisplayName("Une signature invalide est rejetée en 401 sans aucune écriture")
    void signatureInvalide() throws Exception {
        AbonnementRepository abonnements = mock(AbonnementRepository.class);
        PaiementRepository paiements = mock(PaiementRepository.class);
        PaymentWebhookEventRepository events = mock(PaymentWebhookEventRepository.class);
        BillingService service = service(abonnements, paiements, events, SECRET);
        PaymentWebhookEventDto event = evenement(
                "PAYMENT_SUCCEEDED", "SUCCEEDED", new BigDecimal("9.99"));
        String signature = signer(event, "mauvais-secret");

        assertEquals(HttpStatus.UNAUTHORIZED,
                statusOf(() -> service.handleWebhook(event, signature)));
        verifyNoInteractions(abonnements, paiements, events);
    }

    @Test
    @DisplayName("Un webhook valide active Premium, marque le paiement et mémorise l'eventId")
    void webhookValideActivePremium() throws Exception {
        AbonnementRepository abonnements = mock(AbonnementRepository.class);
        PaiementRepository paiements = mock(PaiementRepository.class);
        PaymentWebhookEventRepository events = mock(PaymentWebhookEventRepository.class);
        when(events.existsById(EVENT_ID)).thenReturn(false);
        when(paiements.findByCheckoutId(CHECKOUT)).thenReturn(Optional.of(paiementEnAttente()));
        when(abonnements.findByUtilisateurId(7L)).thenReturn(Optional.empty());
        when(abonnements.save(any(Abonnement.class))).thenAnswer(inv -> inv.getArgument(0));
        when(events.save(any(PaymentWebhookEvent.class))).thenAnswer(inv -> inv.getArgument(0));
        BillingService service = service(abonnements, paiements, events, SECRET);
        PaymentWebhookEventDto event = evenement(
                "PAYMENT_SUCCEEDED", "SUCCEEDED", new BigDecimal("9.99"));

        WebhookResponse response = service.handleWebhook(event, signer(event, SECRET));

        assertTrue(response.isApplied());
        ArgumentCaptor<Abonnement> abo = ArgumentCaptor.forClass(Abonnement.class);
        verify(abonnements).save(abo.capture());
        assertEquals(StatutAbonnement.ACTIVE, abo.getValue().getStatut());
        assertEquals("PREMIUM_MONTHLY", abo.getValue().getPlanCode());
        assertTrue(abo.getValue().getDateFin().isAfter(abo.getValue().getDateDebut()));
        ArgumentCaptor<Paiement> paiement = ArgumentCaptor.forClass(Paiement.class);
        verify(paiements).save(paiement.capture());
        assertEquals(StatutPaiement.SUCCEEDED, paiement.getValue().getStatut());
        verify(events).save(any(PaymentWebhookEvent.class));
    }

    @Test
    @DisplayName("Un webhook rejoué est ignoré : aucun second paiement ni abonnement")
    void rejeuWebhookIgnore() throws Exception {
        AbonnementRepository abonnements = mock(AbonnementRepository.class);
        PaiementRepository paiements = mock(PaiementRepository.class);
        PaymentWebhookEventRepository events = mock(PaymentWebhookEventRepository.class);
        when(events.existsById(EVENT_ID)).thenReturn(true);
        BillingService service = service(abonnements, paiements, events, SECRET);
        PaymentWebhookEventDto event = evenement(
                "PAYMENT_SUCCEEDED", "SUCCEEDED", new BigDecimal("9.99"));

        WebhookResponse response = service.handleWebhook(event, signer(event, SECRET));

        assertFalse(response.isApplied());
        assertEquals("IGNORED", response.getStatus());
        verify(paiements, never()).save(any());
        verify(abonnements, never()).save(any());
        verify(events, never()).save(any());
    }

    @Test
    @DisplayName("Un montant incohérent est refusé même avec une signature valide")
    void montantIncoherentRefuse() throws Exception {
        AbonnementRepository abonnements = mock(AbonnementRepository.class);
        PaiementRepository paiements = mock(PaiementRepository.class);
        PaymentWebhookEventRepository events = mock(PaymentWebhookEventRepository.class);
        when(events.existsById(EVENT_ID)).thenReturn(false);
        when(paiements.findByCheckoutId(CHECKOUT)).thenReturn(Optional.of(paiementEnAttente()));
        BillingService service = service(abonnements, paiements, events, SECRET);
        PaymentWebhookEventDto event = evenement(
                "PAYMENT_SUCCEEDED", "SUCCEEDED", new BigDecimal("1.00"));
        String signature = signer(event, SECRET);

        assertEquals(HttpStatus.BAD_REQUEST,
                statusOf(() -> service.handleWebhook(event, signature)));
        verify(abonnements, never()).save(any());
        verify(paiements, never()).save(any());
    }

    @Test
    @DisplayName("Un échec de paiement n'active pas Premium")
    void paiementEchoueSansActivation() throws Exception {
        AbonnementRepository abonnements = mock(AbonnementRepository.class);
        PaiementRepository paiements = mock(PaiementRepository.class);
        PaymentWebhookEventRepository events = mock(PaymentWebhookEventRepository.class);
        when(events.existsById(EVENT_ID)).thenReturn(false);
        when(paiements.findByCheckoutId(CHECKOUT)).thenReturn(Optional.of(paiementEnAttente()));
        BillingService service = service(abonnements, paiements, events, SECRET);
        PaymentWebhookEventDto event = evenement(
                "PAYMENT_FAILED", "FAILED", new BigDecimal("9.99"));

        service.handleWebhook(event, signer(event, SECRET));

        ArgumentCaptor<Paiement> paiement = ArgumentCaptor.forClass(Paiement.class);
        verify(paiements).save(paiement.capture());
        assertEquals(StatutPaiement.FAILED, paiement.getValue().getStatut());
        verify(abonnements, never()).save(any());
    }

    @Test
    @DisplayName("Annuler le renouvellement conserve l'accès Premium déjà payé")
    void annulationConserveAcces() {
        AbonnementRepository abonnements = mock(AbonnementRepository.class);
        Abonnement actif = new Abonnement(
                1L, 7L, "PREMIUM_MONTHLY", StatutAbonnement.ACTIVE,
                LocalDateTime.now().minusDays(2), LocalDateTime.now().plusDays(10),
                null, "SANDBOX");
        when(abonnements.findByUtilisateurId(7L)).thenReturn(Optional.of(actif));
        when(abonnements.save(any(Abonnement.class))).thenAnswer(inv -> inv.getArgument(0));
        BillingService service = service(abonnements, mock(PaiementRepository.class),
                mock(PaymentWebhookEventRepository.class), SECRET);

        SubscriptionDto apresAnnulation = service.cancelRenewal(7L);

        assertNotNull(apresAnnulation.getAnnuleLe());
        assertTrue(apresAnnulation.isPremium());
        assertTrue(service.subscription(7L).isPremium());
    }

    @Test
    @DisplayName("Les listings admin refusent un utilisateur standard")
    void adminListingsProteger() {
        BillingService service = service(mock(AbonnementRepository.class),
                mock(PaiementRepository.class), mock(PaymentWebhookEventRepository.class), SECRET);
        CurrentUserService currentUser = mock(CurrentUserService.class);
        AdminBillingController controller = new AdminBillingController(service, currentUser);

        assertEquals(HttpStatus.FORBIDDEN, statusOf(() -> controller.subscriptions(jwt("user-sub", "user"))));
        assertEquals(HttpStatus.FORBIDDEN, statusOf(() -> controller.payments(jwt("user-sub", "user"))));

        when(currentUser.isAdmin(jwt("admin-sub", "admin"))).thenReturn(true);
        assertTrue(controller.subscriptions(jwt("admin-sub", "admin")).isEmpty());
        assertTrue(controller.payments(jwt("admin-sub", "admin")).isEmpty());
    }

    @Test
    @DisplayName("Sans secret configuré, aucun webhook n'est accepté (fail-closed)")
    void secretAbsentEchoueFerme() {
        BillingService service = service(mock(AbonnementRepository.class),
                mock(PaiementRepository.class), mock(PaymentWebhookEventRepository.class), "");
        PaymentWebhookEventDto event = evenement(
                "PAYMENT_SUCCEEDED", "SUCCEEDED", new BigDecimal("9.99"));

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE,
                statusOf(() -> service.handleWebhook(event, "signature-quelconque")));
    }

    @Test
    @DisplayName("Une extension reprend à la date de fin sans écraser l'abonnement en cours")
    void extensionSansEcrasement() throws Exception {
        AbonnementRepository abonnements = mock(AbonnementRepository.class);
        PaiementRepository paiements = mock(PaiementRepository.class);
        PaymentWebhookEventRepository events = mock(PaymentWebhookEventRepository.class);
        LocalDateTime finInitiale = LocalDateTime.now().plusDays(5);
        Abonnement existant = new Abonnement(
                1L, 7L, "PREMIUM_MONTHLY", StatutAbonnement.ACTIVE,
                LocalDateTime.now().minusDays(25), finInitiale, null, "SANDBOX");
        when(events.existsById(EVENT_ID)).thenReturn(false);
        when(paiements.findByCheckoutId(CHECKOUT)).thenReturn(Optional.of(paiementEnAttente()));
        when(abonnements.findByUtilisateurId(7L)).thenReturn(Optional.of(existant));
        when(abonnements.save(any(Abonnement.class))).thenAnswer(inv -> inv.getArgument(0));
        BillingService service = service(abonnements, paiements, events, SECRET);
        PaymentWebhookEventDto event = evenement(
                "PAYMENT_SUCCEEDED", "SUCCEEDED", new BigDecimal("9.99"));

        service.handleWebhook(event, signer(event, SECRET));

        ArgumentCaptor<Abonnement> captor = ArgumentCaptor.forClass(Abonnement.class);
        verify(abonnements).save(captor.capture());
        assertEquals(finInitiale, captor.getValue().getDateDebut());
        assertTrue(captor.getValue().getDateFin().isAfter(finInitiale));
        assertNotEquals(finInitiale, captor.getValue().getDateFin());
    }
}
