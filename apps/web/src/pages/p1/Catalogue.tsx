import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { apiCatalogue, type CriteresRecherche } from "./api-catalogue";
import styles from "./Catalogue.module.css";
import { degrade, jourMois } from "./visuel";

export const euros = (centimes: number) =>
  new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(centimes / 100);

export const dateLongue = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));

/**
 * Catalogue (P1) : recherche par artiste, titre, salle ou ville, avec filtres ville et dates.
 * Servie par le modèle de lecture (Meilisearch, ADR 014). Les critères sont dans l'adresse : une
 * recherche se partage et survit au rechargement.
 */
export function Catalogue() {
  const [parametres, setParametres] = useSearchParams();
  const criteres: CriteresRecherche = {
    q: parametres.get("q") ?? "",
    ville: parametres.get("ville") ?? undefined,
    du: parametres.get("du") ?? undefined,
    au: parametres.get("au") ?? undefined,
  };
  const [saisie, setSaisie] = useState(criteres);

  const resultat = useQuery({
    queryKey: ["catalogue", criteres],
    queryFn: () => apiCatalogue.rechercher(criteres),
    placeholderData: keepPreviousData,
  });

  const rechercher = (e: FormEvent) => {
    e.preventDefault();
    const nouveaux = new URLSearchParams();
    for (const [cle, valeur] of Object.entries(saisie)) {
      if (valeur) nouveaux.set(cle, valeur);
    }
    setParametres(nouveaux);
  };

  return (
    <div className={styles.page}>
      <div className={styles.bandeau}>
        <p className={styles.surtitre}>La billetterie des organisateurs</p>
        <h1 id="titre-catalogue">Concerts et événements</h1>
        <p className={styles.accroche}>
          Des places au juste prix, une file d'attente équitable, aucun billet vendu deux fois.
        </p>
        <form role="search" onSubmit={rechercher} className={styles.recherche}>
          <span className={styles.champPrincipal}>
            <label htmlFor="q">Artiste, événement, salle</label>
            <input
              id="q"
              type="search"
              value={saisie.q}
              onChange={(e) => setSaisie({ ...saisie, q: e.target.value })}
              placeholder="par exemple : électrons"
            />
          </span>
          <span>
            <label htmlFor="ville">Ville</label>
            <input
              id="ville"
              value={saisie.ville ?? ""}
              onChange={(e) => setSaisie({ ...saisie, ville: e.target.value })}
              placeholder="Toutes"
            />
          </span>
          <span>
            <label htmlFor="du">Du</label>
            <input
              id="du"
              type="date"
              value={saisie.du ?? ""}
              onChange={(e) => setSaisie({ ...saisie, du: e.target.value })}
            />
          </span>
          <span>
            <label htmlFor="au">Au</label>
            <input
              id="au"
              type="date"
              value={saisie.au ?? ""}
              onChange={(e) => setSaisie({ ...saisie, au: e.target.value })}
            />
          </span>
          <button type="submit">Rechercher</button>
        </form>
      </div>

      {resultat.isPending && <p role="status">Recherche…</p>}
      {resultat.isError && (
        <p role="alert">La recherche est momentanément indisponible. Réessayez dans un instant.</p>
      )}
      {resultat.data && (
        <>
          <div className={styles.enteteResultats}>
            <h2>À l'affiche</h2>
            <p role="status" className="remarque">
              {resultat.data.total === 0
                ? "Aucun événement ne correspond à votre recherche."
                : `${resultat.data.total} événement${resultat.data.total > 1 ? "s" : ""}`}
            </p>
          </div>
          <ul className={styles.grille}>
            {resultat.data.evenements.map((e) => {
              const { jour, mois } = jourMois(e.debutLe);
              return (
                <li key={e.id} className={styles.carte}>
                  <div
                    className={styles.visuel}
                    style={{ background: degrade(e.genre ?? e.titre) }}
                    aria-hidden="true"
                  >
                    <span className={styles.genre}>{e.genre ?? "Événement"}</span>
                    <span className={styles.date}>
                      <strong>{jour}</strong>
                      {mois}
                    </span>
                  </div>
                  <div className={styles.corps}>
                    <h3 className={styles.titreCarte}>
                      <Link to={`/evenements/${encodeURIComponent(e.id)}`} className={styles.lien}>
                        {e.titre}
                      </Link>
                    </h3>
                    <span className={styles.lieu}>
                      {e.salle}, {e.ville} — {dateLongue(e.debutLe)}
                    </span>
                    <span className={styles.bas}>
                      <span className={styles.prix}>À partir de {euros(e.prixMinCentimes)}</span>
                      <span className={styles.cta} aria-hidden="true">
                        Billets →
                      </span>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
