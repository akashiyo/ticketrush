import { describe, expect, it } from "vitest";

import { identifiantOrganisationPour } from "./identifiant-organisation.js";

describe("Identifiant d'organisation dérivé du compte (UUID v5)", () => {
  it("est stable pour un compte, différent d'un compte à l'autre, au format UUID v5", () => {
    const a = identifiantOrganisationPour("3f1d0c9a-0000-4000-8000-000000000001");
    expect(identifiantOrganisationPour("3f1d0c9a-0000-4000-8000-000000000001")).toBe(a);
    expect(identifiantOrganisationPour("3f1d0c9a-0000-4000-8000-000000000002")).not.toBe(a);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
