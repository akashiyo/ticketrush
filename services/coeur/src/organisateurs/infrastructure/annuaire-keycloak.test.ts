import { afterEach, describe, expect, it, vi } from "vitest";

import { AnnuaireIndisponible } from "../domaine/ports.js";
import { AnnuaireKeycloak } from "./annuaire-keycloak.js";

const URL_ADMIN = "http://keycloak/auth/admin/realms/ticketrush";

/** Un Keycloak simulé : un compte, le rôle organisateur-admin, et des pannes à la demande. */
function keycloakSimule(pannes = 0) {
  const compte = {
    id: "u1",
    username: "nina",
    attributes: { autre: ["x"] } as Record<string, string[]>,
  };
  const roles: string[] = [];
  const appels: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const chemin = url.replace(URL_ADMIN, "");
      appels.push(`${init.method} ${chemin}`);
      expect(new Headers(init.headers).get("authorization")).toBe("Bearer jeton-service");
      if (pannes > 0) {
        pannes--;
        return new Response("", { status: 503 });
      }
      if (init.method === "GET" && chemin === "/users/u1") return Response.json(compte);
      if (init.method === "PUT" && chemin === "/users/u1") {
        Object.assign(compte, JSON.parse(String(init.body)));
        return new Response(null, { status: 204 });
      }
      if (init.method === "GET" && chemin === "/roles/organisateur-admin") {
        return Response.json({ id: "role-1", name: "organisateur-admin" });
      }
      if (init.method === "POST" && chemin === "/users/u1/role-mappings/realm") {
        for (const r of JSON.parse(String(init.body)) as { name: string }[]) {
          if (!roles.includes(r.name)) roles.push(r.name);
        }
        return new Response(null, { status: 204 });
      }
      return new Response("", { status: 404 });
    }),
  );
  const annuaire = new AnnuaireKeycloak({
    urlAdmin: URL_ADMIN,
    jeton: async () => "jeton-service",
    attendre: async () => {},
  });
  return { annuaire, compte, roles, appels };
}

afterEach(() => vi.unstubAllGlobals());

describe("Annuaire Keycloak (API d'administration, ADR 024)", () => {
  it("fixe l'attribut sans perdre les autres, puis ajoute le rôle ; rejouable", async () => {
    const { annuaire, compte, roles, appels } = keycloakSimule();
    expect(await annuaire.organisationDe("u1")).toBeNull();
    await annuaire.rattacherCommeAdministrateur("u1", "org-1");
    expect(compte.attributes).toEqual({ autre: ["x"], organisation_id: ["org-1"] });
    expect(roles).toEqual(["organisateur-admin"]);
    expect(await annuaire.organisationDe("u1")).toBe("org-1");

    appels.length = 0;
    await annuaire.rattacherCommeAdministrateur("u1", "org-1");
    expect(appels).not.toContain("PUT /users/u1"); // attribut déjà fixé : pas de réécriture
    expect(roles).toEqual(["organisateur-admin"]);
  });

  it("réessaie une erreur 5xx, puis abandonne en AnnuaireIndisponible", async () => {
    const { annuaire } = keycloakSimule(2);
    expect(await annuaire.organisationDe("u1")).toBeNull(); // 2 pannes, 3e essai réussi
    const enPanne = keycloakSimule(10).annuaire;
    await expect(enPanne.organisationDe("u1")).rejects.toBeInstanceOf(AnnuaireIndisponible);
  });

  it("ne réessaie pas un refus définitif (4xx)", async () => {
    const { annuaire, appels } = keycloakSimule();
    await expect(annuaire.organisationDe("inconnu")).rejects.toBeInstanceOf(AnnuaireIndisponible);
    expect(appels).toEqual(["GET /users/inconnu"]);
  });
});
