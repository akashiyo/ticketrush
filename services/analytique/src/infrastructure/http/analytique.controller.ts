import {
  Controller,
  Get,
  Inject,
  Logger,
  type MessageEvent,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Req,
  Sse,
  UseGuards,
} from "@nestjs/common";
import { catchError, concatMap, EMPTY, from, map, type Observable, timer } from "rxjs";

import { Analytique, type ResumeEvenement } from "../../application/analytique.js";
import type { TableauDeBord } from "../../domaine/tableau-de-bord.js";
import { CONFIG, type Config } from "../config.js";
import { GardeOrganisateur, type RequeteOrganisateur } from "./authentification.js";

/**
 * API du tableau de bord en direct des organisateurs (ADR 019). Chaque organisateur ne voit que
 * les événements de son organisation, lue dans son jeton (S-3) : un événement d'une autre
 * organisation répond 404, comme un événement inconnu.
 */
@Controller()
@UseGuards(GardeOrganisateur)
export class AnalytiqueController {
  private readonly journal = new Logger("Flux");

  constructor(
    @Inject(Analytique) private readonly analytique: Analytique,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** Événements de l'organisation dont l'Analytique a reçu des faits. */
  @Get("evenements")
  evenements(@Req() requete: RequeteOrganisateur): Promise<ResumeEvenement[]> {
    return this.analytique.evenements(requete.organisateur.organisationId ?? "");
  }

  /** Instantané du tableau de bord d'un événement. */
  @Get("evenements/:evenementId")
  async tableau(
    @Param("evenementId", ParseUUIDPipe) evenementId: string,
    @Req() requete: RequeteOrganisateur,
  ): Promise<TableauDeBord> {
    const resultat = await this.analytique.tableau(
      evenementId,
      requete.organisateur.organisationId,
    );
    if (resultat.acces !== "autorise") throw new NotFoundException("Événement introuvable");
    return resultat.tableau;
  }

  /**
   * Flux en direct (Server-Sent Events) : un instantané par seconde (ADR 019). L'accès est
   * contrôlé **avant** l'ouverture du flux. Une lecture Redis en échec saute une mise à jour sans
   * fermer le flux ; le navigateur se reconnecte seul si la connexion tombe.
   */
  @Sse("evenements/:evenementId/flux")
  async flux(
    @Param("evenementId", ParseUUIDPipe) evenementId: string,
    @Req() requete: RequeteOrganisateur,
  ): Promise<Observable<MessageEvent>> {
    const organisationId = requete.organisateur.organisationId;
    if ((await this.analytique.controler(evenementId, organisationId)) !== "autorise") {
      throw new NotFoundException("Événement introuvable");
    }
    return timer(0, this.config.fluxIntervalleMs).pipe(
      concatMap(() =>
        from(this.analytique.tableau(evenementId, organisationId)).pipe(
          catchError((erreur: unknown) => {
            this.journal.warn(`mise à jour sautée : ${(erreur as Error).message}`);
            return EMPTY;
          }),
        ),
      ),
      concatMap((resultat) => (resultat.acces === "autorise" ? [resultat.tableau] : [])),
      map((tableau): MessageEvent => ({ type: "tableau", data: tableau })),
    );
  }
}
