package tn.esprit.microservice.profilms.billing;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import lombok.RequiredArgsConstructor;

/**
 * Sandbox de facturation — aucune intégration provider réelle n'est simulée.
 *
 * Règles de sécurité :
 *  - le montant vient du catalogue serveur, jamais de la requête ;
 *  - Premium n'est dérivé que d'un abonnement ACTIVE non expiré ;
 *  - seul un webhook HMAC-SHA256 valide peut créer un paiement SUCCEEDED ;
 *  - eventId est une clé primaire : un rejeu est un no-op ;
 *  - la signature est comparée en temps constant (MessageDigest.isEqual).
 */
@Service
@RequiredArgsConstructor
@Transactional
public class BillingService {

    private static final String DEVISE_PAR_DEFAUT = "EUR";
    private static final String FOURNISSEUR = "SANDBOX";
    private static final String SIGNATURE_PREFIX = "sha256=";

    private final AbonnementRepository abonnements;
    private final PaiementRepository paiements;
    private final PaymentWebhookEventRepository webhookEvents;

    @Value("${skinbeauty.billing.webhook-secret:}")
    private String webhookSecret;

    /** Catalogue public : aucun secret, aucun calcul côté client. */
    @Transactional(readOnly = true)
    public List<PlanDto> plans() {
        return Arrays.stream(BillingPlan.values())
                .map(plan -> new PlanDto(
                        plan.getCode(),
                        plan.getLibelle(),
                        plan.getMontant(),
                        DEVISE_PAR_DEFAUT,
                        plan.getDureeJours(),
                        plan.getAvantages(),
                        plan.estPremium()))
                .toList();
    }

    /** Crée une commande PENDING. Aucun accès Premium n'est accordé ici. */
    public CheckoutResponse checkout(Long utilisateurId, String planCode) {
        BillingPlan plan = requirePlan(planCode);
        if (!plan.estPremium()) {
            throw badRequest("Le plan gratuit ne nécessite pas de paiement.");
        }
        String checkoutId = UUID.randomUUID().toString();
        Paiement paiement = new Paiement(
                null,
                utilisateurId,
                checkoutId,
                plan.getCode(),
                plan.getMontant(),
                DEVISE_PAR_DEFAUT,
                StatutPaiement.PENDING,
                FOURNISSEUR,
                null,
                LocalDateTime.now(),
                null);
        paiements.save(paiement);

        return new CheckoutResponse(
                checkoutId,
                plan.getCode(),
                plan.getMontant(),
                DEVISE_PAR_DEFAUT,
                true,
                "Sandbox : aucun paiement réel. Seul un webhook HMAC valide active Premium.");
    }

    /** Statut d'abonnement du propriétaire identifié par son « sub ». */
    @Transactional(readOnly = true)
    public SubscriptionDto subscription(Long utilisateurId) {
        return toDto(abonnements.findByUtilisateurId(utilisateurId).orElse(null), LocalDateTime.now());
    }

    /** Historique des paiements du propriétaire identifié par son « sub ». */
    @Transactional(readOnly = true)
    public List<PaymentDto> payments(Long utilisateurId) {
        return paiements.findByUtilisateurIdOrderByDateCreationDesc(utilisateurId)
                .stream()
                .map(this::toDto)
                .toList();
    }

    /** Annule le renouvellement ; l'accès reste ouvert jusqu'à la date de fin. */
    public SubscriptionDto cancelRenewal(Long utilisateurId) {
        LocalDateTime now = LocalDateTime.now();
        Abonnement abonnement = abonnements.findByUtilisateurId(utilisateurId).orElse(null);
        if (abonnement == null
                || abonnement.getStatut() != StatutAbonnement.ACTIVE
                || abonnement.getDateFin() == null
                || !abonnement.getDateFin().isAfter(now)) {
            return toDto(abonnement, now);
        }
        abonnement.setAnnuleLe(now);
        return toDto(abonnements.save(abonnement), now);
    }

    /** Applique un webhook signé, une seule fois par eventId. */
    public WebhookResponse handleWebhook(PaymentWebhookEventDto event, String signatureHeader) {
        verifySignature(event, signatureHeader);
        return applyProviderEvent(event, FOURNISSEUR);
    }

    /**
     * Applique un événement dont la signature a déjà été vérifiée par le
     * provider (HMAC sandbox ou signature Stripe). Le contrôle d'idempotence,
     * la vérification montant/devise et l'entitlement restent identiques à
     * ceux du webhook sandbox.
     */
    WebhookResponse applyProviderEvent(PaymentWebhookEventDto event, String fournisseur) {
        if (webhookEvents.existsById(event.getEventId())) {
            return new WebhookResponse(event.getEventId(), false, "IGNORED", "Événement déjà appliqué.");
        }

        if (!"PAYMENT_SUCCEEDED".equals(event.getEventType())
                && !"PAYMENT_FAILED".equals(event.getEventType())) {
            throw badRequest("Type d'événement non pris en charge.");
        }
        String statutAttendu = event.getEventType().substring("PAYMENT_".length());
        if (!statutAttendu.equalsIgnoreCase(event.getStatus())) {
            throw badRequest("Le statut ne correspond pas au type d'événement.");
        }

        Paiement paiement = paiements.findByCheckoutId(event.getCheckoutId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Commande introuvable."));

        if (event.getMontant() == null
                || event.getMontant().compareTo(paiement.getMontant()) != 0
                || !DEVISE_PAR_DEFAUT.equalsIgnoreCase(event.getDevise())
                || !DEVISE_PAR_DEFAUT.equalsIgnoreCase(paiement.getDevise())) {
            throw badRequest("Montant ou devise incohérent avec la commande.");
        }

        LocalDateTime now = LocalDateTime.now();
        if ("PAYMENT_SUCCEEDED".equals(event.getEventType())) {
            BillingPlan plan = requirePlan(paiement.getPlanCode());
            paiement.setStatut(StatutPaiement.SUCCEEDED);
            paiement.setReferenceFournisseur(event.getPaymentId());
            paiement.setDatePaiement(now);
            paiements.save(paiement);
            activerAbonnement(paiement.getUtilisateurId(), plan, now, fournisseur);
        } else {
            paiement.setStatut(StatutPaiement.FAILED);
            paiement.setReferenceFournisseur(event.getPaymentId());
            paiements.save(paiement);
        }

        webhookEvents.save(new PaymentWebhookEvent(
                event.getEventId(), event.getEventType(), event.getCheckoutId(), now));
        return new WebhookResponse(event.getEventId(), true, "APPLIED", "Événement appliqué.");
    }

    @Transactional(readOnly = true)
    public List<SubscriptionDto> allSubscriptions() {
        LocalDateTime now = LocalDateTime.now();
        return abonnements.findAllByOrderByDateFinDesc()
                .stream()
                .map(abonnement -> toDto(abonnement, now))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<PaymentDto> allPayments() {
        return paiements.findAllByOrderByDateCreationDesc().stream().map(this::toDto).toList();
    }

    private void activerAbonnement(
            Long utilisateurId, BillingPlan plan, LocalDateTime now, String fournisseur) {
        Abonnement abonnement = abonnements.findByUtilisateurId(utilisateurId).orElseGet(Abonnement::new);
        LocalDateTime debut = now;
        if (abonnement.getStatut() == StatutAbonnement.ACTIVE
                && abonnement.getDateFin() != null
                && abonnement.getDateFin().isAfter(now)) {
            debut = abonnement.getDateFin();
        }
        abonnement.setUtilisateurId(utilisateurId);
        abonnement.setPlanCode(plan.getCode());
        abonnement.setStatut(StatutAbonnement.ACTIVE);
        abonnement.setDateDebut(debut);
        abonnement.setDateFin(debut.plusDays(plan.getDureeJours()));
        abonnement.setAnnuleLe(null);
        abonnement.setFournisseur(fournisseur);
        abonnements.save(abonnement);
    }

    private SubscriptionDto toDto(Abonnement abonnement, LocalDateTime now) {
        if (abonnement == null) {
            return new SubscriptionDto(
                    BillingPlan.FREE.getCode(), "FREE", false, false,
                    null, null, null, false, "NONE");
        }
        boolean actif = abonnement.getStatut() == StatutAbonnement.ACTIVE
                && abonnement.getDateFin() != null
                && abonnement.getDateFin().isAfter(now);
        BillingPlan plan = BillingPlan.fromCode(abonnement.getPlanCode());
        return new SubscriptionDto(
                abonnement.getPlanCode(),
                actif ? abonnement.getStatut().name() : "EXPIRED",
                actif,
                actif && plan != null && plan.estPremium(),
                abonnement.getDateDebut(),
                abonnement.getDateFin(),
                abonnement.getAnnuleLe(),
                abonnement.getAnnuleLe() != null,
                abonnement.getFournisseur());
    }

    private PaymentDto toDto(Paiement paiement) {
        return new PaymentDto(
                paiement.getId(),
                paiement.getCheckoutId(),
                paiement.getPlanCode(),
                paiement.getMontant(),
                paiement.getDevise(),
                paiement.getStatut().name(),
                paiement.getFournisseur(),
                paiement.getReferenceFournisseur(),
                paiement.getDateCreation(),
                paiement.getDatePaiement());
    }

    private BillingPlan requirePlan(String planCode) {
        BillingPlan plan = BillingPlan.fromCode(planCode);
        if (plan == null) {
            throw badRequest("Code de plan inconnu.");
        }
        return plan;
    }

    private ResponseStatusException badRequest(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    /**
     * HMAC-SHA256 en temps constant sur les champs qui déterminent l'événement.
     * Une clé vide échoue fermé : aucun webhook ne peut être accepté sans secret
     * configuré côté serveur.
     */
    private void verifySignature(PaymentWebhookEventDto event, String signatureHeader) {
        if (webhookSecret == null || webhookSecret.isBlank()) {
            throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE, "Secret de webhook non configuré.");
        }
        if (signatureHeader == null || signatureHeader.isBlank()
                || event.getMontant() == null || event.getEventId() == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Signature de webhook absente.");
        }

        String payload = String.join("|",
                event.getEventId(),
                String.valueOf(event.getEventType()),
                String.valueOf(event.getCheckoutId()),
                String.valueOf(event.getStatus()),
                event.getMontant().toPlainString(),
                String.valueOf(event.getDevise()));

        byte[] attendu;
        byte[] fourni;
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(webhookSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            attendu = mac.doFinal(payload.getBytes(StandardCharsets.UTF_8));
            String hex = signatureHeader.startsWith(SIGNATURE_PREFIX)
                    ? signatureHeader.substring(SIGNATURE_PREFIX.length())
                    : signatureHeader;
            fourni = HexFormat.of().parseHex(hex.trim().toLowerCase(Locale.ROOT));
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Signature de webhook invalide.");
        }

        if (!MessageDigest.isEqual(attendu, fourni)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Signature de webhook invalide.");
        }
    }
}
