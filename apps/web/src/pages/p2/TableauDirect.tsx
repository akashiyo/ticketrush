import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useAuth } from "../../auth/auth";
import {
  type ApiAnalytique,
  type EtatFlux,
  type TableauDeBord,
  useApiAnalytique,
} from "./api-analytique";
import styles from "./TableauDirect.module.css";

const euros = (centimes: number) =>
  (centimes / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const pourcent = (taux: number | null) =>
  taux === null ? "—" : `${(taux * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
const heure = (iso: string, secondes: boolean) =>
  new Date(iso).toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
    ...(secondes ? { second: "2-digit" } : {}),
  });

const LIBELLE_ETAT: Record<EtatFlux, string> = {
  connexion: "Connexion…",
  direct: "En direct",
  reconnexion: "Connexion perdue, nouvelle tentative…",
  introuvable: "Aucune donnée pour cet événement dans votre organisation.",
  interdit: "Votre compte n'a pas accès à ce tableau de bord.",
};

/**
 * Tableau de bord en direct d'un organisateur (module Analytique, ADR 019) : ventes par seconde
 * et par minute, remplissage par catégorie, chiffre d'affaires. Mis à jour chaque seconde par SSE.
 * Les chiffres sont indicatifs ; les ventes qui font foi sont dans l'espace organisateur.
 */
export function TableauDirect({ api }: { api?: ApiAnalytique }) {
  const { utilisateur, chargement, seConnecter } = useAuth();
  const location = useLocation();
  useEffect(() => {
    if (!chargement && !utilisateur) void seConnecter(location.pathname);
  }, [chargement, utilisateur, seConnecter, location.pathname]);

  return (
    <section aria-labelledby="titre-direct">
      <h1 id="titre-direct">Ventes en direct</h1>
      <p>
        <Link to="/organisateur">← Espace organisateur</Link>
      </p>
      {utilisateur ? <Contenu api={api} /> : <p role="status">Connexion à votre compte…</p>}
    </section>
  );
}

function Contenu({ api: apiFournie }: { api?: ApiAnalytique }) {
  const apiParDefaut = useApiAnalytique();
  const api = apiFournie ?? apiParDefaut;
  const { evenementId } = useParams();
  const evenements = useQuery({ queryKey: ["analytique", "evenements"], queryFn: api.evenements });

  return (
    <>
      <nav aria-label="Événements suivis">
        {evenements.isPending && <p role="status">Chargement des événements…</p>}
        {evenements.isError && (
          <p role="alert">Le service d'analytique ne répond pas. La vente, elle, continue.</p>
        )}
        {evenements.data?.length === 0 && <p>Aucune vente en cours pour votre organisation.</p>}
        <ul>
          {evenements.data?.map((e) => (
            <li key={e.evenementId}>
              <Link
                to={`/organisateur/direct/${e.evenementId}`}
                aria-current={e.evenementId === evenementId ? "page" : undefined}
              >
                {e.titre ?? e.evenementId}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {evenementId && <Suivi key={evenementId} api={api} evenementId={evenementId} />}
    </>
  );
}

function Suivi({ api, evenementId }: { api: ApiAnalytique; evenementId: string }) {
  const [tableau, setTableau] = useState<TableauDeBord | null>(null);
  const [etat, setEtat] = useState<EtatFlux>("connexion");
  useEffect(() => api.suivre(evenementId, setTableau, setEtat), [api, evenementId]);

  const probleme = etat === "introuvable" || etat === "interdit";
  return (
    <article aria-labelledby="titre-suivi">
      <h2 id="titre-suivi">{tableau?.titre ?? "Événement"}</h2>
      <p role={probleme ? "alert" : "status"}>
        {LIBELLE_ETAT[etat]}
        {tableau && etat === "direct" && ` · mis à jour à ${heure(tableau.genereLe, true)}`}
      </p>
      {tableau && !probleme && <Indicateurs tableau={tableau} />}
    </article>
  );
}

function Indicateurs({ tableau }: { tableau: TableauDeBord }) {
  const { totaux } = tableau;
  const parSeconde = tableau.parSeconde.map((p) => ({ ...p, heure: heure(p.debut, true) }));
  const parMinute = tableau.parMinute.map((p) => ({ ...p, heure: heure(p.debut, false) }));
  return (
    <>
      <dl className={styles.indicateurs}>
        <div>
          <dt>Places vendues</dt>
          <dd>
            {totaux.ventes.toLocaleString("fr-FR")}
            {totaux.capacite !== null && ` / ${totaux.capacite.toLocaleString("fr-FR")}`}
          </dd>
        </div>
        <div>
          <dt>Remplissage</dt>
          <dd>{pourcent(totaux.tauxRemplissage)}</dd>
        </div>
        <div>
          <dt>Chiffre d'affaires</dt>
          <dd>{euros(totaux.chiffreAffairesCentimes)}</dd>
        </div>
        <div>
          <dt>Paniers en cours</dt>
          <dd>{totaux.blocagesEnCours.toLocaleString("fr-FR")}</dd>
        </div>
        <div>
          <dt>Acheteurs en attente</dt>
          <dd>{tableau.file ? tableau.file.enAttente.toLocaleString("fr-FR") : "—"}</dd>
        </div>
        <div>
          <dt>Admissions par seconde</dt>
          <dd>{tableau.file ? tableau.file.debitParSeconde.toLocaleString("fr-FR") : "—"}</dd>
        </div>
        <div>
          <dt>Blocages expirés</dt>
          <dd>{totaux.expirations.toLocaleString("fr-FR")}</dd>
        </div>
      </dl>

      <h3>Ventes par seconde (dernière minute)</h3>
      <div style={{ width: "100%", height: 220 }}>
        <ResponsiveContainer>
          <BarChart data={parSeconde}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="heure" minTickGap={40} />
            <YAxis allowDecimals={false} width={40} />
            <Tooltip />
            <Bar dataKey="ventes" name="Ventes" fill="#2563eb" isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <h3>Ventes par minute (dernière demi-heure)</h3>
      <div style={{ width: "100%", height: 220 }}>
        <ResponsiveContainer>
          <LineChart data={parMinute}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="heure" minTickGap={40} />
            <YAxis allowDecimals={false} width={40} />
            <Tooltip />
            <Line
              dataKey="ventes"
              name="Ventes"
              stroke="#2563eb"
              dot={false}
              isAnimationActive={false}
            />
            <Line
              dataKey="expirations"
              name="Expirations"
              stroke="#d97706"
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <h3>Remplissage par catégorie</h3>
      <table>
        <thead>
          <tr>
            <th scope="col">Catégorie</th>
            <th scope="col">Vendues</th>
            <th scope="col">Capacité</th>
            <th scope="col">Remplissage</th>
          </tr>
        </thead>
        <tbody>
          {tableau.categories.map((c) => (
            <tr key={c.categorieId}>
              <th scope="row">{c.libelle}</th>
              <td>{c.ventes.toLocaleString("fr-FR")}</td>
              <td>{c.capacite?.toLocaleString("fr-FR") ?? "—"}</td>
              <td>
                <meter min={0} max={1} value={c.tauxRemplissage ?? 0} aria-hidden="true" />{" "}
                {pourcent(c.tauxRemplissage)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        <small>
          Chiffres indicatifs, calculés en flux. Les ventes qui font foi sont dans l'espace
          organisateur.
        </small>
      </p>
    </>
  );
}
