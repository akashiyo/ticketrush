import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

/** Places d'une vente par statut (`bloque` = blocage encore valide). */
export interface PlacesParStatut {
  evenementId: string;
  libres: number;
  bloquees: number;
  vendues: number;
}

/**
 * Violations de l'invariant « zéro survente » (ADR 003, scénario C-1), toutes ventes confondues.
 * Chaque compteur doit rester à 0 ; une seule violation déclenche une alerte critique (ADR 018).
 */
export interface ViolationsStock {
  /** Places qui ont plus d'un billet. */
  doublons: number;
  /** Ventes qui ont plus de billets que de places. */
  billetsAuDelaDuStock: number;
  /** Billets dont la réservation n'est pas payée. */
  billetsSansPaiement: number;
  /** Places vendues sans le billet de la réservation qui les a achetées. */
  venduesSansBillet: number;
}

/**
 * Contrôle continu du stock (ADR 018 : « une requête de contrôle tourne en continu pendant la
 * vente »). Mêmes règles que `tests/charge/controle-survente.sql`, lancé après le test de charge,
 * mais sur toutes les ventes. Lu à chaque export des métriques (toutes les 10 s), hors du chemin
 * de la vente : agrégats sans verrou, qui ne bloquent jamais un `UPDATE` de réservation.
 */
export class ControleStockPostgres {
  constructor(private readonly db: NodePgDatabase) {}

  async placesParStatut(): Promise<PlacesParStatut[]> {
    const resultat = await this.db.execute<{
      evenement_id: string;
      libres: number;
      bloquees: number;
      vendues: number;
    }>(sql`
      SELECT evenement_id,
             (count(*) FILTER (WHERE statut = 'libre'
                OR (statut = 'bloque' AND bloque_jusqua <= now())))::int AS libres,
             (count(*) FILTER (WHERE statut = 'bloque' AND bloque_jusqua > now()))::int AS bloquees,
             (count(*) FILTER (WHERE statut = 'vendu'))::int AS vendues
      FROM reservation.siege
      GROUP BY evenement_id`);
    return resultat.rows.map((l) => ({
      evenementId: l.evenement_id,
      libres: l.libres,
      bloquees: l.bloquees,
      vendues: l.vendues,
    }));
  }

  async violations(): Promise<ViolationsStock> {
    const resultat = await this.db.execute<{
      doublons: number;
      billets_au_dela_du_stock: number;
      billets_sans_paiement: number;
      vendues_sans_billet: number;
    }>(sql`
      SELECT
        (SELECT count(*)::int FROM (
           SELECT 1 FROM reservation.billet
           GROUP BY evenement_id, siege_id HAVING count(*) > 1) d) AS doublons,
        (SELECT count(*)::int FROM (
           SELECT b.evenement_id FROM reservation.billet b
           GROUP BY b.evenement_id
           HAVING count(*) > (SELECT count(*) FROM reservation.siege s
                              WHERE s.evenement_id = b.evenement_id)) e) AS billets_au_dela_du_stock,
        (SELECT count(*)::int FROM reservation.billet b
           JOIN reservation.reservation r ON r.id = b.reservation_id
           WHERE r.statut <> 'payee') AS billets_sans_paiement,
        (SELECT count(*)::int FROM reservation.siege s
           LEFT JOIN reservation.billet b
             ON b.siege_id = s.id AND b.reservation_id = s.reservation_id
           WHERE s.statut = 'vendu' AND b.id IS NULL) AS vendues_sans_billet`);
    const ligne = resultat.rows[0]!;
    return {
      doublons: ligne.doublons,
      billetsAuDelaDuStock: ligne.billets_au_dela_du_stock,
      billetsSansPaiement: ligne.billets_sans_paiement,
      venduesSansBillet: ligne.vendues_sans_billet,
    };
  }
}
