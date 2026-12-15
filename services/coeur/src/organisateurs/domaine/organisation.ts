/**
 * Une organisation : le locataire du module Organisateurs (ADR 016). Elle naît de l'inscription
 * d'un organisateur en libre-service (ADR 024) : le compte qui la crée en devient administrateur.
 */
import { RegleNonRespectee } from "./evenement.js";

export interface Organisation {
  id: string;
  nom: string;
}

/** Le compte connecté qui demande l'inscription, tel que lu dans son jeton. */
export interface CompteInscrit {
  utilisateurId: string;
  /** Organisation déjà portée par le jeton ; null pour un compte qui n'en a pas. */
  organisationId: string | null;
}

/** Le compte est déjà membre d'une organisation : il ne peut pas en créer une autre (S-7). */
export class DejaOrganisateur extends Error {
  constructor() {
    super("Ce compte est déjà rattaché à une organisation");
    this.name = "DejaOrganisateur";
  }
}

/** Nom affiché de l'organisation : 2 à 100 caractères, espaces superflus retirés. */
export function verifierNomOrganisation(nom: string): string {
  const propre = nom.trim().replace(/\s+/g, " ");
  if (propre.length < 2 || propre.length > 100) {
    throw new RegleNonRespectee("Le nom de l'organisation doit faire entre 2 et 100 caractères");
  }
  return propre;
}
