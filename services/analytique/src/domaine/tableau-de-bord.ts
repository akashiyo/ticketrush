import { COMPTEUR, type Compteurs, type Fenetre, ventesCategorie } from "./agregats.js";

/**
 * Ce que l'Analytique sait d'un événement, tiré de `EvenementPublie` / `EvenementModifie`
 * (topic catalogue.evenements). L'organisation sert à l'isolation (scénario S-3).
 */
export interface InfoEvenement {
  organisationId: string;
  titre: string | null;
  debutLe: string | null;
  categories: { categorieId: string; libelle: string; capacite: number }[];
}

/** Données brutes lues dans le stockage pour un événement. */
export interface DonneesEvenement {
  info: InfoEvenement | null;
  cumul: Compteurs;
  secondes: Fenetre[];
  minutes: Fenetre[];
  /** Dernière mesure de la file reçue (FileMesuree, D-033), ou null. */
  file?: EtatFile | null;
}

/** État de la file d'attente d'une vente, publié chaque seconde par la File. */
export interface EtatFile {
  enAttente: number;
  debitParSeconde: number;
  placesRestantes: number | null;
  mesureLe: string;
}

export interface PointCourbe {
  debut: string;
  ventes: number;
  blocages: number;
  expirations: number;
  chiffreAffairesCentimes: number;
}

export interface LigneCategorie {
  categorieId: string;
  libelle: string;
  capacite: number | null;
  ventes: number;
  /** Part des places vendues, entre 0 et 1 ; null si la capacité est inconnue. */
  tauxRemplissage: number | null;
}

/** Instantané envoyé au tableau de bord en direct d'un organisateur (ADR 019). */
export interface TableauDeBord {
  evenementId: string;
  titre: string | null;
  debutLe: string | null;
  genereLe: string;
  totaux: {
    ventes: number;
    blocagesEnCours: number;
    blocages: number;
    expirations: number;
    chiffreAffairesCentimes: number;
    retardataires: number;
    capacite: number | null;
    tauxRemplissage: number | null;
  };
  categories: LigneCategorie[];
  /** Les 60 dernières secondes, de la plus ancienne à la plus récente. */
  parSeconde: PointCourbe[];
  /** Les 30 dernières minutes. */
  parMinute: PointCourbe[];
  /** Longueur de la file et débit d'admission ; null si la File n'a rien publié. */
  file: EtatFile | null;
}

/** Résultat du contrôle d'accès d'un organisateur à un événement. */
export type Acces = "autorise" | "introuvable" | "refuse";

/**
 * Un organisateur ne voit que les événements de son organisation (S-3). Un événement d'une autre
 * organisation répond « introuvable », comme un événement inconnu : on ne révèle pas qu'il existe.
 */
export function controlerAcces(info: InfoEvenement | null, organisationId: string | null): Acces {
  if (!organisationId) return "refuse";
  if (!info || info.organisationId !== organisationId) return "introuvable";
  return "autorise";
}

const lire = (compteurs: Compteurs, nom: string): number => compteurs[nom] ?? 0;

const taux = (ventes: number, capacite: number | null): number | null =>
  capacite ? Math.min(1, ventes / capacite) : null;

function point(fenetre: Fenetre): PointCourbe {
  return {
    debut: new Date(fenetre.debut).toISOString(),
    ventes: lire(fenetre.compteurs, COMPTEUR.ventes),
    blocages: lire(fenetre.compteurs, COMPTEUR.blocages),
    expirations: lire(fenetre.compteurs, COMPTEUR.expirations),
    chiffreAffairesCentimes: lire(fenetre.compteurs, COMPTEUR.chiffreAffaires),
  };
}

export function construireTableau(
  evenementId: string,
  donnees: DonneesEvenement,
  maintenant: number,
): TableauDeBord {
  const { info, cumul } = donnees;
  const connues = info?.categories ?? [];
  const categories: LigneCategorie[] = connues.map((c) => {
    const ventes = lire(cumul, ventesCategorie(c.categorieId));
    return { ...c, ventes, tauxRemplissage: taux(ventes, c.capacite) };
  });
  // Catégories vendues mais absentes du catalogue reçu (événement publié avant l'Analytique).
  const prefixe = ventesCategorie("");
  for (const [nom, ventes] of Object.entries(cumul)) {
    if (!nom.startsWith(prefixe)) continue;
    const categorieId = nom.slice(prefixe.length);
    if (connues.some((c) => c.categorieId === categorieId)) continue;
    categories.push({
      categorieId,
      libelle: categorieId,
      capacite: null,
      ventes,
      tauxRemplissage: null,
    });
  }

  const ventes = lire(cumul, COMPTEUR.ventes);
  const capacite = connues.length ? connues.reduce((s, c) => s + c.capacite, 0) : null;
  return {
    evenementId,
    titre: info?.titre ?? null,
    debutLe: info?.debutLe ?? null,
    genereLe: new Date(maintenant).toISOString(),
    totaux: {
      ventes,
      blocagesEnCours: Math.max(0, lire(cumul, COMPTEUR.blocagesEnCours)),
      blocages: lire(cumul, COMPTEUR.blocages),
      expirations: lire(cumul, COMPTEUR.expirations),
      chiffreAffairesCentimes: lire(cumul, COMPTEUR.chiffreAffaires),
      retardataires: lire(cumul, COMPTEUR.retardataires),
      capacite,
      tauxRemplissage: taux(ventes, capacite),
    },
    categories,
    parSeconde: donnees.secondes.map(point),
    parMinute: donnees.minutes.map(point),
    file: donnees.file ?? null,
  };
}
