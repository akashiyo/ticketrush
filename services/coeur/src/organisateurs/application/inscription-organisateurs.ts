import {
  type CompteInscrit,
  DejaOrganisateur,
  type Organisation,
  verifierNomOrganisation,
} from "../domaine/organisation.js";
import type { AnnuaireComptes, DepotEvenements } from "../domaine/ports.js";

/**
 * Inscription d'un organisateur en libre-service (ADR 024, scénario S-7) : le compte connecté crée
 * SON organisation et en devient administrateur.
 *
 * L'identifiant de l'organisation est dérivé du compte (`identifiantPour`), jamais lu dans la
 * demande : on ne peut pas rejoindre une organisation existante, et une demande rejouée après une
 * panne retrouve la même organisation (base puis annuaire, deux écritures idempotentes).
 */
export class InscriptionOrganisateurs {
  constructor(
    private readonly depot: DepotEvenements,
    private readonly annuaire: AnnuaireComptes,
    private readonly identifiantPour: (utilisateurId: string) => string,
  ) {}

  async inscrire(compte: CompteInscrit, nomOrganisation: string): Promise<Organisation> {
    if (compte.organisationId) throw new DejaOrganisateur();
    const nom = verifierNomOrganisation(nomOrganisation);
    const id = this.identifiantPour(compte.utilisateurId);

    // Le jeton peut être en retard sur l'annuaire : on relit l'annuaire. Une organisation déjà
    // fixée n'est acceptée que si c'est la sienne (reprise d'une inscription interrompue).
    const dejaFixee = await this.annuaire.organisationDe(compte.utilisateurId);
    if (dejaFixee !== null && dejaFixee !== id) throw new DejaOrganisateur();

    await this.depot.creerOrganisation(compte.utilisateurId, { id, nom });
    await this.annuaire.rattacherCommeAdministrateur(compte.utilisateurId, id);
    return { id, nom };
  }
}
