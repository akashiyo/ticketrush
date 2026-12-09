import { describe, expect, it, vi } from "vitest";

import {
  type Admission,
  AdmissionRefusee,
  type Blocage,
  DUREE_BLOCAGE_SEC,
  PlaceIndisponible,
  VerificationIndisponible,
} from "../domaine/blocage.js";
import type {
  DepotSieges,
  RegistreJetonsConsommes,
  VerificateurAdmission,
} from "../domaine/ports.js";
import { BloquerPlace } from "./bloquer-place.js";

const admission: Admission = {
  acheteurId: "acheteur-1",
  evenementId: "evt-1",
  jti: "jti-1",
  expireLe: new Date("2026-12-01T10:10:00Z"),
};

const blocage: Blocage = {
  reservationId: "res-1",
  evenementId: "evt-1",
  organisationId: "org-1",
  siegeId: "siege-1",
  categorieId: "cat-1",
  bloqueJusqua: new Date("2026-12-01T10:15:00Z"),
};

/** Registre en mémoire : même règle que Redis (SET NX), pour vérifier le rejeu. */
function registreEnMemoire(): RegistreJetonsConsommes & { consommes: Set<string> } {
  const consommes = new Set<string>();
  return {
    consommes,
    consommer: vi.fn(async (jti: string) => {
      if (consommes.has(jti)) return false;
      consommes.add(jti);
      return true;
    }),
    rendre: vi.fn(async (jti: string) => {
      consommes.delete(jti);
    }),
  };
}

function preparer(
  options: {
    blocage?: Blocage | null;
    admission?: Admission;
    registre?: RegistreJetonsConsommes & { consommes?: Set<string> };
    erreurDepot?: Error;
  } = {},
) {
  const verificateur: VerificateurAdmission = {
    verifier: vi.fn(async () => options.admission ?? admission),
  };
  const depot: DepotSieges = {
    bloquer: vi.fn(async () => {
      if (options.erreurDepot) throw options.erreurDepot;
      return options.blocage === undefined ? blocage : options.blocage;
    }),
  };
  const registre = options.registre ?? registreEnMemoire();
  return { depot, registre, cas: new BloquerPlace(verificateur, registre, depot, () => "res-1") };
}

const demande = { type: "siege", evenementId: "evt-1", siegeId: "siege-1" } as const;
const commande = { acheteurId: "acheteur-1", jetonAcces: "jeton", demande };

describe("BloquerPlace", () => {
  it("bloque la place pour 10 minutes quand le jeton est valide", async () => {
    const { cas, depot, registre } = preparer();

    const resultat = await cas.executer(commande);

    expect(resultat).toEqual(blocage);
    expect(depot.bloquer).toHaveBeenCalledWith(
      demande,
      { reservationId: "res-1", acheteurId: "acheteur-1" },
      DUREE_BLOCAGE_SEC,
    );
    expect(registre.consommer).toHaveBeenCalledWith("jti-1", admission.expireLe);
  });

  it("refuse un jeton émis pour un autre acheteur, sans toucher au stock (S-2)", async () => {
    const { cas, depot, registre } = preparer();

    await expect(cas.executer({ ...commande, acheteurId: "acheteur-2" })).rejects.toBeInstanceOf(
      AdmissionRefusee,
    );
    expect(depot.bloquer).not.toHaveBeenCalled();
    expect(registre.consommer).not.toHaveBeenCalled();
  });

  it("refuse un jeton émis pour une autre vente (S-2)", async () => {
    const { cas, depot } = preparer({ admission: { ...admission, evenementId: "evt-2" } });

    await expect(cas.executer(commande)).rejects.toBeInstanceOf(AdmissionRefusee);
    expect(depot.bloquer).not.toHaveBeenCalled();
  });

  it("répond « place déjà prise » quand le dépôt ne bloque rien (C-1)", async () => {
    const { cas } = preparer({ blocage: null });

    await expect(cas.executer(commande)).rejects.toBeInstanceOf(PlaceIndisponible);
  });

  it("refuse le rejeu d'un jeton qui a déjà servi à un blocage réussi (S-2)", async () => {
    const { cas, depot } = preparer();
    await cas.executer(commande);

    await expect(cas.executer(commande)).rejects.toThrow("déjà utilisé");
    expect(depot.bloquer).toHaveBeenCalledTimes(1);
  });

  it("rend le jeton quand la place est prise : l'acheteur peut en tenter une autre", async () => {
    const registre = registreEnMemoire();
    const { cas } = preparer({ blocage: null, registre });

    await expect(cas.executer(commande)).rejects.toBeInstanceOf(PlaceIndisponible);

    expect(registre.rendre).toHaveBeenCalledWith("jti-1");
    expect(registre.consommes.has("jti-1")).toBe(false);
  });

  it("rend le jeton si la base échoue, puis laisse passer l'erreur", async () => {
    const registre = registreEnMemoire();
    const { cas } = preparer({ erreurDepot: new Error("base indisponible"), registre });

    await expect(cas.executer(commande)).rejects.toThrow("base indisponible");
    expect(registre.consommes.has("jti-1")).toBe(false);
  });

  it("refuse par sécurité si le registre est indisponible, sans toucher au stock", async () => {
    const registre: RegistreJetonsConsommes = {
      consommer: vi.fn(async () => {
        throw new Error("Redis indisponible");
      }),
      rendre: vi.fn(async () => undefined),
    };
    const { cas, depot } = preparer({ registre });

    await expect(cas.executer(commande)).rejects.toBeInstanceOf(VerificationIndisponible);
    expect(depot.bloquer).not.toHaveBeenCalled();
  });
});
