import {
  type EvenementModifie,
  type EvenementPublie,
  type EvenementVente,
  type FileMesuree,
  TOPIC_CATALOGUE,
  TOPIC_FILE,
  TOPIC_VENTES,
} from "@ticketrush/contrats";

import { fenetresAffichees, miseAJourVente } from "../domaine/agregats.js";
import type { DepotAgregats, Horloge } from "../domaine/ports.js";
import {
  type Acces,
  construireTableau,
  controlerAcces,
  type InfoEvenement,
  type TableauDeBord,
} from "../domaine/tableau-de-bord.js";

/** Issue du traitement d'un message, pour les métriques et les journaux. */
export type Traitement =
  | { statut: "compte"; type: string; fraicheurMs: number }
  | { statut: "doublon"; type: string }
  | { statut: "catalogue"; type: string }
  | { statut: "jauge"; type: string }
  | { statut: "ignore"; raison: string };

export interface ResumeEvenement {
  evenementId: string;
  titre: string | null;
  debutLe: string | null;
}

const TYPES_VENTE = new Set(["PlaceBloquee", "BlocageExpire", "BilletEmis"]);
const TYPES_ETAT = new Set(["EvenementPublie", "EvenementModifie"]);

const texte = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** Champs communs du contrat AsyncAPI (enveloppe), vérifiés avant tout calcul. */
function enveloppeValide(m: Record<string, unknown>): boolean {
  return (
    texte(m.id) &&
    texte(m.evenementId) &&
    texte(m.organisationId) &&
    texte(m.survenuLe) &&
    !Number.isNaN(Date.parse(m.survenuLe)) &&
    typeof m.donnees === "object" &&
    m.donnees !== null
  );
}

function venteValide(m: EvenementVente): boolean {
  const d = m.donnees as unknown as Record<string, unknown>;
  if (!texte(d.categorieId)) return false;
  return (
    m.type !== "BilletEmis" || (Number.isInteger(d.prixCentimes) && Number(d.prixCentimes) >= 0)
  );
}

/**
 * Cas d'utilisation de l'Analytique (ADR 019) : compter les faits de vente reçus de Redpanda, et
 * servir à chaque organisateur le tableau de bord de **ses** événements (S-3).
 */
export class Analytique {
  constructor(
    private readonly depot: DepotAgregats,
    private readonly horloge: Horloge,
  ) {}

  /**
   * Traite un message. Un message illisible ou d'un type inconnu est ignoré (un consommateur
   * ignore ce qu'il ne connaît pas, contrat AsyncAPI) : il ne doit pas bloquer la partition.
   * Une erreur de stockage, elle, remonte : le message n'est pas validé et sera relu.
   */
  async traiter(topic: string, valeur: string): Promise<Traitement> {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(valeur) as Record<string, unknown>;
    } catch {
      return { statut: "ignore", raison: "JSON illisible" };
    }
    const type = String(message.type);
    if (topic === TOPIC_FILE && type === "FileMesuree") return this.mesureFile(message);
    if (!enveloppeValide(message))
      return { statut: "ignore", raison: `enveloppe invalide (${type})` };

    if (topic === TOPIC_VENTES && TYPES_VENTE.has(type)) {
      const fait = message as unknown as EvenementVente;
      if (!venteValide(fait)) return { statut: "ignore", raison: `données invalides (${type})` };
      const maintenant = this.horloge();
      const nouveau = await this.depot.appliquerVente(miseAJourVente(fait, maintenant));
      if (!nouveau) return { statut: "doublon", type };
      return { statut: "compte", type, fraicheurMs: maintenant - Date.parse(fait.survenuLe) };
    }

    if (topic === TOPIC_CATALOGUE && TYPES_ETAT.has(type)) {
      const etat = (message as unknown as EvenementPublie | EvenementModifie).donnees;
      if (!Array.isArray(etat.categories) || !Number.isInteger(etat.versionEvenement)) {
        return { statut: "ignore", raison: `données invalides (${type})` };
      }
      const info: InfoEvenement = {
        organisationId: String(message.organisationId),
        titre: etat.titre ?? null,
        debutLe: etat.debutLe ?? null,
        categories: etat.categories.map((c) => ({
          categorieId: c.categorieId,
          libelle: c.libelle,
          capacite: c.capacite,
        })),
      };
      await this.depot.enregistrerEvenement(
        String(message.evenementId),
        info,
        etat.versionEvenement,
      );
      return { statut: "catalogue", type };
    }

    return { statut: "ignore", raison: `type non suivi (${type})` };
  }

  /** Mesure de la file (jauge) : la plus récente remplace les précédentes. */
  private async mesureFile(message: Record<string, unknown>): Promise<Traitement> {
    const m = message as unknown as FileMesuree;
    const d = (m.donnees ?? {}) as Partial<FileMesuree["donnees"]>;
    if (
      !texte(m.evenementId) ||
      !texte(m.survenuLe) ||
      Number.isNaN(Date.parse(m.survenuLe)) ||
      !Number.isInteger(d.enAttente) ||
      !Number.isInteger(d.debitParSeconde)
    ) {
      return { statut: "ignore", raison: "mesure de file invalide" };
    }
    await this.depot.enregistrerMesureFile(m.evenementId, {
      enAttente: d.enAttente!,
      debitParSeconde: d.debitParSeconde!,
      placesRestantes: Number.isInteger(d.placesRestantes) ? d.placesRestantes! : null,
      mesureLe: m.survenuLe,
    });
    return { statut: "jauge", type: "FileMesuree" };
  }

  /** Tableau de bord d'un événement, si l'organisateur y a droit. */
  async tableau(
    evenementId: string,
    organisationId: string | null,
  ): Promise<
    { acces: Exclude<Acces, "autorise"> } | { acces: "autorise"; tableau: TableauDeBord }
  > {
    const acces = await this.controler(evenementId, organisationId);
    if (acces !== "autorise") return { acces };
    const maintenant = this.horloge();
    const donnees = await this.depot.lireDonnees(evenementId, fenetresAffichees(maintenant));
    return { acces, tableau: construireTableau(evenementId, donnees, maintenant) };
  }

  /** Contrôle d'accès seul, avant d'ouvrir un flux en direct. */
  async controler(evenementId: string, organisationId: string | null): Promise<Acces> {
    return controlerAcces(await this.depot.lireInfo(evenementId), organisationId);
  }

  /** Événements de l'organisation, les plus proches en premier. */
  async evenements(organisationId: string): Promise<ResumeEvenement[]> {
    const ids = await this.depot.evenementsDe(organisationId);
    const resumes = await Promise.all(
      ids.map(async (evenementId) => {
        const info = await this.depot.lireInfo(evenementId);
        return { evenementId, titre: info?.titre ?? null, debutLe: info?.debutLe ?? null };
      }),
    );
    return resumes.sort((a, b) => (a.debutLe ?? "").localeCompare(b.debutLe ?? ""));
  }
}
