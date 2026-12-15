import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  mixin,
  type Type,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";
import { type JWTPayload, jwtVerify, type JWTVerifyGetKey } from "jose";

import type { Config } from "../config.js";
import { creerClesResilientes } from "./cles-resilientes.js";

const journalCles = new Logger("ClesKeycloak");

/** Contenu utile d'un jeton Keycloak vérifié (ADR 010). */
export interface Utilisateur {
  id: string;
  roles: string[];
  /** Organisation d'un organisateur (claim `organisation_id`, ADR 016) ; null sinon. */
  organisationId: string | null;
}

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

/** Vérification locale avec les clés publiques de Keycloak, mises en cache (ADR 010). */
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

export type RequeteAuthentifiee = Request & { utilisateur: Utilisateur };

/** Garde qui exige un jeton Keycloak valide portant le rôle demandé. */
export function ExigerRole(role: string): Type<CanActivate> {
  @Injectable()
  class GardeRole implements CanActivate {
    constructor(@Inject(VERIFICATEUR_JETON) private readonly verifier: VerificateurJeton) {}

    async canActivate(contexte: ExecutionContext): Promise<boolean> {
      const requete = contexte.switchToHttp().getRequest<RequeteAuthentifiee>();
      const [schema, jeton] = (requete.headers.authorization ?? "").split(" ");
      if (schema !== "Bearer" || !jeton) {
        throw new UnauthorizedException("Connexion requise");
      }
      let contenu: JWTPayload;
      try {
        contenu = await this.verifier(jeton);
      } catch {
        throw new UnauthorizedException("Jeton invalide ou expiré");
      }
      const roles = (contenu.realm_access as { roles?: string[] } | undefined)?.roles ?? [];
      if (!contenu.sub || !roles.includes(role)) {
        throw new ForbiddenException(`Rôle « ${role} » requis`);
      }
      const organisationId =
        typeof contenu.organisation_id === "string" ? contenu.organisation_id : null;
      requete.utilisateur = { id: contenu.sub, roles, organisationId };
      return true;
    }
  }
  return mixin(GardeRole);
}
