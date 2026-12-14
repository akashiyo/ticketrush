/**
 * Domaine du faux prestataire de paiement.
 *
 * Il simule un prestataire externe (sous-domaine générique, ADR 002) : il décide
 * seulement d'accepter ou de refuser un paiement. Aucune donnée bancaire n'est
 * manipulée : le moyen de paiement est un simple jeton de test.
 */

/** Jeton de test qui provoque un refus. Tout autre jeton est accepté. */
export const JETON_CARTE_REFUSEE = "carte-refusee";

export type StatutPaiement = "accepte" | "refuse";

export interface DemandePaiement {
  /** Référence fournie par l'appelant, par exemple l'identifiant de la réservation. */
  reference: string;
  montantCentimes: number;
  devise: "EUR";
  moyenDePaiement: { jeton: string };
}

export interface Paiement {
  id: string;
  reference: string;
  montantCentimes: number;
  devise: "EUR";
  statut: StatutPaiement;
  motifRefus: string | null;
  creeLe: string;
}

/** Règle de décision du faux prestataire : refus si le jeton de test le demande. */
export function deciderPaiement(demande: DemandePaiement): {
  statut: StatutPaiement;
  motifRefus: string | null;
} {
  if (demande.moyenDePaiement.jeton === JETON_CARTE_REFUSEE) {
    return { statut: "refuse", motifRefus: "Carte refusée par la banque (simulation)" };
  }
  return { statut: "accepte", motifRefus: null };
}

/**
 * Instabilité simulée du prestataire (dette D-027, scénario D-1) : un vrai prestataire est
 * parfois lent ou indisponible. Le Cœur doit le supporter : délai de 2 s, nouvelles tentatives
 * avec la même clé d'idempotence, disjoncteur (ADR 005).
 */

/** Jeton de test : le prestataire répond, mais après le délai du Cœur (délai dépassé). */
export const JETON_PRESTATAIRE_LENT = "carte-lente";
/** Jeton de test : le prestataire répond 503, sans rien enregistrer. */
export const JETON_PRESTATAIRE_INDISPONIBLE = "carte-indisponible";

export interface Instabilite {
  /** Part des demandes (0 à 1) qui reçoivent un 503. */
  tauxIndisponibilite: number;
  /** Part des demandes (0 à 1) servies avec `lenteurMs` de retard. */
  tauxLenteur: number;
  /** Retard ajouté à toute réponse, en millisecondes. */
  latenceMs: number;
  /** Retard d'une réponse lente : au-delà du délai du Cœur (2 s). */
  lenteurMs: number;
}

/** Prestataire stable : aucun délai, aucune erreur. */
export const STABLE: Instabilite = {
  tauxIndisponibilite: 0,
  tauxLenteur: 0,
  latenceMs: 0,
  lenteurMs: 5_000,
};

export type Comportement =
  { type: "repondre"; delaiMs: number; lent: boolean } | { type: "indisponible" };

/**
 * Décide comment le prestataire se comporte pour une demande. Les jetons de test rendent le
 * comportement reproductible (tests, démo) ; les taux le rendent aléatoire (test de charge).
 * `tirage` renvoie un nombre dans [0, 1[.
 */
export function choisirComportement(
  demande: DemandePaiement,
  instabilite: Instabilite,
  tirage: () => number,
): Comportement {
  const jeton = demande.moyenDePaiement.jeton;
  if (jeton === JETON_PRESTATAIRE_INDISPONIBLE || tirage() < instabilite.tauxIndisponibilite) {
    return { type: "indisponible" };
  }
  const lent = jeton === JETON_PRESTATAIRE_LENT || tirage() < instabilite.tauxLenteur;
  return {
    type: "repondre",
    delaiMs: instabilite.latenceMs + (lent ? instabilite.lenteurMs : 0),
    lent,
  };
}
