// Identité de test du test de charge (ADR 010, 021) : jetons pré-générés, hors du chemin critique.
//
//   node tests/charge/identite-de-test/generer.mjs [nombreAcheteurs]   (défaut : ACHETEURS ou 2000)
//
// Le test de charge simule des milliers d'acheteurs distincts : chacun doit avoir son propre
// compte (une position par compte, ADR 008). Créer et connecter des milliers de comptes Keycloak
// avant chaque test serait lent et sans rapport avec ce qu'on mesure, puisqu'au pic Keycloak
// n'est pas appelé (ADR 010) : les services vérifient seulement la signature des jetons.
//
// Ce script crée donc une paire de clés ES256, publie la clé publique (sortie/jwks.json, servie
// par le conteneur identite-de-test de docker-compose.charge.yml) et signe un jeton par acheteur,
// au format des jetons Keycloak (sub, realm_access.roles, aud, iss). Valeurs de TEST uniquement :
// ce fichier Compose n'est jamais utilisé hors du test de charge.
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const nombre = Number(process.argv[2] ?? process.env.ACHETEURS ?? 2000);
const EMETTEUR = process.env.EMETTEUR_TEST ?? "http://identite-de-test/charge";
const AUDIENCE = "ticketrush-api";
const DUREE_SEC = 3 * 3600;
const sortie = join(dirname(fileURLToPath(import.meta.url)), "sortie");

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const kid = "identite-de-test";
const base64url = (valeur) => Buffer.from(valeur).toString("base64url");

function signer(contenu) {
  const entete = base64url(JSON.stringify({ alg: "ES256", typ: "JWT", kid }));
  const charge = base64url(JSON.stringify(contenu));
  const signature = sign("sha256", Buffer.from(`${entete}.${charge}`), {
    key: privateKey,
    dsaEncoding: "ieee-p1363",
  });
  return `${entete}.${charge}.${signature.toString("base64url")}`;
}

const maintenant = Math.floor(Date.now() / 1000);
// Organisation de la vente de démonstration (Alpha Productions, services/coeur/src/commun/vente-demo.ts) :
// la File ne laisse régler une vente qu'à son organisation (S-3, fin de D-014).
const ORGANISATION_DEMO = "6f1c3a52-8d2e-4b7a-9c41-1a2b3c4d5e01";

const jeton = (sub, roles, organisation) =>
  signer({
    iss: EMETTEUR,
    aud: AUDIENCE,
    sub,
    realm_access: { roles },
    ...(organisation ? { organisation_id: organisation } : {}),
    iat: maintenant,
    exp: maintenant + DUREE_SEC,
  });

mkdirSync(sortie, { recursive: true });
writeFileSync(
  join(sortie, "jwks.json"),
  JSON.stringify({
    keys: [{ ...publicKey.export({ format: "jwk" }), kid, alg: "ES256", use: "sig" }],
  }),
);
writeFileSync(
  join(sortie, "jetons.json"),
  JSON.stringify({
    emetteur: EMETTEUR,
    organisateur: jeton(
      "organisateur-charge",
      ["acheteur", "organisateur-admin"],
      ORGANISATION_DEMO,
    ),
    acheteurs: Array.from({ length: nombre }, (_, i) =>
      jeton(`acheteur-charge-${i + 1}`, ["acheteur"]),
    ),
  }),
);
// Secrets fixes de la File pour le test (dette D-015) : une clé de signature des jetons
// d'admission et un secret ALTCHA, partagés par toutes ses instances et stables d'un
// redémarrage à l'autre. Montés comme secrets Docker par docker-compose.charge.yml.
const cleFile = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
writeFileSync(
  join(sortie, "file-cle-jetons.pem"),
  cleFile.export({ type: "pkcs8", format: "pem" }),
);
writeFileSync(join(sortie, "file-altcha-secret"), randomBytes(32).toString("base64url"));

console.log(
  `${nombre} jetons d'acheteur + 1 jeton d'organisateur + secrets de la File écrits dans ${sortie}`,
);
