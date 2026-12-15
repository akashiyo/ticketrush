import { createHash } from "node:crypto";

/**
 * Espace de noms des identifiants d'organisation (UUID fixe, propre à TicketRush). Le changer
 * changerait l'organisation calculée pour un compte : ne jamais le modifier.
 */
const ESPACE_ORGANISATIONS = "3b0f7c2e-5d1a-4e8b-9a6c-7f2d1e0b4c93";

/**
 * Identifiant d'organisation dérivé du compte qui la crée (UUID version 5, RFC 9562) : le même
 * compte obtient toujours le même identifiant. C'est ce qui rend l'inscription rejouable sans
 * organisation orpheline ni doublon (ADR 024, S-7).
 */
export function identifiantOrganisationPour(utilisateurId: string): string {
  const espace = Buffer.from(ESPACE_ORGANISATIONS.replace(/-/g, ""), "hex");
  const octets = createHash("sha1")
    .update(Buffer.concat([espace, Buffer.from(utilisateurId, "utf8")]))
    .digest()
    .subarray(0, 16);
  octets[6] = (octets[6]! & 0x0f) | 0x50; // version 5
  octets[8] = (octets[8]! & 0x3f) | 0x80; // variante RFC
  const hex = octets.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
