import { describe, expect, it } from "vitest";

import { AdmissionRefusee, PlaceIndisponible } from "../domaine/blocage.js";
import {
  DelaiDePaiementDepasse,
  PaiementIndisponible,
  PaiementRefuse,
  PlacePerdueApresPaiement,
  ReservationIntrouvable,
} from "../domaine/reservation.js";
import { resultatBlocage, resultatPaiement } from "./metriques-reservation.js";

/** Les étiquettes des métriques métier : ce que le tableau de bord de la vente affiche. */
describe("résultats comptés par les métriques de la Réservation", () => {
  it("classe les blocages", () => {
    expect(resultatBlocage()).toBe("obtenu");
    expect(resultatBlocage(new PlaceIndisponible())).toBe("deja_prise");
    expect(resultatBlocage(new AdmissionRefusee("expiré"))).toBe("jeton_refuse");
    expect(resultatBlocage(new Error("base indisponible"))).toBe("erreur");
  });

  it("classe les paiements", () => {
    expect(resultatPaiement()).toBe("billet");
    expect(resultatPaiement(new PaiementRefuse("carte refusée"))).toBe("refuse");
    expect(resultatPaiement(new PaiementIndisponible())).toBe("indisponible");
    expect(resultatPaiement(new DelaiDePaiementDepasse())).toBe("delai_depasse");
    expect(resultatPaiement(new PlacePerdueApresPaiement())).toBe("place_perdue");
    expect(resultatPaiement(new ReservationIntrouvable())).toBe("introuvable");
    expect(resultatPaiement(new Error("inattendue"))).toBe("erreur");
  });
});
