package tn.esprit.microservice.profilms.billing;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.HexFormat;
import java.util.Optional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

/** Preuves exécutables de l'adaptateur Stripe : HTTP mocké, signature mockée. */
class StripeBillingTests {

    private static final String CLE = "sk_test_unittest";
    private static final String SECRET_WEBHOOK = "whsec_unittest";
    private static final String CHECKOUT_ID = "checkout-stripe-unittest";
    private static final String SESSION_ID = "cs_test_123";
    private static final String EVENT_ID = "evt_stripe_123";

    private final HttpClient httpClient = mock(HttpClient.class);
    private final AbonnementRepository abonnements = mock(AbonnementRepository.class);
    private final PaiementRepository paiements = mock(PaiementRepository.class);
    private final PaymentWebhookEventRepository evenements = mock(PaymentWebhookEventRepository.class);
    private final BillingService billingService =
            new BillingService(abonnements, paiements, evenements);
    private final StripeBillingService service =
            new StripeBillingService(billingService, paiements, httpClient);

    @BeforeEach
    void configurer() {
        ReflectionTestUtils.setField(service, "secretKey", CLE);
        ReflectionTestUtils.setField(service, "webhookSecret", SECRET_WEBHOOK);
        ReflectionTestUtils.setField(service, "successUrl", "http://localhost:3000/subscription");
    }

    private HttpResponse<String> reponseStripe(int statut, String corps) {
        @SuppressWarnings("unchecked")
        HttpResponse<String> reponse = mock(HttpResponse.class);
        when(reponse.statusCode()).thenReturn(statut);
        when(reponse.body()).thenReturn(corps);
        return reponse;
    }

    private Paiement paiementEnAttente() {
        return new Paiement(
                1L, 7L, CHECKOUT_ID, "PREMIUM_MONTHLY", new BigDecimal("9.99"), "EUR",
                StatutPaiement.PENDING, "STRIPE", SESSION_ID, LocalDateTime.now(), null);
    }

    private String payload(String type, String paiementStatus, long centimes, String devise) {
        return "{\"id\":\"" + EVENT_ID + "\",\"type\":\"" + type + "\",\"data\":{\"object\":{"
                + "\"id\":\"" + SESSION_ID + "\","
                + "\"client_reference_id\":\"" + CHECKOUT_ID + "\","
                + "\"payment_status\":\"" + paiementStatus + "\","
                + "\"amount_total\":" + centimes + ","
                + "\"currency\":\"" + devise + "\","
                + "\"payment_intent\":\"pi_test_123\","
                + "\"metadata\":{\"checkoutId\":\"" + CHECKOUT_ID
                + "\",\"planCode\":\"PREMIUM_MONTHLY\"}"
                + "}}}";
    }

    private String signer(String corps) throws Exception {
        return signer(corps, SECRET_WEBHOOK, Instant.now().getEpochSecond());
    }

    private String signer(String corps, String secret, long timestamp) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        String hex = HexFormat.of().formatHex(
                mac.doFinal((timestamp + "." + corps).getBytes(StandardCharsets.UTF_8)));
        return "t=" + timestamp + ",v1=" + hex;
    }

    @Test
    @DisplayName("Checkout Stripe : montant serveur, session enregistrée, aucun accès accordé")
    void checkoutStripe() throws Exception {
        // Le mock de réponse est créé AVANT le `when(...)` : Mockito interdit
        // d'imbriquer une création de mock dans l'argument de `thenReturn`.
        HttpResponse<String> reponse = reponseStripe(200,
                "{\"id\":\"cs_test_123\",\"url\":\"https://checkout.stripe.com/c/pay/cs_test_123\"}");
        when(httpClient.<String>send(any(HttpRequest.class), any())).thenReturn(reponse);

        StripeCheckoutResponse resultat = service.checkout(7L, "premium_monthly");

        assertFalse(resultat.isSandbox());
        assertEquals(new BigDecimal("9.99"), resultat.getMontant());
        assertEquals("EUR", resultat.getDevise());
        assertEquals("https://checkout.stripe.com/c/pay/cs_test_123", resultat.getCheckoutUrl());
        assertNotNull(resultat.getInstructions());

        ArgumentCaptor<HttpRequest> requete = ArgumentCaptor.forClass(HttpRequest.class);
        verify(httpClient).send(requete.capture(), any());
        assertEquals("https://api.stripe.com/v1/checkout/sessions",
                requete.getValue().uri().toString());
        assertEquals("Bearer " + CLE,
                requete.getValue().headers().firstValue("Authorization").orElse(null));
        assertEquals(resultat.getCheckoutId(),
                requete.getValue().headers().firstValue("Idempotency-Key").orElse(null));

        String formulaire = service.formulaireCheckout(
                BillingPlan.PREMIUM_MONTHLY, resultat.getCheckoutId());
        assertTrue(formulaire.contains(
                "line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=999"));
        assertTrue(formulaire.contains(
                "line_items%5B0%5D%5Bprice_data%5D%5Bcurrency%5D=eur"));
        assertTrue(formulaire.contains("client_reference_id=" + resultat.getCheckoutId()));
        assertTrue(formulaire.contains("metadata%5BcheckoutId%5D=" + resultat.getCheckoutId()));

        ArgumentCaptor<Paiement> paiement = ArgumentCaptor.forClass(Paiement.class);
        verify(paiements).save(paiement.capture());
        assertEquals(StatutPaiement.PENDING, paiement.getValue().getStatut());
        assertEquals("STRIPE", paiement.getValue().getFournisseur());
        assertEquals(SESSION_ID, paiement.getValue().getReferenceFournisseur());
        assertEquals(new BigDecimal("9.99"), paiement.getValue().getMontant());
        assertEquals("EUR", paiement.getValue().getDevise());
        verifyNoInteractions(abonnements, evenements);
    }

    @Test
    @DisplayName("Clé Stripe absente : 503 PROVIDER_NOT_CONFIGURED, aucune écriture")
    void cleAbsente() {
        ReflectionTestUtils.setField(service, "secretKey", "");

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.checkout(7L, "PREMIUM_MONTHLY"));

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, ex.getStatusCode());
        assertTrue(ex.getReason().contains("PROVIDER_NOT_CONFIGURED"));
        verifyNoInteractions(httpClient, paiements, abonnements, evenements);
    }

    @Test
    @DisplayName("Webhook Stripe valide : activation via BillingService puis idempotence par eventId")
    void webhookValidePuisRejeu() throws Exception {
        when(paiements.findByCheckoutId(CHECKOUT_ID)).thenReturn(Optional.of(paiementEnAttente()));
        when(paiements.save(any(Paiement.class))).thenAnswer(inv -> inv.getArgument(0));
        when(evenements.existsById(EVENT_ID)).thenReturn(false, true);
        when(evenements.save(any(PaymentWebhookEvent.class))).thenAnswer(inv -> inv.getArgument(0));
        when(abonnements.findByUtilisateurId(7L)).thenReturn(Optional.empty());
        when(abonnements.save(any(Abonnement.class))).thenAnswer(inv -> inv.getArgument(0));
        String corps = payload("checkout.session.completed", "paid", 999, "eur");
        String signature = signer(corps);

        WebhookResponse premier = service.handleWebhook(corps, signature);

        assertTrue(premier.isApplied());
        ArgumentCaptor<Abonnement> abonnement = ArgumentCaptor.forClass(Abonnement.class);
        verify(abonnements).save(abonnement.capture());
        assertEquals(StatutAbonnement.ACTIVE, abonnement.getValue().getStatut());
        assertEquals("PREMIUM_MONTHLY", abonnement.getValue().getPlanCode());
        assertEquals("STRIPE", abonnement.getValue().getFournisseur());
        verify(evenements).save(any(PaymentWebhookEvent.class));

        WebhookResponse rejeu = service.handleWebhook(corps, signature);

        assertFalse(rejeu.isApplied());
        assertEquals("IGNORED", rejeu.getStatus());
        verify(abonnements, times(1)).save(any());
        verify(evenements, times(1)).save(any());
    }

    @Test
    @DisplayName("Signature Stripe invalide : 401 sans aucune activation")
    void signatureInvalide() throws Exception {
        String corps = payload("checkout.session.completed", "paid", 999, "eur");

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.handleWebhook(corps, signer(corps, "mauvais-secret",
                        Instant.now().getEpochSecond())));

        assertEquals(HttpStatus.UNAUTHORIZED, ex.getStatusCode());
        verifyNoInteractions(paiements, abonnements, evenements);
    }

    @Test
    @DisplayName("Horodatage hors tolérance (5 min) : 401 sans aucune activation")
    void signatureExpiree() throws Exception {
        String corps = payload("checkout.session.completed", "paid", 999, "eur");
        long ancien = Instant.now().getEpochSecond() - 400;

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.handleWebhook(corps, signer(corps, SECRET_WEBHOOK, ancien)));

        assertEquals(HttpStatus.UNAUTHORIZED, ex.getStatusCode());
        verifyNoInteractions(paiements, abonnements, evenements);
    }

    @Test
    @DisplayName("Montant/devise incohérents : refus même avec une signature valide")
    void montantDeviseIncoherents() throws Exception {
        when(paiements.findByCheckoutId(CHECKOUT_ID)).thenReturn(Optional.of(paiementEnAttente()));
        String corps = payload("checkout.session.completed", "paid", 100, "usd");

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.handleWebhook(corps, signer(corps)));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verify(abonnements, never()).save(any());
        verify(evenements, never()).save(any());
    }

    @Test
    @DisplayName("Session non payée ou événement inconnu : aucun faux paiement réussi")
    void aucunFauxSucces() throws Exception {
        String nonPayee = payload("checkout.session.completed", "unpaid", 999, "eur");
        String inconnu = payload("payment_intent.created", "", 999, "eur");

        WebhookResponse premier = service.handleWebhook(nonPayee, signer(nonPayee));
        WebhookResponse second = service.handleWebhook(inconnu, signer(inconnu));

        assertEquals("IGNORED", premier.getStatus());
        assertEquals("IGNORED", second.getStatus());
        assertFalse(premier.isApplied());
        assertFalse(second.isApplied());
        verifyNoInteractions(paiements, abonnements, evenements);
    }
}
