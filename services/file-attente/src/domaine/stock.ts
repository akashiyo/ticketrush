/**
 * Stock restant d'une vente, tel que la File le suit (ADR 008, contrat AsyncAPI du Cœur).
 *
 * La File ne fait pas foi sur le stock : la garantie de zéro survente reste dans PostgreSQL
 * (ADR 003). Elle s'en sert seulement pour **ne plus admettre d'acheteurs quand il n'y a plus
 * de place**, au lieu de leur donner un jeton qui ne mènera à rien. Calcul du contrat :
 * capacité (EvenementPublie) ; PlaceBloquee − 1 ; BlocageExpire + 1 ; BilletEmis 0 (la place
 * était déjà bloquée).
 */

/** Variation du stock restant pour un fait de vente ; null si le fait ne le change pas. */
export function variationStock(type: string): number | null {
  if (type === "PlaceBloquee") return -1;
  if (type === "BlocageExpire") return 1;
  return null;
}

/** Capacité totale : somme des capacités des catégories. */
export function capaciteTotale(categories: { capacite: number }[]): number {
  return categories.reduce((total, c) => total + c.capacite, 0);
}

/**
 * Nombre d'acheteurs à admettre à ce tour : le débit, sans dépasser les places restantes.
 * Stock inconnu (aucun EvenementPublie reçu) : on admet au débit, comme avant.
 * Des places se libèrent (blocages expirés) : les admissions reprennent d'elles-mêmes.
 */
export function admissionsPermises(debitParSeconde: number, restant: number | null): number {
  if (restant === null) return debitParSeconde;
  return Math.max(0, Math.min(debitParSeconde, restant));
}
