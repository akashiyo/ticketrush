import { and, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { EvenementEnVente, PlaceACreer } from "../domaine/mise-en-vente.js";
import type { DepotMiseEnVente, GenerateurId } from "../domaine/ports.js";
import { categorie, siege } from "./schema.js";

/** Taille des INSERT de places : 1 000 lignes par ordre SQL. */
const LOT_PLACES = 1_000;

/**
 * Création des places à vendre dans le schéma `reservation` (D-022). Une seule transaction :
 * une catégorie n'existe jamais sans toutes ses places.
 */
export class DepotMiseEnVentePostgres implements DepotMiseEnVente {
  constructor(
    private readonly db: NodePgDatabase,
    private readonly nouvelId: GenerateurId,
  ) {}

  async ouvrir(evenement: EvenementEnVente, places: PlaceACreer[]): Promise<number> {
    if (evenement.categories.length === 0) return 0;
    return this.db.transaction(async (tx) => {
      // ON CONFLICT DO NOTHING : une catégorie déjà créée (message relivré, vente de démonstration
      // chargée au démarrage) n'est pas recréée, et ses places non plus.
      const nouvelles = await tx
        .insert(categorie)
        .values(
          evenement.categories.map((c) => ({
            id: c.categorieId,
            evenementId: evenement.evenementId,
            libelle: c.libelle,
            placement: c.placement,
            prixCentimes: c.prixCentimes,
          })),
        )
        .onConflictDoNothing()
        .returning({ id: categorie.id });
      const creees = new Set(nouvelles.map((c) => c.id));
      const aCreer = places.filter((p) => creees.has(p.categorieId));
      for (let i = 0; i < aCreer.length; i += LOT_PLACES) {
        await tx.insert(siege).values(
          aCreer.slice(i, i + LOT_PLACES).map((p) => ({
            id: this.nouvelId(),
            evenementId: evenement.evenementId,
            organisationId: evenement.organisationId,
            categorieId: p.categorieId,
            numero: p.numero,
          })),
        );
      }
      return aCreer.length;
    });
  }

  async changerPrix(evenementId: string, categorieId: string, prixCentimes: number): Promise<void> {
    await this.db
      .update(categorie)
      .set({ prixCentimes })
      .where(and(eq(categorie.id, categorieId), eq(categorie.evenementId, evenementId)));
  }
}
