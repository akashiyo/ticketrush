import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";

import { useAuth } from "../../auth/auth";
import { ChangerDeCompte } from "../../auth/ReserveAuxOrganisateurs";
import { ErreurApi } from "../../commun/api-file";
import { useApiOrganisateur } from "./api-organisateur";

function messageErreur(erreur: Error): string {
  if (erreur instanceof ErreurApi && erreur.statut === 422) return erreur.message;
  if (erreur instanceof ErreurApi && erreur.statut === 409) {
    return "Ce compte est déjà rattaché à une organisation. Reconnectez-vous pour y accéder.";
  }
  return "La création n'a pas abouti. Réessayez dans un instant : rien n'est perdu.";
}

/**
 * Étape 2 de l'inscription d'un organisateur (ADR 024) : le compte existe (étape 1, page de
 * connexion), il crée maintenant son organisation et en devient administrateur. Le jeton est
 * ensuite renouvelé pour porter le rôle et l'organisation.
 */
export function InscriptionOrganisateur() {
  const api = useApiOrganisateur();
  const { rafraichirSession } = useAuth();
  const [nom, setNom] = useState("");
  const inscription = useMutation({
    mutationFn: async (nomOrganisation: string) => {
      await api.inscrire(nomOrganisation);
      await rafraichirSession();
    },
  });

  const envoyer = (e: FormEvent) => {
    e.preventDefault();
    inscription.mutate(nom);
  };

  return (
    <div className="encart">
      <p className="etape">Étape 2 sur 2</p>
      <h2>Créez votre espace organisateur</h2>
      <p>
        Votre compte est prêt. Donnez un nom à votre organisation : vous en serez l'administrateur,
        et vous pourrez créer vos événements, fixer vos tarifs et suivre vos ventes.
      </p>
      <form
        onSubmit={envoyer}
        aria-labelledby="titre-inscription"
        className="formulaire-carte formulaire-etroit"
      >
        <h3 id="titre-inscription" className="visuellement-cache">
          Votre organisation
        </h3>
        {inscription.isError && <p role="alert">{messageErreur(inscription.error)}</p>}
        <div className="champ">
          <label htmlFor="nom-organisation">Nom de votre organisation</label>
          <input
            id="nom-organisation"
            value={nom}
            onChange={(e) => setNom(e.target.value)}
            minLength={2}
            maxLength={100}
            required
            autoComplete="organization"
          />
          <span className="aide">
            Le nom affiché à votre équipe, par exemple « Les Nuits du Port ».
          </span>
        </div>
        <p className="actions">
          <button type="submit" disabled={inscription.isPending}>
            {inscription.isPending ? "Création…" : "Créer mon organisation"}
          </button>
        </p>
      </form>
      <p className="remarque">
        Vous avez déjà un compte organisateur ? <ChangerDeCompte />
      </p>
    </div>
  );
}
