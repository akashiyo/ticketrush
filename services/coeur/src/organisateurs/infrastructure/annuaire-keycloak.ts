import { type AnnuaireComptes, AnnuaireIndisponible } from "../domaine/ports.js";

export interface OptionsAnnuaireKeycloak {
  /** API d'administration du domaine, par exemple http://keycloak:8080/auth/admin/realms/ticketrush. */
  urlAdmin: string;
  /** Jeton de service du client `ticketrush-inscription` (manage-users, view-realm). */
  jeton: () => Promise<string>;
  delaiMs?: number;
  essais?: number;
  attendre?: (ms: number) => Promise<void>;
}

const ROLE_ADMINISTRATEUR = "organisateur-admin";

interface CompteKeycloak {
  id: string;
  attributes?: Record<string, string[]>;
  [champ: string]: unknown;
}

/** Erreur définitive (4xx) : réessayer ne servirait à rien. */
class RefusAnnuaire extends Error {}

/**
 * Annuaire des comptes dans Keycloak, par l'API d'administration (ADR 024). Hors du chemin de la
 * vente : seule l'inscription d'un organisateur l'appelle.
 *
 * Chaque appel est borné (2 s) et réessayé avec backoff et jitter sur une panne réseau ou une
 * erreur 5xx : toutes les opérations sont idempotentes (attribut fixé à la même valeur, rôle
 * déjà attribué sans effet). Échec final : AnnuaireIndisponible (503 côté HTTP).
 */
export class AnnuaireKeycloak implements AnnuaireComptes {
  private readonly delaiMs: number;
  private readonly essais: number;
  private readonly attendre: (ms: number) => Promise<void>;

  constructor(private readonly options: OptionsAnnuaireKeycloak) {
    this.delaiMs = options.delaiMs ?? 2_000;
    this.essais = options.essais ?? 3;
    this.attendre = options.attendre ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  async organisationDe(utilisateurId: string): Promise<string | null> {
    const compte = await this.lireCompte(utilisateurId);
    return compte.attributes?.organisation_id?.[0] ?? null;
  }

  async rattacherCommeAdministrateur(utilisateurId: string, organisationId: string): Promise<void> {
    const compte = await this.lireCompte(utilisateurId);
    if (compte.attributes?.organisation_id?.[0] !== organisationId) {
      // L'API remplace la représentation entière : on renvoie le compte lu, attribut ajouté.
      await this.appeler("PUT", `/users/${encodeURIComponent(utilisateurId)}`, {
        ...compte,
        attributes: { ...compte.attributes, organisation_id: [organisationId] },
      });
    }
    const role = (await this.appeler("GET", `/roles/${ROLE_ADMINISTRATEUR}`)) as {
      id: string;
      name: string;
    };
    await this.appeler("POST", `/users/${encodeURIComponent(utilisateurId)}/role-mappings/realm`, [
      { id: role.id, name: role.name },
    ]);
  }

  private async lireCompte(utilisateurId: string): Promise<CompteKeycloak> {
    return (await this.appeler(
      "GET",
      `/users/${encodeURIComponent(utilisateurId)}`,
    )) as CompteKeycloak;
  }

  private async appeler(methode: string, chemin: string, corps?: unknown): Promise<unknown> {
    let derniere = "aucune réponse";
    for (let essai = 1; essai <= this.essais; essai++) {
      try {
        const reponse = await fetch(`${this.options.urlAdmin}${chemin}`, {
          method: methode,
          headers: {
            authorization: `Bearer ${await this.options.jeton()}`,
            ...(corps === undefined ? {} : { "content-type": "application/json" }),
          },
          body: corps === undefined ? undefined : JSON.stringify(corps),
          signal: AbortSignal.timeout(this.delaiMs),
        });
        if (reponse.ok) {
          const texte = await reponse.text();
          return texte ? JSON.parse(texte) : null;
        }
        derniere = `${methode} ${chemin} : ${reponse.status}`;
        if (reponse.status < 500) throw new RefusAnnuaire(derniere);
      } catch (erreur) {
        if (erreur instanceof RefusAnnuaire) throw new AnnuaireIndisponible(erreur.message);
        derniere = erreur instanceof Error ? erreur.message : String(erreur);
      }
      if (essai < this.essais) {
        // Backoff exponentiel avec jitter : 100 ms, 200 ms… ± 50 %.
        const base = 100 * 2 ** (essai - 1);
        await this.attendre(base / 2 + Math.random() * base);
      }
    }
    throw new AnnuaireIndisponible(derniere);
  }
}
