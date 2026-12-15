// Mise en vente sous charge (scénarios C-1, P-1, P-2) : 50 000 acheteurs, 5 000 places.
//
//   k6 run tests/charge/mise-en-vente.js
//   puis : tests/charge/verifier-survente.sh   (ou tout en une fois : tests/charge/lancer.sh)
//
// Chaque acheteur entre dans la file (P2), puis réserve et paie (P1). La preuve de zéro survente
// n'est pas dans k6 : ce sont les requêtes SQL de controle-survente.sql, sur la base.
//
// Un acheteur n'est PAS un acheteur virtuel k6. Un acheteur passe l'essentiel de son temps à
// attendre dans la file (jusqu'à plusieurs minutes à 50 000) : le garder dans un acheteur virtuel
// endormi coûtait un moteur JavaScript par personne en attente, et la mémoire de k6 saturait dès
// 10 000 acheteurs. Ici, un nombre fixe d'acheteurs virtuels (VUS) se partage les acheteurs : chacun
// en gère plusieurs, comme un ordonnanceur, et fait pour chacun la prochaine action à son heure
// (entrer à son heure d'arrivée, puis consulter sa position au rythme fixé par le serveur, puis
// réserver et payer). Vu du serveur, rien ne change : mêmes requêtes, mêmes rythmes, un compte par
// acheteur. La mesure `retard_ordonnanceur` dit si les acheteurs virtuels suivent : s'il grandit,
// augmenter VUS. Quand la File annonce la vente complète, les acheteurs encore en attente repartent
// (`acheteurs_vente_complete`), comme devant « complet » : le test finit peu après la dernière vente.
//
// Variables : ACHETEURS (50000), VUS (acheteurs virtuels k6, min(ACHETEURS, 2000) par défaut),
// EVENEMENT (vente de démo), BASE_COEUR (accès direct au Cœur par défaut ; voir README pour passer
// par Traefik), DUREE_ARRIVEES_SEC (60).

/* global __ENV */

import { sleep } from "k6";
import exec from "k6/execution";
import { Counter, Trend } from "k6/metrics";

import {
  acheteursAdmis,
  acheteursNonAdmis,
  ATTENTE_MAX_MS,
  attenteAdmission,
  configurerVente,
  consulterPosition,
  entrer,
  jetonAcheteur,
  jetonPourSetup,
  nombreDeComptes,
} from "./lib/file-attente.js";
import { lirePlan, reserverEtPayer } from "./lib/reservation.js";

const ACHETEURS = Number(__ENV.ACHETEURS || 50000);
const VUS = Math.min(ACHETEURS, Number(__ENV.VUS || 2000));
const EVENEMENT = __ENV.EVENEMENT || "7e1d5c2a-3b4f-4c6d-8e9f-0a1b2c3d4e50";
const BASE_COEUR = __ENV.BASE_COEUR || "http://localhost:3002";
// P-1 : les acheteurs arrivent dans la première minute de l'ouverture, à débit constant.
const DUREE_ARRIVEES_MS = Number(__ENV.DUREE_ARRIVEES_SEC || 60) * 1000;
// Délai avant la première arrivée, pour que tous les acheteurs virtuels soient prêts.
const DEPART_DANS_MS = 3000;

/** Écart entre l'heure prévue d'une action et l'heure où elle est faite (saturation de k6). */
const retardOrdonnanceur = new Trend("retard_ordonnanceur", true);
/** Acheteurs partis parce que la File annonce la vente complète (comme devant « complet »). */
const acheteursVenteComplete = new Counter("acheteurs_vente_complete");

export const options = {
  scenarios: {
    ouverture: {
      // VUS acheteurs virtuels, chacun fait une seule itération : gérer ses acheteurs jusqu'au bout.
      executor: "per-vu-iterations",
      vus: VUS,
      iterations: 1,
      // Arrivées, plus l'attente maximale du dernier arrivé, plus une marge pour réserver et payer.
      maxDuration: `${Math.ceil((DEPART_DANS_MS + DUREE_ARRIVEES_MS + ATTENTE_MAX_MS) / 1000) + 300}s`,
    },
  },
  thresholds: {
    // P-1 et P-5 (partie P2) : entrée et suivi de position en moins de 2 s pour 99 %, sans erreur.
    "http_req_duration{nom:entree}": ["p(99)<2000"],
    "http_req_duration{nom:position}": ["p(99)<2000"],
    "http_req_failed{nom:entree}": ["rate<0.001"],
    "http_req_failed{nom:position}": ["rate<0.001"],
    // La File admet bien les acheteurs : un test sans admission ne prouverait rien.
    acheteurs_admis: ["count>0"],
    // P-2 : un blocage reçoit sa réponse (obtenu ou déjà pris) en moins de 500 ms pour 99 %.
    "http_req_duration{nom:blocage}": ["p(99)<500"],
    // D-3 : aucune erreur serveur sur le parcours d'achat (99,9 %).
    "http_req_failed{nom:blocage}": ["rate<0.001"],
    "http_req_failed{nom:paiement}": ["rate<0.001"],
    // Pas plus de billets que de places : vérifié pour de bon par controle-survente.sql.
    billets_emis: ["count<=5000"],
  },
};

export function setup() {
  if (nombreDeComptes() < ACHETEURS) {
    throw new Error(
      `${ACHETEURS} acheteurs demandés, mais seulement ${nombreDeComptes()} comptes générés : ` +
        `node tests/charge/identite-de-test/generer.mjs ${ACHETEURS}`,
    );
  }
  configurerVente(EVENEMENT);
  return {
    plan: lirePlan(BASE_COEUR, jetonPourSetup(), EVENEMENT),
    // Heure commune à tous les acheteurs virtuels : le planning des arrivées est global.
    departLe: Date.now() + DEPART_DANS_MS,
  };
}

/**
 * Les acheteurs de cet acheteur virtuel : les numéros n tels que n modulo VUS = son rang. Ainsi
 * les arrivées restent uniformes sur la durée, quel que soit le nombre d'acheteurs virtuels.
 */
function mesAcheteurs(departLe) {
  const rang = exec.vu.idInTest - 1;
  const intervalle = DUREE_ARRIVEES_MS / ACHETEURS;
  const liste = [];
  for (let n = rang; n < ACHETEURS; n += VUS) {
    liste.push({
      jeton: jetonAcheteur(n),
      // Prochaine action : d'abord l'arrivée, puis la prochaine consultation de position.
      prochaineActionLe: departLe + n * intervalle,
      entre: false,
      entreLe: 0,
    });
  }
  return liste;
}

/** Le prochain acheteur à servir : celui dont l'action est la plus ancienne. */
function prochain(liste) {
  let choisi = null;
  for (const a of liste) {
    if (!choisi || a.prochaineActionLe < choisi.prochaineActionLe) choisi = a;
  }
  return choisi;
}

export default function ({ plan, departLe }) {
  const enCours = mesAcheteurs(departLe);

  while (enCours.length > 0) {
    const acheteur = prochain(enCours);
    const attente = acheteur.prochaineActionLe - Date.now();
    if (attente > 0) sleep(attente / 1000);
    retardOrdonnanceur.add(Math.max(0, Date.now() - acheteur.prochaineActionLe));

    let etat;
    if (!acheteur.entre) {
      acheteur.entre = true;
      acheteur.entreLe = Date.now();
      etat = entrer(EVENEMENT, acheteur.jeton);
    } else {
      etat = consulterPosition(EVENEMENT, acheteur.jeton);
    }

    const attenteTotale = Date.now() - acheteur.entreLe;
    // Plus de place : la File suspend les admissions (ADR 008). L'acheteur repart, au lieu
    // d'attendre jusqu'à ATTENTE_MAX_SEC. Ce n'est pas une erreur.
    if (etat && etat.statut === "en_attente" && etat.venteComplete) {
      enCours.splice(enCours.indexOf(acheteur), 1);
      acheteursVenteComplete.add(1);
      continue;
    }
    if (etat && etat.statut === "en_attente" && attenteTotale < ATTENTE_MAX_MS) {
      // Le serveur fixe le rythme des consultations (ADR 009).
      acheteur.prochaineActionLe = Date.now() + etat.prochainAppelDansSec * 1000;
      continue;
    }

    // L'acheteur sort de la liste : admis, en erreur, absent ou lassé d'attendre.
    enCours.splice(enCours.indexOf(acheteur), 1);
    if (!etat || etat.statut !== "admis") {
      acheteursNonAdmis.add(1);
      continue;
    }
    acheteursAdmis.add(1);
    attenteAdmission.add(attenteTotale);
    reserverEtPayer({
      baseCoeur: BASE_COEUR,
      evenementId: EVENEMENT,
      plan,
      jetonKeycloak: acheteur.jeton,
      jetonAcces: etat.jetonAcces,
    });
  }
}
