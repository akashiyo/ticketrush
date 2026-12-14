import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";
import { type JWTPayload, jwtVerify, type JWTVerifyGetKey } from "jose";

import type { Config } from "../config.js";
import { creerClesResilientes } from "./cles-resilientes.js";

const journalCles = new Logger("ClesKeycloak");

/**
 * Authentification des organisateurs par leur jeton Keycloak (ADR 010), vérifié localement avec
 * les clés publiques mises en cache. Même principe que la File et le Cœur ; code recopié, non
 * partagé, pour ne pas coupler les services.
 */
export interface Organisateur {
  id: string;
  roles: string[];
  /** Attribut `organisation_id` du compte Keycloak (ADR 016). */
  organisationId: string | null;
}

/** Les trois rôles organisateurs peuvent lire le tableau de bord, y compris le lecteur. */
export const ROLES_ORGANISATEUR = [
  "organisateur-admin",
  "organisateur-gestionnaire",
  "organisateur-lecteur",
] as const;

export type VerificateurJeton = (jeton: string) => Promise<JWTPayload>;
export const VERIFICATEUR_JETON = Symbol("VerificateurJeton");

export function creerVerificateur(
  cles: JWTVerifyGetKey,
  attendu: { emetteur: string; audience: string },
): VerificateurJeton {
  return async (jeton) =>
    (await jwtVerify(jeton, cles, { issuer: attendu.emetteur, audience: attendu.audience }))
      .payload;
}

export function creerVerificateurKeycloak(config: Config): VerificateurJeton {
  return creerVerificateur(
    // Les dernières clés connues restent utilisables si Keycloak tombe (D-029, scénario D-4).
    creerClesResilientes(new URL(config.authJwksUrl), {
      surEchec: (erreur) =>
        journalCles.warn(`clés Keycloak non rechargées, anciennes gardées : ${erreur.message}`),
    }),
    {
      emetteur: config.authEmetteur,
      audience: config.authAudience,
    },
  );
}

export type RequeteOrganisateur = Request & { organisateur: Organisateur };

/** Exige un jeton Keycloak valide, avec un rôle organisateur et une organisation. */
@Injectable()
export class GardeOrganisateur implements CanActivate {
  constructor(@Inject(VERIFICATEUR_JETON) private readonly verifier: VerificateurJeton) {}

  async canActivate(contexte: ExecutionContext): Promise<boolean> {
    const requete = contexte.switchToHttp().getRequest<RequeteOrganisateur>();
    const [schema, jeton] = (requete.headers.authorization ?? "").split(" ");
    if (schema !== "Bearer" || !jeton) throw new UnauthorizedException("Connexion requise");
    let contenu: JWTPayload;
    try {
      contenu = await this.verifier(jeton);
    } catch {
      throw new UnauthorizedException("Jeton invalide ou expiré");
    }
    const roles = (contenu.realm_access as { roles?: string[] } | undefined)?.roles ?? [];
    if (!contenu.sub || !ROLES_ORGANISATEUR.some((r) => roles.includes(r))) {
      throw new ForbiddenException("Rôle organisateur requis");
    }
    const organisationId =
      typeof contenu.organisation_id === "string" ? contenu.organisation_id : null;
    if (!organisationId) throw new ForbiddenException("Compte rattaché à aucune organisation");
    requete.organisateur = { id: contenu.sub, roles, organisationId };
    return true;
  }
}
