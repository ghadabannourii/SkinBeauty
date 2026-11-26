package tn.esprit.microservice.profilms.billing;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * Adaptateur Stripe OPTIONNEL. Le sandbox HMAC existant n'est ni modifié ni
 * contourné : ce service n'ajoute que deux endpoints dédiés.
 *
 * Règles conservées :
 *  - montant/devise uniquement issus du catalogue serveur ;
 *  - aucune activation Premium côté checkout ;
 *  - activation uniquement par BillingService après signature Stripe valide ;
 *  - idempotence par identifiant d'événement Stripe.
 */
@Service
public class StripeBillingService {

    private static final String API_URL = "https://api.stripe.com/v1/checkout/sessions";
    private static final String FOURNISSEUR = "STRIPE";
    private static final String DEVISE = "EUR";
    private static final String SUCCESS_URL_PAR_DEFAUT = "http://localhost:3000/subscription";
    private static final long TOLERANCE_SECONDES = 300L;

    private final BillingService billingService;
    private final PaiementRepository paiements;
    private final HttpClient httpClient;
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Value("${stripe.secret.key:}")
    private String secretKey;

    @Value("${stripe.webhook.secret:}")
    private String webhookSecret;

    @Value("${stripe.success.url:}")
    private String successUrl;

    @Autowired
    public StripeBillingService(BillingService billingService, PaiementRepository paiements) {
        this(billingService, paiements,
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build());
    }

    /** Constructeur de test : permet de mocker l'HTTP Stripe sans nouvelle dépendance. */
    StripeBillingService(BillingService billingService, PaiementRepository paiements,
                         HttpClient httpClient) {
        this.billingService = billingService;
        this.paiements = paiements;
        this.httpClient = httpClient;
    }

    /** Crée une session Stripe et une commande PENDING. Aucun accès n'est accordé ici. */
    public StripeCheckoutResponse checkout(Long utilisateurId, String planCode) {
        BillingPlan plan = BillingPlan.fromCode(planCode);
        if (plan == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Code de plan inconnu.");
        }
        if (!plan.estPremium()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Le plan gratuit ne nécessite pas de paiement.");
        }
        if (secretKey == null || secretKey.isBlank()) {
            throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE, "PROVIDER_NOT_CONFIGURED");
        }

        String checkoutId = UUID.randomUUID().toString();
        HttpRequest request = HttpRequest.newBuilder(URI.create(API_URL))
                .timeout(Duration.ofSeconds(15))
                .header("Authorization", "Bearer " + secretKey)
                .header("Content-Type", "application/x-www-form-urlencoded")
                .header("Idempotency-Key", checkoutId)
                .POST(HttpRequest.BodyPublishers.ofString(
                        formulaireCheckout(plan, checkoutId), StandardCharsets.UTF_8))
                .build();

        HttpResponse<String> reponse;
        try {
            reponse = httpClient.send(request,
                    HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw passerelleIndisponible();
        } catch (IOException ex) {
            throw passerelleIndisponible();
        }

        if (reponse.statusCode() < 200 || reponse.statusCode() >= 300) {
            throw passerelleIndisponible();
        }

        JsonNode session;
        try {
            session = objectMapper.readTree(reponse.body());
        } catch (Exception ex) {
            throw passerelleIndisponible();
        }
        String sessionId = session.path("id").asText(null);
        String checkoutUrl = session.path("url").asText(null);
        if (sessionId == null || sessionId.isBlank()
                || checkoutUrl == null || checkoutUrl.isBlank()) {
            throw passerelleIndisponible();
        }

        paiements.save(new Paiement(
                null,
                utilisateurId,
                checkoutId,
                plan.getCode(),
                plan.getMontant(),
                DEVISE,
                StatutPaiement.PENDING,
                FOURNISSEUR,
                sessionId,
                LocalDateTime.now(),
                null));

        return new StripeCheckoutResponse(
                checkoutId,
                plan.getCode(),
                plan.getMontant(),
                DEVISE,
                false,
                checkoutUrl,
                "Paiement Stripe : Premium n'est activé qu'après webhook signé vérifié par le serveur.");
    }

    /**
     * Traite un webhook Stripe. La signature est vérifiée AVANT tout accès à
     * la base ou toute activation ; l'activation passe par BillingService.
     */
    public WebhookResponse handleWebhook(String payload, String signatureHeader) {
        verifierSignature(payload, signatureHeader);

        JsonNode root;
        try {
            root = objectMapper.readTree(payload);
        } catch (Exception ex) {
            throw badRequest("Payload Stripe invalide.");
        }
        if (root == null || !root.isObject()) {
            throw badRequest("Payload Stripe invalide.");
        }

        String eventId = root.path("id").asText("");
        if (eventId.isBlank() || eventId.length() > 120) {
            throw badRequest("Identifiant d'événement Stripe invalide.");
        }

        String type = root.path("type").asText("");
        JsonNode session = root.path("data").path("object");
        String statut = statutPour(type, session);
        if (statut == null) {
            return new WebhookResponse(
                    eventId, false, "IGNORED", "Événement Stripe non pris en charge.");
        }

        String checkoutId = premierNonVide(
                session.path("client_reference_id").asText(""),
                session.path("metadata").path("checkoutId").asText(""));
        if (checkoutId.isBlank()) {
            throw badRequest("Référence de commande Stripe absente.");
        }

        Paiement paiement = paiements.findByCheckoutId(checkoutId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Commande introuvable."));
        verifierMontantEtDevise(session, paiement, "SUCCEEDED".equals(statut));

        String paymentId = premierNonVide(
                session.path("payment_intent").asText(""),
                session.path("id").asText(""),
                "stripe");
        PaymentWebhookEventDto evenement = new PaymentWebhookEventDto(
                eventId,
                "PAYMENT_" + statut,
                checkoutId,
                paymentId,
                statut,
                paiement.getMontant(),
                paiement.getDevise());
        return billingService.applyProviderEvent(evenement, FOURNISSEUR);
    }

    /** Formulaire x-www-form-urlencoded envoyé à Stripe (aucun montant client). */
    String formulaireCheckout(BillingPlan plan, String checkoutId) {
        String succes = successUrl == null || successUrl.isBlank()
                ? SUCCESS_URL_PAR_DEFAUT
                : successUrl.trim();
        String centimes = plan.getMontant()
                .movePointRight(2)
                .setScale(0, RoundingMode.UNNECESSARY)
                .toPlainString();
        return String.join("&",
                param("mode", "payment"),
                param("success_url", succes),
                param("cancel_url", succes),
                param("client_reference_id", checkoutId),
                param("payment_method_types[0]", "card"),
                param("line_items[0][quantity]", "1"),
                param("line_items[0][price_data][currency]", DEVISE.toLowerCase(Locale.ROOT)),
                param("line_items[0][price_data][unit_amount]", centimes),
                param("line_items[0][price_data][product_data][name]", plan.getLibelle()),
                param("metadata[checkoutId]", checkoutId),
                param("metadata[planCode]", plan.getCode()));
    }

    private String statutPour(String type, JsonNode session) {
        if ("checkout.session.completed".equals(type)
                || "checkout.session.async_payment_succeeded".equals(type)) {
            // Sans statut « paid », aucun événement de succès n'est produit.
            return "paid".equalsIgnoreCase(session.path("payment_status").asText(""))
                    ? "SUCCEEDED" : null;
        }
        if ("checkout.session.expired".equals(type)
                || "checkout.session.async_payment_failed".equals(type)) {
            return "FAILED";
        }
        return null;
    }

    private void verifierMontantEtDevise(JsonNode session, Paiement paiement, boolean succes) {
        String devise = session.path("currency").asText("");
        if (!devise.isBlank() && !paiement.getDevise().equalsIgnoreCase(devise)) {
            throw badRequest("Devise Stripe incohérente avec la commande.");
        }
        if (succes && devise.isBlank()) {
            throw badRequest("Devise Stripe absente.");
        }

        JsonNode montant = session.path("amount_total");
        if (montant.isMissingNode() || montant.isNull()) {
            if (succes) {
                throw badRequest("Montant Stripe absent.");
            }
            return;
        }
        BigDecimal attendu = paiement.getMontant()
                .movePointRight(2)
                .setScale(0, RoundingMode.UNNECESSARY);
        if (attendu.compareTo(montant.decimalValue()) != 0) {
            throw badRequest("Montant Stripe incohérent avec la commande.");
        }
    }

    /**
     * HMAC-SHA256 sur « timestamp.payload » (format Stripe), comparaison en
     * temps constant via MessageDigest.isEqual, tolérance de 5 minutes.
     */
    private void verifierSignature(String payload, String signatureHeader) {
        if (webhookSecret == null || webhookSecret.isBlank()) {
            throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE, "Secret de webhook Stripe non configuré.");
        }
        if (payload == null || signatureHeader == null || signatureHeader.isBlank()) {
            throw signatureInvalide("Signature Stripe absente.");
        }

        Long timestamp = null;
        List<String> signatures = new ArrayList<>();
        for (String morceau : signatureHeader.split(",")) {
            String[] parties = morceau.trim().split("=", 2);
            if (parties.length != 2) {
                continue;
            }
            if ("t".equals(parties[0])) {
                try {
                    timestamp = Long.parseLong(parties[1].trim());
                } catch (NumberFormatException ex) {
                    throw signatureInvalide("Signature Stripe invalide.");
                }
            } else if ("v1".equals(parties[0])) {
                signatures.add(parties[1].trim());
            }
        }
        if (timestamp == null || signatures.isEmpty()) {
            throw signatureInvalide("Signature Stripe invalide.");
        }
        if (Math.abs(Instant.now().getEpochSecond() - timestamp) > TOLERANCE_SECONDES) {
            throw signatureInvalide("Signature Stripe expirée.");
        }

        byte[] attendu;
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(webhookSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            attendu = mac.doFinal((timestamp + "." + payload)
                    .getBytes(StandardCharsets.UTF_8));
        } catch (Exception ex) {
            throw signatureInvalide("Signature Stripe invalide.");
        }

        boolean valide = false;
        for (String hex : signatures) {
            byte[] fourni;
            try {
                fourni = HexFormat.of().parseHex(hex.toLowerCase(Locale.ROOT));
            } catch (IllegalArgumentException ex) {
                throw signatureInvalide("Signature Stripe invalide.");
            }
            // OU booléen non court-circuitant : toutes les signatures sont comparées.
            valide |= MessageDigest.isEqual(attendu, fourni);
        }
        if (!valide) {
            throw signatureInvalide("Signature Stripe invalide.");
        }
    }

    private String param(String nom, String valeur) {
        return URLEncoder.encode(nom, StandardCharsets.UTF_8)
                + "="
                + URLEncoder.encode(valeur, StandardCharsets.UTF_8);
    }

    private String premierNonVide(String... valeurs) {
        for (String valeur : valeurs) {
            if (valeur != null && !valeur.isBlank()) {
                return valeur;
            }
        }
        return "";
    }

    private ResponseStatusException signatureInvalide(String message) {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, message);
    }

    private ResponseStatusException passerelleIndisponible() {
        return new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Stripe indisponible.");
    }

    private ResponseStatusException badRequest(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
