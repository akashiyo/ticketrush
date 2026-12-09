/**
 * Mise en vente d'un événement publié (dette D-022, ADR 023) : la Réservation crée les places à
 * vendre à partir de l'événement `EvenementPublie` des Organisateurs, son seul lien avec eux.
 */

/** Une catégorie telle que publiée : capacité et prix fixés par l'organisateur. */
export interface CategorieEnVente {
  categorieId: string;
  libelle: string;
  placement: "numerote" | "libre";
  capacite: number;
  prixCentimes: number;
}

export interface EvenementEnVente {
  evenementId: string;
  organisationId: string;
  categories: CategorieEnVente[];
}

export interface PlaceACreer {
  categorieId: string;
  /** « B-12 » en placement numéroté ; null en placement libre (fosse). */
  numero: string | null;
}

/** Sièges par rang en placement numéroté, comme la vente de démonstration (rangs de 100). */
export const SIEGES_PAR_RANG = 100;

/** Plafond par catégorie : protège la base d'une capacité aberrante (une ligne par place). */
export const CAPACITE_MAX_CATEGORIE = 100_000;

/** Nom de rang : A…Z, puis AA, AB… (numération bijective en base 26). */
export function nomDeRang(index: number): string {
  let nom = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    nom = String.fromCharCode(65 + ((n - 1) % 26)) + nom;
  }
  return nom;
}

/** Les places d'une catégorie : `capacite` lignes, numérotées par rang si besoin. */
export function placesDeLaCategorie(categorie: CategorieEnVente): PlaceACreer[] {
  if (!Number.isInteger(categorie.capacite) || categorie.capacite < 0) {
    throw new Error(`Capacité invalide pour la catégorie ${categorie.categorieId}`);
  }
  if (categorie.capacite > CAPACITE_MAX_CATEGORIE) {
    throw new Error(
      `Capacité au-delà de ${CAPACITE_MAX_CATEGORIE} places : ${categorie.categorieId}`,
    );
  }
  return Array.from({ length: categorie.capacite }, (_, i) => ({
    categorieId: categorie.categorieId,
    numero:
      categorie.placement === "numerote"
        ? `${nomDeRang(Math.floor(i / SIEGES_PAR_RANG))}-${(i % SIEGES_PAR_RANG) + 1}`
        : null,
  }));
}
