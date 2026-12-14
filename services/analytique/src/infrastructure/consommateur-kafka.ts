import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { TOPIC_CATALOGUE, TOPIC_FILE, TOPIC_VENTES } from "@ticketrush/contrats";
import { type Consumer, Kafka, logLevel } from "kafkajs";

import { Analytique } from "../application/analytique.js";
import { CONFIG, type Config } from "./config.js";
import { MetriquesAnalytique } from "./metriques.js";

/**
 * Consommateur KafkaJS de l'Analytique (ADR 019), dans le groupe `ticketrush-analytique`.
 *
 * - Lit `reservation.ventes` et `catalogue.evenements` depuis le début de leur rétention : au
 *   premier démarrage, ou après une panne, il rattrape tout ce qu'il n'a pas encore compté (D-2).
 * - La position de lecture n'est validée **qu'après** l'écriture dans Redis : un traitement en
 *   erreur lève une exception, KafkaJS relit le message, sans en sauter aucun.
 * - Broker injoignable : nouvel essai toutes les 5 s, sans empêcher le service de démarrer.
 *
 * Code proche du consommateur du Cœur, recopié et non partagé : deux services ne partagent que
 * les contrats (ADR 005, fonction de fitness « services-isoles »).
 */
@Injectable()
export class ConsommateurVentes implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly journal = new Logger("ConsommateurVentes");
  private readonly consommateur: Consumer;
  private arret = false;
  private reessai: NodeJS.Timeout | null = null;

  constructor(
    @Inject(CONFIG) config: Config,
    @Inject(Analytique) private readonly analytique: Analytique,
    @Inject(MetriquesAnalytique) private readonly metriques: MetriquesAnalytique,
  ) {
    this.consommateur = new Kafka({
      clientId: "ticketrush-analytique",
      brokers: config.kafkaBrokers,
      logLevel: logLevel.WARN,
    }).consumer({ groupId: config.kafkaGroupe, allowAutoTopicCreation: true });
  }

  onApplicationBootstrap(): void {
    void this.tenter();
  }

  async onApplicationShutdown(): Promise<void> {
    this.arret = true;
    if (this.reessai) clearTimeout(this.reessai);
    await this.consommateur.disconnect().catch(() => undefined);
  }

  private async tenter(): Promise<void> {
    try {
      await this.consommateur.connect();
      await this.consommateur.subscribe({
        topics: [TOPIC_VENTES, TOPIC_CATALOGUE, TOPIC_FILE],
        fromBeginning: true,
      });
      await this.consommateur.run({
        eachMessage: async ({ topic, message }) => {
          const traitement = await this.analytique.traiter(topic, message.value?.toString() ?? "");
          this.metriques.enregistrer(traitement);
          if (traitement.statut === "ignore") {
            this.journal.warn(`message ignoré sur ${topic} : ${traitement.raison}`);
          }
        },
      });
      this.journal.log(`abonné à ${TOPIC_VENTES}, ${TOPIC_CATALOGUE} et ${TOPIC_FILE}`);
    } catch (erreur) {
      this.journal.warn(`broker injoignable, nouvel essai dans 5 s : ${(erreur as Error).message}`);
      await this.consommateur.disconnect().catch(() => undefined);
      if (!this.arret) this.reessai = setTimeout(() => void this.tenter(), 5_000);
    }
  }
}
