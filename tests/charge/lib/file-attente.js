// Partie P2 du test de charge : entrer dans la file et suivre sa position (ADR 008, 009, 011).
//
// Chaque acheteur a son propre compte (jeton pré-généré par identite-de-test/generer.mjs) : une
// position par compte (ADR 008). Ce fichier fournit les requêtes unitaires (entrer, consulter sa
// position) ; c'est mise-en-vente.js qui les enchaîne pour chaque acheteur, au rythme fixé par le
// serveur (ADR 009), sans bloquer un acheteur virtuel k6 pendant toute l'attente.
// ALTCHA est désactivé par docker-compose.charge.yml (dette D-010).
//
// Variables : BASE_FILE (par défaut Traefik, http://localhost:8000/api/file : la surcouche de charge
// lance plusieurs instances de la File derrière lui, sans port direct ; voir README), DEBIT
// (acheteurs admis par seconde, 200 par défaut, ADR 008), ATTENTE_MAX_SEC (abandon au-delà, 600).

/* global __ENV, open */

import { check } from "k6";
import { SharedArray } from "k6/data";
import http from "k6/http";
import { Counter, Trend } from "k6/metrics";

const BASE_FILE = __ENV.BASE_FILE || "http://localhost:8000/api/file";
const DEBIT = Number(__ENV.DEBIT || 200);
const ATTENTE_MAX_SEC = Number(__ENV.ATTENTE_MAX_SEC || 600);
const FICHIER_JETONS = "../identite-de-test/sortie/jetons.json";

const acheteurs = new SharedArray(
  "jetons des acheteurs",
  () => JSON.parse(open(FICHIER_JETONS)).acheteurs,
);
const organisateur = new SharedArray("jeton de l'organisateur", () => [
  JSON.parse(open(FICHIER_JETONS)).organisateur,
])[0];

export const acheteursAdmis = new Counter("acheteurs_admis");
export const acheteursNonAdmis = new Counter("acheteurs_non_admis");
export const attenteAdmission = new Trend("attente_admission", true);

const entetes = (jeton) => ({
  Authorization: `Bearer ${jeton}`,
  "Content-Type": "application/json",
});

/**
 * Ouvre la vente dans la File, maintenant, au débit DEBIT (à appeler dans setup()).
 * La File ouvre déjà la vente d'elle-même (EvenementPublie) ; ce réglage fixe l'ouverture et le débit
 * du test. Le jeton d'organisateur porte l'organisation de la vente (S-3).
 */
export function configurerVente(evenementId) {
  const reponse = http.put(
    `${BASE_FILE}/files/${evenementId}/vente`,
    JSON.stringify({ ouvertureLe: new Date().toISOString(), debitParSeconde: DEBIT }),
    { headers: entetes(organisateur), tags: { nom: "configuration" } },
  );
  if (reponse.status !== 204) {
    throw new Error(`Vente non configurée dans la File (${reponse.status}) : ${reponse.body}`);
  }
}

/** Jeton d'un acheteur, pour lire le plan de salle dans setup(). */
export function jetonPourSetup() {
  return acheteurs[0];
}

/** Nombre de comptes d'acheteurs générés (un acheteur = un compte, une position). */
export function nombreDeComptes() {
  return acheteurs.length;
}

/** Jeton Keycloak de l'acheteur n° `numero` (de 0 à nombreDeComptes() - 1). */
export function jetonAcheteur(numero) {
  return acheteurs[numero];
}

/**
 * Lit l'état renvoyé par la File : { statut: "en_attente", prochainAppelDansSec, … },
 * { statut: "admis", jetonAcces }, { statut: "absent" }, ou null si la requête a échoué.
 */
function etatDe(reponse, verification) {
  check(reponse, { [verification]: (r) => r.status === 200 });
  return reponse.status === 200 ? reponse.json() : null;
}

/** L'acheteur entre dans la file (une requête, sans attendre). */
export function entrer(evenementId, jeton) {
  const reponse = http.post(`${BASE_FILE}/files/${evenementId}/entrer`, "{}", {
    headers: entetes(jeton),
    tags: { nom: "entree" },
  });
  return etatDe(reponse, "entrée : 200");
}

/** L'acheteur consulte sa position (une requête, sans attendre). */
export function consulterPosition(evenementId, jeton) {
  const reponse = http.get(`${BASE_FILE}/files/${evenementId}/position`, {
    headers: entetes(jeton),
    tags: { nom: "position" },
  });
  return etatDe(reponse, "position : 200");
}

/** Durée maximale d'attente d'un acheteur avant abandon, en millisecondes. */
export const ATTENTE_MAX_MS = ATTENTE_MAX_SEC * 1000;
