import type { EvenementVente } from "@ticketrush/contrats";

/**
 * Agrégats de vente calculés au fil de l'eau (ADR 019). Code pur : aucune dépendance technique,
 * le stockage atomique et idempotent est fait par l'adaptateur Redis.
 *
 * Deux sortes d'agrégats, par événement (spectacle) :
 * - des **fenêtres fixes** d'une seconde et d'une minute, horodatées par l'instant du fait
 *   (`survenuLe`), pour les courbes « ventes par seconde / par minute » ;
 * - des **cumuls** depuis le début de la vente : ventes (au total et par catégorie), blocages en
 *   cours, expirations, chiffre d'affaires.
 */

/** Taille des fenêtres, en millisecondes. */
export const SECONDE_MS = 1_000;
export const MINUTE_MS = 60_000;

/** Un fait arrivé jusqu'à 10 s après la fin de sa fenêtre y est encore compté (ADR 019). */
export const GRACE_MS = 10_000;

/** Nombre de fenêtres renvoyées au tableau de bord : la dernière minute, la dernière demi-heure. */
export const NOMBRE_SECONDES = 60;
export const NOMBRE_MINUTES = 30;

/** Noms des compteurs, dans les fenêtres comme dans les cumuls. */
export const COMPTEUR = {
  ventes: "ventes",
  blocages: "blocages",
  expirations: "expirations",
  chiffreAffaires: "chiffreAffairesCentimes",
  /** Cumul seulement : places bloquées, ni payées ni expirées. */
  blocagesEnCours: "blocagesEnCours",
  /** Cumul seulement : faits arrivés après la fin de leur fenêtre et de la grâce. */
  retardataires: "retardataires",
} as const;

/** Compteur cumulé des ventes d'une catégorie. */
export const ventesCategorie = (categorieId: string): string => `ventes:${categorieId}`;

export type Compteurs = Record<string, number>;

export interface Fenetre {
  /** Début de la fenêtre, en millisecondes depuis l'époque Unix. */
  debut: number;
  compteurs: Compteurs;
}

/** Ce qu'un fait de vente change dans les agrégats de son événement. */
export interface MiseAJourVente {
  /** Identifiant du message : clé d'idempotence (ADR 007). */
  messageId: string;
  evenementId: string;
  organisationId: string;
  cumul: Compteurs;
  /** Fenêtre d'une seconde à incrémenter, ou null si elle est close (fait retardataire). */
  seconde: Fenetre | null;
  minute: Fenetre | null;
}

/** La fenêtre accepte encore un fait si elle n'est pas close depuis plus que la grâce. */
function fenetreOuverte(debut: number, taille: number, maintenant: number): boolean {
  return maintenant <= debut + taille + GRACE_MS;
}

/** Début de la fenêtre de `taille` ms qui contient l'instant `t`. */
export function debutFenetre(t: number, taille: number): number {
  return Math.floor(t / taille) * taille;
}

/**
 * Calcule la mise à jour des agrégats pour un fait de vente.
 *
 * L'ordre des faits d'une vente est garanti par Redpanda (clé de partition = l'événement) :
 * un `BilletEmis` ou un `BlocageExpire` suit toujours le `PlaceBloquee` de la même place, et le
 * compteur des blocages en cours reste juste.
 */
export function miseAJourVente(fait: EvenementVente, maintenant: number): MiseAJourVente {
  const fenetre: Compteurs = {};
  const cumul: Compteurs = {};
  switch (fait.type) {
    case "PlaceBloquee":
      fenetre[COMPTEUR.blocages] = 1;
      cumul[COMPTEUR.blocages] = 1;
      cumul[COMPTEUR.blocagesEnCours] = 1;
      break;
    case "BlocageExpire":
      fenetre[COMPTEUR.expirations] = 1;
      cumul[COMPTEUR.expirations] = 1;
      cumul[COMPTEUR.blocagesEnCours] = -1;
      break;
    case "BilletEmis":
      fenetre[COMPTEUR.ventes] = 1;
      fenetre[COMPTEUR.chiffreAffaires] = fait.donnees.prixCentimes;
      cumul[COMPTEUR.ventes] = 1;
      cumul[COMPTEUR.chiffreAffaires] = fait.donnees.prixCentimes;
      cumul[COMPTEUR.blocagesEnCours] = -1;
      cumul[ventesCategorie(fait.donnees.categorieId)] = 1;
      break;
  }

  const instant = Date.parse(fait.survenuLe);
  const debutSeconde = debutFenetre(instant, SECONDE_MS);
  const debutMinute = debutFenetre(instant, MINUTE_MS);
  const seconde = fenetreOuverte(debutSeconde, SECONDE_MS, maintenant)
    ? { debut: debutSeconde, compteurs: { ...fenetre } }
    : null;
  const minute = fenetreOuverte(debutMinute, MINUTE_MS, maintenant)
    ? { debut: debutMinute, compteurs: { ...fenetre } }
    : null;
  // Trop tard pour sa fenêtre d'une seconde : compté dans le cumul seulement (ADR 019).
  if (!seconde) cumul[COMPTEUR.retardataires] = 1;

  return {
    messageId: fait.id,
    evenementId: fait.evenementId,
    organisationId: fait.organisationId,
    cumul,
    seconde,
    minute,
  };
}

/** Débuts des fenêtres à relire pour le tableau de bord, de la plus ancienne à la plus récente. */
export function fenetresAffichees(maintenant: number): { secondes: number[]; minutes: number[] } {
  const derniere = (taille: number, nombre: number) => {
    const fin = debutFenetre(maintenant, taille);
    return Array.from({ length: nombre }, (_, i) => fin - (nombre - 1 - i) * taille);
  };
  return {
    secondes: derniere(SECONDE_MS, NOMBRE_SECONDES),
    minutes: derniere(MINUTE_MS, NOMBRE_MINUTES),
  };
}
