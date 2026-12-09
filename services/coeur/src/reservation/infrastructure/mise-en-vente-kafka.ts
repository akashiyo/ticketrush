import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { type EvenementCatalogue, TOPIC_CATALOGUE } from "@ticketrush/contrats";

import { CONFIG, type Config } from "../../commun/config.js";
import { ConsommateurKafka } from "../../commun/evenements/consommateur-kafka.js";
import { type FaitMiseEnVente, MettreEnVente } from "../application/mettre-en-vente.js";

/** Groupe propre à la Réservation : il lit le topic indépendamment de la projection du Catalogue. */
export const GROUPE_MISE_EN_VENTE = "coeur-reservation-mise-en-vente";

/**
 * Traduit un message de `catalogue.evenements` (contrat AsyncAPI) en fait pour la Réservation.
 * Un type inconnu est ignoré : lecteur tolérant.
 */
export function traduireMessageCatalogue(valeur: string): FaitMiseEnVente | null {
  const message = JSON.parse(valeur) as EvenementCatalogue;
  switch (message.type) {
    case "EvenementPublie":
    case "EvenementModifie":
      return {
        type: "etat",
        evenement: {
          evenementId: message.evenementId,
          organisationId: message.organisationId,
          categories: message.donnees.categories.map((c) => ({
            categorieId: c.categorieId,
            libelle: c.libelle,
            placement: c.placement,
            capacite: c.capacite,
            prixCentimes: c.prixCentimes,
          })),
        },
      };
    case "TarifModifie":
      return {
        type: "prix",
        evenementId: message.evenementId,
        categorieId: message.donnees.categorieId,
        prixCentimes: message.donnees.prixCentimes,
      };
    default:
      return null;
  }
}

/**
 * Consomme les événements du catalogue pour créer les places des événements publiés et suivre
 * les prix (dette D-022). Hors du chemin de la vente : broker absent → la vente continue.
 */
@Injectable()
export class MiseEnVenteKafka implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly journal = new Logger("Reservation");
  private consommateur: ConsommateurKafka | null = null;

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly mettreEnVente: MettreEnVente,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.consommateursActifs) return;
    this.consommateur = new ConsommateurKafka(
      this.config.kafkaBrokers,
      GROUPE_MISE_EN_VENTE,
      [TOPIC_CATALOGUE],
      async ({ valeur }) => {
        const fait = traduireMessageCatalogue(valeur);
        if (!fait) return;
        const creees = await this.mettreEnVente.executer(fait);
        if (creees > 0 && fait.type === "etat") {
          this.journal.log(`${creees} places mises en vente : ${fait.evenement.evenementId}`);
        }
      },
    );
    this.consommateur.demarrer();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.consommateur?.arreter();
  }
}
