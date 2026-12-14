import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { lireConfig } from "./config.js";

describe("secrets de la File (D-015)", () => {
  it("les lit dans des fichiers (secrets Docker), sinon dans les variables", () => {
    const dossier = mkdtempSync(join(tmpdir(), "file-secrets-"));
    writeFileSync(join(dossier, "altcha"), "secret-fichier\n");
    writeFileSync(
      join(dossier, "cle"),
      "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n",
    );

    const depuisFichiers = lireConfig({
      ALTCHA_SECRET_FICHIER: join(dossier, "altcha"),
      JETON_CLE_PRIVEE_PEM_FICHIER: join(dossier, "cle"),
    });
    expect(depuisFichiers.altchaSecret).toBe("secret-fichier");
    expect(depuisFichiers.jetonClePriveePem).toContain("\nabc\n");

    const depuisVariables = lireConfig({ ALTCHA_SECRET: "s", JETON_CLE_PRIVEE_PEM: "a\\nb" });
    expect(depuisVariables.altchaSecret).toBe("s");
    expect(depuisVariables.jetonClePriveePem).toBe("a\nb");
    expect(lireConfig({}).altchaSecret).toBeUndefined();
  });
});
