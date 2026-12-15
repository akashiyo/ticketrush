import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";

import { ErreurApi } from "../../commun/api-file";
import { apiCatalogue } from "./api-catalogue";
import { dateLongue, euros } from "./Catalogue";
import styles from "./Catalogue.module.css";
import { IndicateurVente } from "./EtatVente";
import stylesFiche from "./FicheEvenement.module.css";
import { degrade } from "./visuel";

/** Fiche d'un événement (P1) : salle, date, catégories et prix, puis accès à la vente (P2). */
export function FicheEvenement() {
  const { evenementId = "" } = useParams();
  const fiche = useQuery({
    queryKey: ["fiche", evenementId],
    queryFn: () => apiCatalogue.fiche(evenementId),
    retry: (nombre, erreur) =>
      !(erreur instanceof ErreurApi && erreur.statut === 404) && nombre < 2,
  });

  if (fiche.isPending) return <p role="status">Chargement…</p>;
  if (fiche.isError) {
    const inconnu = fiche.error instanceof ErreurApi && fiche.error.statut === 404;
    return (
      <section aria-labelledby="titre-fiche">
        <h1 id="titre-fiche">Événement</h1>
        <p role="alert">
          {inconnu
            ? "Cet événement n'existe pas ou n'est plus en vente."
            : "Fiche momentanément indisponible."}
        </p>
        <Link to="/">Retour au catalogue</Link>
      </section>
    );
  }

  const e = fiche.data;
  return (
    <div className={stylesFiche.page}>
      <div className={stylesFiche.banniere} style={{ background: degrade(e.genre ?? e.titre) }}>
        <Link to="/" className={stylesFiche.retour}>
          ← Tous les événements
        </Link>
        {e.genre && <span className={stylesFiche.genre}>{e.genre}</span>}
        <h1 id="titre-fiche">{e.titre}</h1>
        {e.artiste && <p className={stylesFiche.artiste}>{e.artiste}</p>}
        <p className={stylesFiche.lieu}>
          {e.salle.nom}, {e.salle.ville} — {dateLongue(e.debutLe)}
        </p>
        <IndicateurVente ouvertureVenteLe={e.ouvertureVenteLe} debutLe={e.debutLe} />
      </div>

      <div className={stylesFiche.contenu}>
        <div className={stylesFiche.deroulement}>
          <h2>Comment se passe la vente</h2>
          <ol className={stylesFiche.etapes}>
            <li>
              <strong>Salle d'attente</strong>
              <span>Connectez-vous et rejoignez la file avant l'ouverture.</span>
            </li>
            <li>
              <strong>Admission</strong>
              <span>À votre tour, vous recevez un accès personnel de 10 minutes.</span>
            </li>
            <li>
              <strong>Choix et paiement</strong>
              <span>
                Votre place est bloquée pour vous le temps de payer, puis le billet est émis.
              </span>
            </li>
          </ol>
          <p className="remarque">
            La vente passe par une file d'attente : chaque acheteur y entre une seule fois, et
            l'ordre de ceux arrivés avant l'ouverture est tiré au sort.
          </p>
        </div>

        <aside className={stylesFiche.billets} aria-labelledby="titre-tarifs">
          <h2 id="titre-tarifs">Tarifs</h2>
          <ul className={styles.categories}>
            {e.categories.map((c) => (
              <li key={c.categorieId} className={stylesFiche.tarif}>
                {c.libelle} ({c.placement === "libre" ? "placement libre" : "places numérotées"}) :{" "}
                {euros(c.prixCentimes)}
              </li>
            ))}
          </ul>
          <Link
            to={`/vente/${encodeURIComponent(e.evenementId)}`}
            className={`bouton ${stylesFiche.acces}`}
          >
            Rejoindre la vente
          </Link>
          <p className="remarque">Connexion requise · 1 place par passage en file</p>
        </aside>
      </div>
    </div>
  );
}
