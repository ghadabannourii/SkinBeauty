package tn.esprit.microservice.profilms.billing;

import java.math.BigDecimal;
import java.util.List;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class PlanDto {
    private String code;
    private String libelle;
    private BigDecimal montant;
    private String devise;
    private int dureeJours;
    private List<String> avantages;
    private boolean premium;
}
