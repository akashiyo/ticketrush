// Fonction de fitness « routes de secours » (dette D-030, ADR 013, 018).
//
// Chaque route Traefik déclarée par étiquette Docker doit avoir sa jumelle dans
// infra/traefik/secours.yml : même règle, priorité juste inférieure, réponse 503. Sinon, quand le
// conteneur s'arrête, ses requêtes tombent sur une route plus générale (404 ou page HTML) et la
// panne échappe aux SLO. Seule exception : la route `web`, qui attrape tout le reste.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const RACINE = join(import.meta.dirname, "..", "..", "..");
const SANS_SECOURS = new Set(["web"]);

interface Route {
  rule: string;
  priority: number;
  service: string;
}

function routesDocker(): Map<string, Route> {
  const compose = parse(readFileSync(join(RACINE, "docker-compose.yml"), "utf8")) as {
    services: Record<string, { labels?: Record<string, string> }>;
  };
  const routes = new Map<string, Partial<Route>>();
  for (const service of Object.values(compose.services)) {
    for (const [cle, valeur] of Object.entries(service.labels ?? {})) {
      const m = /^traefik\.http\.routers\.([^.]+)\.(rule|priority|service)$/.exec(cle);
      if (!m) continue;
      const route = routes.get(m[1]!) ?? {};
      // « $$ » échappe « $ » dans le Compose ; Traefik reçoit « $ ».
      if (m[2] === "rule") route.rule = String(valeur).replaceAll("$$", "$");
      if (m[2] === "priority") route.priority = Number(valeur);
      if (m[2] === "service") route.service = String(valeur);
      routes.set(m[1]!, route);
    }
  }
  return routes as Map<string, Route>;
}

function routesSecours(): Record<string, Route> {
  const fichier = parse(readFileSync(join(RACINE, "infra", "traefik", "secours.yml"), "utf8")) as {
    http: { routers: Record<string, Route> };
  };
  return fichier.http.routers;
}

describe("routes de secours de Traefik (D-030)", () => {
  const docker = routesDocker();
  const secours = routesSecours();

  it("trouve les routes du Compose", () => {
    expect(docker.size).toBeGreaterThan(5);
  });

  for (const [nom, route] of docker) {
    if (SANS_SECOURS.has(nom)) continue;
    it(`la route « ${nom} » a sa jumelle « ${nom}-secours »`, () => {
      const jumelle = secours[`${nom}-secours`];
      expect(jumelle, `ajouter ${nom}-secours dans infra/traefik/secours.yml`).toBeDefined();
      expect(jumelle!.rule).toBe(route.rule);
      expect(jumelle!.priority).toBe(route.priority - 1);
      expect(jumelle!.service).toBe("indisponible");
    });
  }

  it("aucune route de secours orpheline", () => {
    const orphelines = Object.keys(secours).filter(
      (nom) => !docker.has(nom.replace(/-secours$/, "")),
    );
    expect(orphelines).toEqual([]);
  });
});
