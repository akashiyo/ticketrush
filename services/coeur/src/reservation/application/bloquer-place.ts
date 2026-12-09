import {
  AdmissionRefusee,
  type Blocage,
  type DemandeBlocage,
  DUREE_BLOCAGE_SEC,
  PlaceIndisponible,
  VerificationIndisponible,
} from "../domaine/blocage.js";
import type {
  DepotSieges,
  GenerateurId,
  RegistreJetonsConsommes,
  VerificateurAdmission,
} from "../domaine/ports.js";

export interface CommandeBloquerPlace {
  /** L'acheteur connecté, lu dans son jeton Keycloak vérifié (ADR 010). */
  acheteurId: string;
  /** Le jeton d'accès remis par la File d'attente à l'admission (ADR 011). */
  jetonAcces: string;
  demande: DemandeBlocage;
}

/**
 * Cas d'usage : un acheteur admis bloque une place (scénarios C-1, P-2, S-2).
 *
 * 1. Le jeton d'accès est vérifié localement, sans appel réseau.
 * 2. Il doit appartenir à cet acheteur et à cette vente.
 * 3. Il est consommé (un seul appel Redis) : un jeton déjà utilisé est un rejeu, refusé.
 * 4. La place est bloquée par un seul ordre SQL atomique ; si elle est prise, refus immédiat et
 *    le jeton est rendu : il n'est vraiment consommé que par un blocage réussi (ADR 011).
 */
export class BloquerPlace {
  constructor(
    private readonly verificateur: VerificateurAdmission,
    private readonly registre: RegistreJetonsConsommes,
    private readonly depot: DepotSieges,
    private readonly nouvelId: GenerateurId,
  ) {}

  async executer(commande: CommandeBloquerPlace): Promise<Blocage> {
    const admission = await this.verificateur.verifier(commande.jetonAcces);
    if (admission.acheteurId !== commande.acheteurId) {
      throw new AdmissionRefusee("jeton émis pour un autre acheteur");
    }
    if (admission.evenementId !== commande.demande.evenementId) {
      throw new AdmissionRefusee("jeton émis pour une autre vente");
    }

    let consomme: boolean;
    try {
      consomme = await this.registre.consommer(admission.jti, admission.expireLe);
    } catch (erreur) {
      throw new VerificationIndisponible(erreur);
    }
    if (!consomme) throw new AdmissionRefusee("jeton d'accès déjà utilisé");

    let blocage: Blocage | null;
    try {
      blocage = await this.depot.bloquer(
        commande.demande,
        { reservationId: this.nouvelId(), acheteurId: commande.acheteurId },
        DUREE_BLOCAGE_SEC,
      );
    } catch (erreur) {
      await this.rendreSansEchec(admission.jti);
      throw erreur;
    }
    if (!blocage) {
      await this.rendreSansEchec(admission.jti);
      throw new PlaceIndisponible();
    }
    return blocage;
  }

  /** Un jeton qu'on n'arrive pas à rendre reste consommé : l'acheteur repasse par la file. */
  private async rendreSansEchec(jti: string): Promise<void> {
    try {
      await this.registre.rendre(jti);
    } catch {
      // Redis indisponible : refus plus strict que nécessaire, jamais un rejeu accepté.
    }
  }
}
