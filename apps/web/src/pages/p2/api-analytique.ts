import { useMemo } from "react";

import { useAuth } from "../../auth/auth";
import { ErreurApi } from "../../commun/api-file";

const BASE_ANALYTIQUE: string = import.meta.env.VITE_API_ANALYTIQUE ?? "/api/analytique";

/** Types du contrat packages/contrats/openapi/analytique.yaml (ADR 019). */
export interface ResumeEvenement {
  evenementId: string;
  titre: string | null;
  debutLe: string | null;
}

export interface PointCourbe {
  debut: string;
  ventes: number;
  blocages: number;
  expirations: number;
  chiffreAffairesCentimes: number;
}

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
  categories: {
    categorieId: string;
    libelle: string;
    capacite: number | null;
    ventes: number;
    tauxRemplissage: number | null;
  }[];
  parSeconde: PointCourbe[];
  parMinute: PointCourbe[];
  /** Dernier état de la file d'attente (null si la File n'a rien publié). */
  file: {
    enAttente: number;
    debitParSeconde: number;
    placesRestantes: number | null;
    mesureLe: string;
  } | null;
}

export type EtatFlux = "connexion" | "direct" | "reconnexion" | "introuvable" | "interdit";

/** Délai avant de rouvrir un flux coupé (Analytique redémarrée, réseau). */
const DELAI_RECONNEXION_MS = 2_000;

/**
 * Lit un flux SSE avec `fetch` : `EventSource` ne permet pas d'envoyer le jeton dans l'en-tête
 * Authorization, et le mettre dans l'adresse l'écrirait dans les journaux de Traefik.
 */
async function lireFlux(
  reponse: Response,
  surMessage: (type: string, donnees: string) => void,
  signal: AbortSignal,
): Promise<void> {
  const lecteur = reponse.body!.pipeThrough(new TextDecoderStream()).getReader();
  signal.addEventListener("abort", () => void lecteur.cancel().catch(() => undefined));
  let tampon = "";
  for (;;) {
    const { value, done } = await lecteur.read();
    if (done) return;
    tampon += value;
    let fin: number;
    while ((fin = tampon.indexOf("\n\n")) >= 0) {
      const bloc = tampon.slice(0, fin);
      tampon = tampon.slice(fin + 2);
      let type = "message";
      const donnees: string[] = [];
      for (const ligne of bloc.split("\n")) {
        if (ligne.startsWith("event:")) type = ligne.slice(6).trim();
        else if (ligne.startsWith("data:")) donnees.push(ligne.slice(5).trimStart());
      }
      if (donnees.length) surMessage(type, donnees.join("\n"));
    }
  }
}

/** Client de l'Analytique : l'organisation n'est jamais envoyée, le service la lit dans le jeton. */
export function creerApiAnalytique(jeton: () => string | undefined, base = BASE_ANALYTIQUE) {
  const entetes = () => ({ Authorization: `Bearer ${jeton() ?? ""}` });

  return {
    evenements: async (): Promise<ResumeEvenement[]> => {
      const reponse = await fetch(`${base}/evenements`, { headers: entetes() });
      if (!reponse.ok) throw new ErreurApi(reponse.status, reponse.statusText);
      return (await reponse.json()) as ResumeEvenement[];
    },

    /**
     * Suit le tableau de bord en direct d'un événement. Se reconnecte seul si le flux tombe,
     * sauf sur 403/404. Renvoie la fonction qui arrête le suivi.
     */
    suivre: (
      evenementId: string,
      surTableau: (tableau: TableauDeBord) => void,
      surEtat: (etat: EtatFlux) => void,
    ): (() => void) => {
      const arret = new AbortController();
      const ouvrir = async (): Promise<void> => {
        try {
          const reponse = await fetch(
            `${base}/evenements/${encodeURIComponent(evenementId)}/flux`,
            { headers: { ...entetes(), Accept: "text/event-stream" }, signal: arret.signal },
          );
          if (reponse.status === 404) return surEtat("introuvable");
          if (reponse.status === 401 || reponse.status === 403) return surEtat("interdit");
          if (!reponse.ok || !reponse.body) throw new Error(`HTTP ${reponse.status}`);
          surEtat("direct");
          await lireFlux(
            reponse,
            (type, donnees) => {
              if (type === "tableau") surTableau(JSON.parse(donnees) as TableauDeBord);
            },
            arret.signal,
          );
        } catch {
          // Coupure ou service arrêté : on retente plus bas.
        }
        if (arret.signal.aborted) return;
        surEtat("reconnexion");
        setTimeout(() => void ouvrir(), DELAI_RECONNEXION_MS);
      };
      surEtat("connexion");
      void ouvrir();
      return () => arret.abort();
    },
  };
}

export type ApiAnalytique = ReturnType<typeof creerApiAnalytique>;

export function useApiAnalytique(): ApiAnalytique {
  const { utilisateur } = useAuth();
  return useMemo(() => creerApiAnalytique(() => utilisateur?.access_token), [utilisateur]);
}
