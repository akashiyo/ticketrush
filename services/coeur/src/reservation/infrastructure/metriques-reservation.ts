import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import type { BatchObservableCallback, Counter, ObservableGauge } from "@opentelemetry/api";
import { mesureur } from "@ticketrush/observabilite";

import { AdmissionRefusee, PlaceIndisponible } from "../domaine/blocage.js";
import {
  DelaiDePaiementDepasse,
  PaiementIndisponible,
  PaiementRefuse,
  PlacePerdueApresPaiement,
  ReservationIntrouvable,
} from "../domaine/reservation.js";
import { ControleStockPostgres } from "./controle-stock-postgres.js";

/**
 * Métriques métier de la Réservation (ADR 017), exportées en OpenTelemetry vers Prometheus :
 *
 * - `ticketrush_reservation_blocages_total{resultat}` : obtenu, deja_prise, jeton_refuse, erreur ;
 * - `ticketrush_reservation_paiements_total{resultat}` : billet, refuse, indisponible,
 *   delai_depasse, place_perdue, introuvable, erreur (D-1 : on voit le disjoncteur s'ouvrir) ;
 * - `ticketrush_reservation_places{evenement_id, statut}` : libre, bloque, vendu ;
 * - `ticketrush_reservation_violations_stock{regle}` : invariant zéro survente (C-1, ADR 018),
 *   toujours 0. Une valeur non nulle déclenche l'alerte critique.
 *
 * Sans SDK démarré (tests), les mesures sont ignorées.
 */
const mesure = mesureur("coeur");

const blocages: Counter = mesure.createCounter("ticketrush.reservation.blocages", {
  description: "Demandes de blocage d'une place, par résultat",
  unit: "{demande}",
});

const paiements: Counter = mesure.createCounter("ticketrush.reservation.paiements", {
  description: "Demandes de paiement d'une réservation, par résultat",
  unit: "{demande}",
});

export type ResultatBlocage = "obtenu" | "deja_prise" | "jeton_refuse" | "erreur";
export type ResultatPaiement =
  | "billet"
  | "refuse"
  | "indisponible"
  | "delai_depasse"
  | "place_perdue"
  | "introuvable"
  | "erreur";

export function resultatBlocage(erreur?: unknown): ResultatBlocage {
  if (erreur === undefined) return "obtenu";
  if (erreur instanceof PlaceIndisponible) return "deja_prise";
  if (erreur instanceof AdmissionRefusee) return "jeton_refuse";
  return "erreur";
}

export function resultatPaiement(erreur?: unknown): ResultatPaiement {
  if (erreur === undefined) return "billet";
  if (erreur instanceof PaiementRefuse) return "refuse";
  if (erreur instanceof PaiementIndisponible) return "indisponible";
  if (erreur instanceof DelaiDePaiementDepasse) return "delai_depasse";
  if (erreur instanceof PlacePerdueApresPaiement) return "place_perdue";
  if (erreur instanceof ReservationIntrouvable) return "introuvable";
  return "erreur";
}

export function compterBlocage(erreur?: unknown): void {
  blocages.add(1, { resultat: resultatBlocage(erreur) });
}

export function compterPaiement(erreur?: unknown): void {
  paiements.add(1, { resultat: resultatPaiement(erreur) });
}

/** Jauges lues dans PostgreSQL à chaque export (toutes les 10 s), hors du chemin de la vente. */
@Injectable()
export class JaugesStock implements OnModuleInit, OnModuleDestroy {
  private readonly journal = new Logger("JaugesStock");
  private readonly places: ObservableGauge = mesure.createObservableGauge(
    "ticketrush.reservation.places",
    { description: "Places de chaque vente, par statut", unit: "{place}" },
  );
  private readonly violations: ObservableGauge = mesure.createObservableGauge(
    "ticketrush.reservation.violations_stock",
    {
      description: "Violations de l'invariant zéro survente (doit rester à 0)",
      unit: "{violation}",
    },
  );

  private readonly lire: BatchObservableCallback = async (resultat) => {
    try {
      for (const v of await this.controle.placesParStatut()) {
        resultat.observe(this.places, v.libres, { evenement_id: v.evenementId, statut: "libre" });
        resultat.observe(this.places, v.bloquees, {
          evenement_id: v.evenementId,
          statut: "bloque",
        });
        resultat.observe(this.places, v.vendues, { evenement_id: v.evenementId, statut: "vendu" });
      }
      const violations = await this.controle.violations();
      resultat.observe(this.violations, violations.doublons, { regle: "doublons" });
      resultat.observe(this.violations, violations.billetsAuDelaDuStock, {
        regle: "billets_au_dela_du_stock",
      });
      resultat.observe(this.violations, violations.billetsSansPaiement, {
        regle: "billets_sans_paiement",
      });
      resultat.observe(this.violations, violations.venduesSansBillet, {
        regle: "vendues_sans_billet",
      });
    } catch (erreur) {
      // Base indisponible : pas de mesure ce tour-ci (trou dans le graphique), jamais un faux 0.
      this.journal.warn(`Contrôle du stock impossible : ${(erreur as Error).message}`);
    }
  };

  constructor(@Inject(ControleStockPostgres) private readonly controle: ControleStockPostgres) {}

  onModuleInit(): void {
    mesure.addBatchObservableCallback(this.lire, [this.places, this.violations]);
  }

  onModuleDestroy(): void {
    mesure.removeBatchObservableCallback(this.lire, [this.places, this.violations]);
  }
}
