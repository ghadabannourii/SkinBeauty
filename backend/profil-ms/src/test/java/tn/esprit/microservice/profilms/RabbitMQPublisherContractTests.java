package tn.esprit.microservice.profilms;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.amqp.rabbit.core.RabbitTemplate;

import tn.esprit.microservice.profilms.config.RabbitMQConfig;
import tn.esprit.microservice.profilms.entity.AnalyseCutanee;
import tn.esprit.microservice.profilms.entity.Utilisateur;
import tn.esprit.microservice.profilms.repository.AnalyseCutaneeRepository;
import tn.esprit.microservice.profilms.repository.UtilisateurRepository;
import tn.esprit.microservice.profilms.service.AnalyseService;
import tn.esprit.microservice.profilms.service.UtilisateurService;

/**
 * Verrouille le contrat de publication Java -> routine-ms.
 *
 * Les consommateurs NestJS sont liés à {@code skinbeauty.exchange} avec une
 * routing key égale au nom de la queue. Une publication à deux arguments
 * utilise l'exchange par défaut et n'atteint jamais ces consommateurs.
 */
class RabbitMQPublisherContractTests {

    private Utilisateur user(Long id, String typePeau) {
        Utilisateur u = new Utilisateur();
        u.setId(id);
        u.setNom("Dupont");
        u.setPrenom("Alice");
        u.setEmail("alice@skinbeauty.tn");
        u.setKeycloakSubject("alice-sub");
        u.setTypePeau(typePeau);
        return u;
    }

    @Test
    @DisplayName("Une analyse est publiée sur skinbeauty.exchange avec la routing key analyse_terminee_queue")
    void analysePublieeSurExchangeExplicite() {
        AnalyseCutaneeRepository analyses = mock(AnalyseCutaneeRepository.class);
        UtilisateurService users = mock(UtilisateurService.class);
        RabbitTemplate rabbit = mock(RabbitTemplate.class);
        AnalyseService service = new AnalyseService(analyses, users, rabbit);

        Utilisateur proprietaire = user(5L, "III");
        AnalyseCutanee analyse = new AnalyseCutanee();
        analyse.setId(12L);
        analyse.setUtilisateur(proprietaire);
        analyse.setScore(72);
        analyse.setAgeReel(31);
        analyse.setAgePeau(29);
        analyse.setDateAnalyse(LocalDate.of(2026, 11, 26));

        when(users.findById(5L)).thenReturn(proprietaire);
        when(analyses.save(any(AnalyseCutanee.class))).thenAnswer(inv -> inv.getArgument(0));
        service.save(analyse);

        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(rabbit).convertAndSend(
                org.mockito.ArgumentMatchers.eq(RabbitMQConfig.EXCHANGE_NAME),
                org.mockito.ArgumentMatchers.eq(RabbitMQConfig.ANALYSE_TERMINEE_QUEUE),
                payload.capture());

        @SuppressWarnings("unchecked")
        Map<String, Object> body = (Map<String, Object>) payload.getValue();
        assertEquals(5L, body.get("userId"));
        assertEquals(72, body.get("skinScore"));
        assertEquals("III", body.get("skinType"));
        assertEquals(31, body.get("realAge"));
        assertEquals(29, body.get("skinAge"));
    }

    @Test
    @DisplayName("Un changement de type de peau est publié sur skinbeauty.exchange avec la routing key profil_maj_queue")
    void profilPublieSurExchangeExplicite() {
        UtilisateurRepository users = mock(UtilisateurRepository.class);
        RabbitTemplate rabbit = mock(RabbitTemplate.class);
        UtilisateurService service = new UtilisateurService(users, rabbit);

        Utilisateur proprietaire = user(8L, "II");
        when(users.findById(8L)).thenReturn(java.util.Optional.of(proprietaire));
        when(users.save(any(Utilisateur.class))).thenAnswer(inv -> inv.getArgument(0));

        service.updateTypePeau(8L, "IV");

        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(rabbit).convertAndSend(
                org.mockito.ArgumentMatchers.eq(RabbitMQConfig.EXCHANGE_NAME),
                org.mockito.ArgumentMatchers.eq(RabbitMQConfig.PROFIL_MAJ_QUEUE),
                payload.capture());

        @SuppressWarnings("unchecked")
        Map<String, Object> body = (Map<String, Object>) payload.getValue();
        assertEquals(8L, body.get("userId"));
        assertEquals("IV", body.get("newSkinType"));
        assertEquals("IV", proprietaire.getTypePeau());
    }
}
