import {
  Body,
  ConflictException,
  Controller,
  HttpCode,
  Post,
  Req,
  ServiceUnavailableException,
  UnprocessableEntityException,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";

import { ExigerUnDesRoles, type RequeteAuthentifiee } from "../../../commun/authentification.js";
import { InscriptionOrganisateurs } from "../../application/inscription-organisateurs.js";
import { RegleNonRespectee } from "../../domaine/evenement.js";
import { DejaOrganisateur } from "../../domaine/organisation.js";
import { AnnuaireIndisponible } from "../../domaine/ports.js";

const corpsInscription = z.object({ nomOrganisation: z.string().max(200) }).strict();

/**
 * Inscription d'un organisateur en libre-service (ADR 024), routée par Traefik sous
 * /api/organisateur/inscription. Ouverte à tout compte connecté (rôle acheteur, donné à chaque
 * nouveau compte) : c'est elle qui donne le rôle organisateur-admin. Aucun identifiant
 * d'organisation n'est accepté dans la demande (S-7).
 */
@Controller("organisateur/inscription")
@UseGuards(ExigerUnDesRoles(["acheteur"]))
export class InscriptionController {
  constructor(private readonly inscription: InscriptionOrganisateurs) {}

  /** 201 organisation créée · 409 déjà organisateur · 422 nom invalide · 503 Keycloak indisponible. */
  @Post()
  @HttpCode(201)
  async inscrire(@Body() corps: unknown, @Req() requete: RequeteAuthentifiee) {
    const demande = corpsInscription.safeParse(corps);
    if (!demande.success) throw new UnprocessableEntityException("Demande invalide");
    const { id, organisationId } = requete.utilisateur;
    try {
      const organisation = await this.inscription.inscrire(
        { utilisateurId: id, organisationId },
        demande.data.nomOrganisation,
      );
      return { organisationId: organisation.id, nom: organisation.nom };
    } catch (erreur) {
      if (erreur instanceof DejaOrganisateur) throw new ConflictException(erreur.message);
      if (erreur instanceof RegleNonRespectee) {
        throw new UnprocessableEntityException(erreur.message);
      }
      if (erreur instanceof AnnuaireIndisponible) {
        throw new ServiceUnavailableException(
          "Inscription momentanément impossible. Réessayez dans un instant.",
        );
      }
      throw erreur;
    }
  }
}
