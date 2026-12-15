import { describe, expect, it, vi } from "vitest";

import { RegleNonRespectee } from "../domaine/evenement.js";
import { DejaOrganisateur } from "../domaine/organisation.js";
import {
  type AnnuaireComptes,
  AnnuaireIndisponible,
  type DepotEvenements,
} from "../domaine/ports.js";
import { InscriptionOrganisateurs } from "./inscription-organisateurs.js";

const idPour = (utilisateurId: string) => `org-de-${utilisateurId}`;

/** Une base et un annuaire en mémoire, idempotents comme les vrais. */
function preparer(options: { annuaireEnPanne?: number } = {}) {
  const organisations = new Map<string, string>();
  const comptes = new Map<string, { organisationId: string | null; roles: Set<string> }>();
  let pannes = options.annuaireEnPanne ?? 0;
  const depot = {
    creerOrganisation: vi.fn(async (_createur: string, o: { id: string; nom: string }) => {
      if (!organisations.has(o.id)) organisations.set(o.id, o.nom);
    }),
  } as unknown as DepotEvenements;
  const compte = (id: string) => {
    if (!comptes.has(id)) comptes.set(id, { organisationId: null, roles: new Set(["acheteur"]) });
    return comptes.get(id)!;
  };
  const annuaire: AnnuaireComptes = {
    organisationDe: vi.fn(async (id) => compte(id).organisationId),
    rattacherCommeAdministrateur: vi.fn(async (id, organisationId) => {
      if (pannes > 0) {
        pannes--;
        throw new AnnuaireIndisponible("délai dépassé");
      }
      compte(id).organisationId = organisationId;
      compte(id).roles.add("organisateur-admin");
    }),
  };
  return {
    cas: new InscriptionOrganisateurs(depot, annuaire, idPour),
    organisations,
    compte,
  };
}

describe("Inscription d'un organisateur (ADR 024, S-7)", () => {
  it("crée SON organisation et le rend administrateur", async () => {
    const { cas, organisations, compte } = preparer();
    const resultat = await cas.inscrire(
      { utilisateurId: "u1", organisationId: null },
      "  Les   Nuits  du Port ",
    );
    expect(resultat).toEqual({ id: "org-de-u1", nom: "Les Nuits du Port" });
    expect(organisations.get("org-de-u1")).toBe("Les Nuits du Port");
    expect(compte("u1")).toMatchObject({ organisationId: "org-de-u1" });
    expect(compte("u1").roles.has("organisateur-admin")).toBe(true);
  });

  it("refuse un compte déjà organisateur (jeton ou annuaire), sans rien écrire", async () => {
    const { cas, organisations, compte } = preparer();
    await expect(
      cas.inscrire({ utilisateurId: "u1", organisationId: "org-alpha" }, "Autre"),
    ).rejects.toBeInstanceOf(DejaOrganisateur);
    // Jeton en retard, mais l'annuaire le rattache déjà à une AUTRE organisation.
    compte("u2").organisationId = "org-alpha";
    await expect(
      cas.inscrire({ utilisateurId: "u2", organisationId: null }, "Autre"),
    ).rejects.toBeInstanceOf(DejaOrganisateur);
    expect(organisations.size).toBe(0);
  });

  it("refuse un nom trop court ou trop long", async () => {
    const { cas } = preparer();
    await expect(
      cas.inscrire({ utilisateurId: "u1", organisationId: null }, " x "),
    ).rejects.toBeInstanceOf(RegleNonRespectee);
    await expect(
      cas.inscrire({ utilisateurId: "u1", organisationId: null }, "x".repeat(101)),
    ).rejects.toBeInstanceOf(RegleNonRespectee);
  });

  it("annuaire en panne : 503, puis la reprise retrouve la même organisation (0 orpheline)", async () => {
    const { cas, organisations, compte } = preparer({ annuaireEnPanne: 1 });
    const demande = { utilisateurId: "u1", organisationId: null };
    await expect(cas.inscrire(demande, "Les Nuits du Port")).rejects.toBeInstanceOf(
      AnnuaireIndisponible,
    );
    await cas.inscrire(demande, "Les Nuits du Port");
    // Rejouée encore une fois (double clic, jeton pas encore renouvelé) : toujours une seule.
    await cas.inscrire(demande, "Les Nuits du Port");
    expect([...organisations.keys()]).toEqual(["org-de-u1"]);
    expect(compte("u1").organisationId).toBe("org-de-u1");
  });
});
