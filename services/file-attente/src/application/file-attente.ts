import {
  type EtatAcheteur,
  estimerAttenteSec,
  prochainAppelDansSec,
  scoreEntree,
  type Vente,
} from "../domaine/file.js";
import type { DepotFile, Horloge, SignataireJeton } from "../domaine/ports.js";
import { admissionsPermises } from "../domaine/stock.js";

/** État d'une vente dans la File, à un instant. */
export interface MesureFile {
  evenementId: string;
  enAttente: number;
  debitParSeconde: number;
  /** Null tant que la capacité de la vente est inconnue. */
  placesRestantes: number | null;
}

export class VenteInconnueErreur extends Error {
  constructor(evenementId: string) {
    super(`Aucune vente configurée pour l'événement ${evenementId}`);
  }
}

/**
 * Cas d'usage de la file d'attente virtuelle (ADR 008, 009 et 011) :
 * entrer, consulter sa position, et admettre les premiers au débit réglé.
 */
export class FileAttente {
  constructor(
    private readonly depot: DepotFile,
    private readonly signataire: SignataireJeton,
    private readonly horloge: Horloge,
    private readonly aleatoire: () => number = Math.random,
    private readonly dureeJetonSec = 600,
  ) {}

  configurerVente(vente: Vente): Promise<void> {
    return this.depot.configurerVente(vente);
  }

  /**
   * Réglage manuel d'une vente par un organisateur (débit pendant la vente, ADR 008) : seulement
   * pour une vente annoncée par le Cœur et appartenant à son organisation. Sinon, même réponse
   * qu'une vente inconnue, pour ne rien révéler des ventes des autres (scénario S-3, fin de D-014).
   */
  async configurerVentePour(organisationId: string, vente: Vente): Promise<void> {
    const proprietaire = await this.depot.proprietaire(vente.evenementId);
    if (proprietaire === null || proprietaire !== organisationId) {
      throw new VenteInconnueErreur(vente.evenementId);
    }
    await this.depot.configurerVente(vente);
  }

  /**
   * Entrée dans la file. Idempotente : un acheteur déjà présent ou déjà admis garde
   * sa place, quel que soit le nombre d'onglets ou d'appareils (accès en double).
   */
  async entrer(evenementId: string, acheteurId: string): Promise<EtatAcheteur> {
    const vente = await this.venteOuErreur(evenementId);
    const admission = await this.depot.lireAdmission(evenementId, acheteurId);
    if (!admission) {
      const score = scoreEntree(this.horloge(), vente, this.aleatoire);
      await this.depot.entrer(evenementId, acheteurId, score);
    }
    return this.etat(vente, acheteurId);
  }

  async consulter(evenementId: string, acheteurId: string): Promise<EtatAcheteur> {
    const vente = await this.venteOuErreur(evenementId);
    return this.etat(vente, acheteurId);
  }

  /**
   * Un tour d'admission, lancé chaque seconde par le worker : pour chaque vente
   * ouverte, admet les N premiers (N = débit par seconde) et leur signe un jeton.
   * Le verrou garantit qu'une seule instance admet à chaque tour.
   */
  async admettreUnTour(): Promise<number> {
    const maintenant = this.horloge();
    let admis = 0;
    for (const evenementId of await this.depot.ventesConfigurees()) {
      const vente = await this.depot.lireVente(evenementId);
      if (!vente || maintenant < vente.ouvertureLe) continue;
      // Vente complète : plus d'admission tant qu'aucune place ne se libère (ADR 008).
      const nombre = admissionsPermises(
        vente.debitParSeconde,
        await this.depot.stockRestant(evenementId),
      );
      if (nombre === 0) continue;
      if (!(await this.depot.prendreVerrou(`admission:${evenementId}`, 900))) continue;

      const premiers = await this.depot.premiers(evenementId, nombre);
      if (premiers.length === 0) continue;
      const admissions = await Promise.all(
        premiers.map(async (acheteurId) => ({
          acheteurId,
          admission: await this.signataire.signer(acheteurId, evenementId),
          dureeSec: this.dureeJetonSec,
        })),
      );
      await this.depot.admettre(evenementId, admissions);
      admis += admissions.length;
    }
    return admis;
  }

  private async etat(vente: Vente, acheteurId: string): Promise<EtatAcheteur> {
    const admission = await this.depot.lireAdmission(vente.evenementId, acheteurId);
    if (admission) {
      return { statut: "admis", ...admission };
    }
    const position = await this.depot.position(vente.evenementId, acheteurId);
    if (position === null) {
      return { statut: "absent" };
    }
    return {
      statut: "en_attente",
      position,
      attenteEstimeeSec: estimerAttenteSec(position, vente.debitParSeconde),
      prochainAppelDansSec: prochainAppelDansSec(position, vente.debitParSeconde),
      ouvertureLe: vente.ouvertureLe.toISOString(),
      venteComplete: await this.venteComplete(vente.evenementId),
    };
  }

  /** Plus aucune place libre pour l'instant (des blocages peuvent encore expirer). */
  private async venteComplete(evenementId: string): Promise<boolean> {
    const restant = await this.depot.stockRestant(evenementId);
    return restant !== null && restant <= 0;
  }

  /** Mesures de chaque vente, publiées chaque seconde pour l'Analytique (D-033). */
  async mesurer(): Promise<MesureFile[]> {
    const mesures: MesureFile[] = [];
    for (const evenementId of await this.depot.ventesConfigurees()) {
      const vente = await this.depot.lireVente(evenementId);
      if (!vente) continue;
      mesures.push({
        evenementId,
        enAttente: await this.depot.longueur(evenementId),
        debitParSeconde: vente.debitParSeconde,
        placesRestantes: await this.depot.stockRestant(evenementId),
      });
    }
    return mesures;
  }

  private async venteOuErreur(evenementId: string): Promise<Vente> {
    const vente = await this.depot.lireVente(evenementId);
    if (!vente) throw new VenteInconnueErreur(evenementId);
    return vente;
  }
}
