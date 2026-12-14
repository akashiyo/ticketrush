import { createHash, randomUUID } from "node:crypto";

import {
  choisirComportement,
  deciderPaiement,
  type DemandePaiement,
  type Instabilite,
  type Paiement,
  STABLE,
} from "../domaine/paiement.js";
import type { DepotPaiements } from "../domaine/ports.js";

export type ResultatCreation =
  | { type: "cree"; paiement: Paiement }
  | { type: "rejoue"; paiement: Paiement }
  | { type: "conflit" }
  | { type: "indisponible" };

/** Comment le prestataire simulé se dérègle (dette D-027). Par défaut : stable. */
export interface Simulation {
  instabilite: Instabilite;
  /** Nombre dans [0, 1[ : Math.random en production, fixe dans les tests. */
  tirage: () => number;
  attendre: (ms: number) => Promise<void>;
}

const SIMULATION_STABLE: Simulation = {
  instabilite: STABLE,
  tirage: Math.random,
  attendre: (ms) => new Promise((resoudre) => setTimeout(resoudre, ms)),
};

/**
 * Cas d'usage : créer un paiement, de façon idempotente (ADR 005).
 *
 * Le Cœur peut renvoyer la même demande après un délai dépassé : avec la même clé
 * d'idempotence, le paiement n'est jamais créé deux fois, et la réponse d'origine
 * est renvoyée. Réutiliser une clé pour une demande différente est un conflit.
 *
 * Instabilité simulée (D-027) :
 * - **indisponible** : 503, rien n'est enregistré ; une nouvelle tentative pourra réussir ;
 * - **lent** : le paiement est enregistré, puis la réponse tarde au-delà du délai du Cœur.
 *   C'est le cas qui exige l'idempotence : la nouvelle tentative du Cœur, avec la même clé,
 *   reçoit le paiement déjà créé au lieu d'en créer un second.
 */
export class CreerPaiement {
  constructor(
    private readonly depot: DepotPaiements,
    private readonly maintenant: () => Date = () => new Date(),
    private readonly simulation: Simulation = SIMULATION_STABLE,
  ) {}

  async executer(cleIdempotence: string, demande: DemandePaiement): Promise<ResultatCreation> {
    const comportement = choisirComportement(
      demande,
      this.simulation.instabilite,
      this.simulation.tirage,
    );
    if (comportement.type === "indisponible") return { type: "indisponible" };

    const resultat = await this.enregistrer(cleIdempotence, demande);
    // Un rejeu répond vite : le prestataire a déjà traité la demande.
    const delai =
      resultat.type === "cree" ? comportement.delaiMs : this.simulation.instabilite.latenceMs;
    if (delai > 0) await this.simulation.attendre(delai);
    return resultat;
  }

  private async enregistrer(
    cleIdempotence: string,
    demande: DemandePaiement,
  ): Promise<Exclude<ResultatCreation, { type: "indisponible" }>> {
    const empreinte = empreinteDe(demande);
    const existant = await this.depot.trouverParCle(cleIdempotence);
    if (existant) {
      return existant.empreinteRequete === empreinte
        ? { type: "rejoue", paiement: existant.paiement }
        : { type: "conflit" };
    }

    const decision = deciderPaiement(demande);
    const paiement: Paiement = {
      id: randomUUID(),
      reference: demande.reference,
      montantCentimes: demande.montantCentimes,
      devise: demande.devise,
      statut: decision.statut,
      motifRefus: decision.motifRefus,
      creeLe: this.maintenant().toISOString(),
    };
    await this.depot.enregistrer({ cleIdempotence, empreinteRequete: empreinte, paiement });
    return { type: "cree", paiement };
  }
}

/** Empreinte stable de la demande, indépendante de l'ordre des champs. */
function empreinteDe(demande: DemandePaiement): string {
  const canonique = JSON.stringify([
    demande.reference,
    demande.montantCentimes,
    demande.devise,
    demande.moyenDePaiement.jeton,
  ]);
  return createHash("sha256").update(canonique).digest("hex");
}
