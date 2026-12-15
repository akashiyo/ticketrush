import { useEffect, useState } from "react";

import { dateLongue } from "./Catalogue";
import styles from "./EtatVente.module.css";

export type EtatVente =
  | { statut: "ouverte" }
  | { statut: "a_venir"; ouvertureLe: string }
  | { statut: "terminee" }
  | { statut: "inconnue" };

/**
 * État de la vente d'un événement, d'après l'ouverture fixée par l'organisateur (fin de D-014) :
 * ouverte entre l'ouverture et le début du spectacle, à venir avant, terminée après. Indicatif :
 * c'est la File d'attente qui décide de l'admission (ADR 008), et le stock reste vérifié par le
 * Cœur au blocage (ADR 003). « Ouverte » ne veut donc pas dire qu'il reste des places.
 */
export function etatVente(
  ouvertureVenteLe: string | null | undefined,
  debutLe: string,
  maintenant: Date,
): EtatVente {
  if (new Date(debutLe) <= maintenant) return { statut: "terminee" };
  if (!ouvertureVenteLe) return { statut: "inconnue" };
  if (new Date(ouvertureVenteLe) > maintenant) {
    return { statut: "a_venir", ouvertureLe: ouvertureVenteLe };
  }
  return { statut: "ouverte" };
}

/** L'heure courante, relue toutes les 30 s : l'indicateur bascule seul à l'ouverture. */
function useMaintenant(intervalleMs = 30_000): Date {
  const [maintenant, setMaintenant] = useState(() => new Date());
  useEffect(() => {
    const minuterie = setInterval(() => setMaintenant(new Date()), intervalleMs);
    return () => clearInterval(minuterie);
  }, [intervalleMs]);
  return maintenant;
}

/** Pastille « Vente ouverte » / « Vente fermée », avec la date d'ouverture si elle est à venir. */
export function IndicateurVente({
  ouvertureVenteLe,
  debutLe,
}: {
  ouvertureVenteLe: string | null | undefined;
  debutLe: string;
}) {
  const etat = etatVente(ouvertureVenteLe, debutLe, useMaintenant());
  const ouverte = etat.statut === "ouverte";
  const detail = {
    ouverte: null,
    a_venir: etat.statut === "a_venir" ? `ouverture le ${dateLongue(etat.ouvertureLe)}` : null,
    terminee: "événement passé",
    inconnue: "ouverture pas encore annoncée",
  }[etat.statut];
  return (
    <p className={styles.etat}>
      <span className={`${styles.pastille} ${ouverte ? styles.ouverte : styles.fermee}`}>
        {ouverte ? "Vente ouverte" : "Vente fermée"}
      </span>
      {detail && <span> — {detail}</span>}
    </p>
  );
}
