package tn.esprit.microservice.profilms.billing;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class WebhookResponse {
    private String eventId;
    private boolean applied;
    private String status;
    private String message;
}
