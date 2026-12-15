/* global window, document */
// Adapte la page de connexion à l'espace demandé par le site : « client » (acheteur) ou
// « organisateur ». Le site (apps/web, auth.tsx) note l'espace dans le sessionStorage avant de
// rediriger ici ; Keycloak est servi à la même adresse (localhost:8000/auth), donc le lit aussi.
// Sans indication, on considère un client. Purement visuel : les droits viennent des rôles, et
// un organisateur crée son organisation sur le site après son compte (ADR 024).
(function () {
  var CLE = "ticketrush.espace";
  var espace = "client";
  try {
    if (window.sessionStorage.getItem(CLE) === "organisateur") espace = "organisateur";
  } catch {
    /* stockage indisponible : espace client par défaut */
  }
  document.documentElement.setAttribute("data-espace", espace);

  var TEXTES = {
    client: {
      connexion: "Accès à votre espace client",
      aideConnexion: "Rejoignez les files d'attente, réservez vos places et retrouvez vos billets.",
      pasDeCompte: "Pas encore de compte ?",
      lienInscription: "Créer un compte client",
      inscription: "Créer votre compte client",
      aideInscription: "Quelques informations, et vous pourrez acheter vos billets.",
      etape: null,
      bascule: "Vous êtes organisateur d'événements ?",
      lienBascule: "Accéder à l'espace organisateur",
    },
    organisateur: {
      connexion: "Accès à votre espace organisateur",
      aideConnexion: "Gérez vos événements et vos tarifs, suivez vos ventes en direct.",
      pasDeCompte: "Pas encore d'espace organisateur ?",
      lienInscription: "Créer un compte organisateur",
      inscription: "Créer votre compte organisateur",
      aideInscription:
        "Vos identifiants d'abord. Vous créerez ensuite votre organisation sur TicketRush, et vous en serez l'administrateur.",
      etape: "Étape 1 sur 2",
      bascule: "Vous souhaitez acheter des billets ?",
      lienBascule: "Accéder à l'espace client",
    },
  };

  /** Titre de la carte, avec une étape au-dessus et une aide en dessous. */
  function titrer(titre, aide, etape) {
    var h1 = document.getElementById("kc-page-title");
    if (!h1) return;
    h1.textContent = titre;
    if (etape) {
      var e = document.createElement("p");
      e.className = "tr-etape";
      e.textContent = etape;
      h1.insertAdjacentElement("beforebegin", e);
    }
    var p = document.createElement("p");
    p.className = "tr-aide";
    p.textContent = aide;
    h1.insertAdjacentElement("afterend", p);
  }

  /** Lien qui change d'espace sur place, en gardant le même parcours de connexion. */
  function bascule(textes, apres) {
    if (!apres) return;
    var bloc = document.createElement("p");
    bloc.className = "tr-bascule";
    bloc.appendChild(document.createTextNode(textes.bascule + " "));
    var lien = document.createElement("a");
    lien.href = "#";
    lien.textContent = textes.lienBascule;
    lien.addEventListener("click", function (evenement) {
      evenement.preventDefault();
      try {
        window.sessionStorage.setItem(CLE, espace === "client" ? "organisateur" : "client");
      } catch {
        /* ignoré */
      }
      window.location.reload();
    });
    bloc.appendChild(lien);
    apres.insertAdjacentElement("afterend", bloc);
  }

  document.addEventListener("DOMContentLoaded", function () {
    var page = document.body.getAttribute("data-page-id");
    var textes = TEXTES[espace];

    // Retour au site, en haut de page.
    var entete = document.getElementById("kc-header");
    if (entete) {
      var retour = document.createElement("a");
      retour.href = "/";
      retour.className = "tr-retour";
      retour.textContent = "← Retour au site";
      entete.insertBefore(retour, entete.firstChild);
    }

    // Convention des formulaires du site : tout est obligatoire sauf « (facultatif) ». On retire
    // donc la mention « * Champs requis » (les astérisques sont masqués par la feuille de style).
    document.querySelectorAll(".pf-v5-c-form__label-required").forEach(function (marque) {
      var parent = marque.parentElement;
      if (parent && /requis/i.test(parent.textContent || "")) parent.style.display = "none";
    });

    if (page === "login-login") {
      titrer(textes.connexion, textes.aideConnexion, null);
      bascule(textes, document.getElementById("kc-form"));
      var inscription = document.querySelector("#kc-registration span");
      var lien = inscription && inscription.querySelector("a");
      if (inscription && lien) {
        lien.textContent = textes.lienInscription;
        inscription.firstChild.textContent = textes.pasDeCompte + " ";
      }
    }

    if (page === "login-register") {
      titrer(textes.inscription, textes.aideInscription, textes.etape);
    }
  });
})();
