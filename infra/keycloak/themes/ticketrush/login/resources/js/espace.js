/* global window, document */
// Adapte la page de connexion à l'espace demandé par le site : « client » (acheteur) ou
// « organisateur ». Le site (apps/web, auth.tsx) note l'espace dans le sessionStorage avant de
// rediriger ici ; Keycloak est servi à la même adresse (localhost:8000/auth), donc le lit aussi.
// Sans indication, on considère un client. Purement visuel : les droits viennent des rôles.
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
      titre: "Accès à votre espace client",
      aide: "Rejoignez les files d'attente, réservez vos places et retrouvez vos billets.",
      bascule: "Vous êtes organisateur d'événements ?",
      lien: "Accéder à l'espace organisateur",
    },
    organisateur: {
      titre: "Accès à votre espace organisateur",
      aide: "Gérez vos événements et vos tarifs, suivez vos ventes en direct. Les comptes organisateurs sont fournis par TicketRush.",
      bascule: "Vous souhaitez acheter des billets ?",
      lien: "Accéder à l'espace client",
    },
  };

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

    if (page !== "login-login") return;

    var titre = document.getElementById("kc-page-title");
    if (titre) {
      titre.textContent = textes.titre;
      var aide = document.createElement("p");
      aide.className = "tr-aide";
      aide.textContent = textes.aide;
      titre.insertAdjacentElement("afterend", aide);
    }

    // Changer d'espace sans repasser par le site : on garde le même parcours de connexion.
    var formulaire = document.getElementById("kc-form");
    if (formulaire) {
      var bloc = document.createElement("p");
      bloc.className = "tr-bascule";
      bloc.appendChild(document.createTextNode(textes.bascule + " "));
      var lien = document.createElement("a");
      lien.href = "#";
      lien.textContent = textes.lien;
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
      formulaire.insertAdjacentElement("afterend", bloc);
    }
  });
})();
