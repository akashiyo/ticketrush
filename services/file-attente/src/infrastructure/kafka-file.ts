import { randomUUID } from "node:crypto";

import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { type FileMesuree, TOPIC_CATALOGUE, TOPIC_FILE, TOPIC_VENTES } from "@ticketrush/contrats";
import { type Consumer, Kafka, logLevel, type Producer } from "kafkajs";

import { FileAttente } from "../application/file-attente.js";
import { SuiviStock } from "../application/suivi-stock.js";
import { CONFIG, type Config } from "./config.js";

/**
 * Lien de la File avec Redpanda (ADR 006, 008) :
 * - **consommateur** (groupe `ticketrush-file-attente`) des événements du Cœur, pour suivre le
 *   stock restant et suspendre les admissions quand la vente est complète ;
 * - **producteur** des mesures `FileMesuree`, chaque seconde, pour l'Analytique (D-031).
 *
 * La file ne dépend pas de Redpanda : broker arrêté, elle continue d'admettre au débit réglé
 * (stock figé à sa dernière valeur), et les mesures sont simplement perdues (scénario D-2).
 */
@Injectable()
export class KafkaFile implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly journal = new Logger("KafkaFile");
  private readonly consommateur: Consumer | null = null;
  private readonly producteur: Producer | null = null;
  private producteurPret: Promise<void> | null = null;
  private minuteur: NodeJS.Timeout | undefined;
  private reessai: NodeJS.Timeout | undefined;
  private arret = false;
  private publicationEnCours = false;

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(FileAttente) private readonly file: FileAttente,
    @Inject(SuiviStock) private readonly suivi: SuiviStock,
  ) {
    if (config.kafkaBrokers.length === 0) return;
    const kafka = new Kafka({
      clientId: "ticketrush-file-attente",
      brokers: config.kafkaBrokers,
      logLevel: logLevel.WARN,
      retry: { retries: 2 },
    });
    this.consommateur = kafka.consumer({
      groupId: "ticketrush-file-attente",
      allowAutoTopicCreation: true,
    });
    this.producteur = kafka.producer({ allowAutoTopicCreation: true });
  }

  onApplicationBootstrap(): void {
    if (!this.consommateur) return;
    void this.consommer();
    if (this.config.mesuresIntervalleMs > 0) {
      this.minuteur = setInterval(() => void this.publier(), this.config.mesuresIntervalleMs);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    this.arret = true;
    clearInterval(this.minuteur);
    clearTimeout(this.reessai);
    await this.consommateur?.disconnect().catch(() => undefined);
    if (this.producteurPret) await this.producteur?.disconnect().catch(() => undefined);
  }

  private async consommer(): Promise<void> {
    const consommateur = this.consommateur!;
    try {
      await consommateur.connect();
      await consommateur.subscribe({
        topics: [TOPIC_VENTES, TOPIC_CATALOGUE],
        fromBeginning: true,
      });
      await consommateur.run({
        // La position n'est validée qu'après l'écriture dans Redis : un échec relit le message.
        eachMessage: async ({ topic, message }) => {
          await this.suivi.traiter(topic, message.value?.toString() ?? "");
        },
      });
      this.journal.log(`stock suivi sur ${TOPIC_VENTES} et ${TOPIC_CATALOGUE}`);
    } catch (erreur) {
      this.journal.warn(`broker injoignable, nouvel essai dans 5 s : ${(erreur as Error).message}`);
      await consommateur.disconnect().catch(() => undefined);
      if (!this.arret) this.reessai = setTimeout(() => void this.consommer(), 5_000);
    }
  }

  private async publier(): Promise<void> {
    if (this.publicationEnCours) return;
    this.publicationEnCours = true;
    try {
      const mesures = await this.file.mesurer();
      if (mesures.length === 0) return;
      this.producteurPret ??= this.producteur!.connect().catch((erreur: unknown) => {
        this.producteurPret = null; // nouvel essai au prochain tour
        throw erreur;
      });
      await this.producteurPret;
      const survenuLe = new Date().toISOString();
      await this.producteur!.send({
        topic: TOPIC_FILE,
        messages: mesures.map(({ evenementId, ...donnees }) => {
          const message: FileMesuree = {
            id: randomUUID(),
            type: "FileMesuree",
            versionSchema: 1,
            survenuLe,
            evenementId,
            donnees,
          };
          return { key: evenementId, value: JSON.stringify(message) };
        }),
      });
    } catch (erreur) {
      // Une mesure perdue n'a pas d'importance : la suivante la remplace.
      this.journal.debug(`mesures non publiées : ${(erreur as Error).message}`);
    } finally {
      this.publicationEnCours = false;
    }
  }
}
