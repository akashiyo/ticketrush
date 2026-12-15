/**
 * Visuel d'un événement sans image : un dégradé de la palette (violets pastel), choisi de façon
 * stable à partir du genre (ou du titre). Le même événement a toujours le même visuel.
 */
const DEGRADES = [
  "linear-gradient(135deg, #efe7fd 0%, #c9b6f2 100%)", // lavande
  "linear-gradient(135deg, #f5ecfb 0%, #d9c3ef 100%)", // lilas
  "linear-gradient(135deg, #e9ebfd 0%, #c0c6f3 100%)", // pervenche
  "linear-gradient(135deg, #f8e9f4 0%, #ddb9e1 100%)", // mauve
  "linear-gradient(135deg, #ece4fa 0%, #b8a5e8 100%)", // glycine
];

export function degrade(cle: string): string {
  let somme = 0;
  for (const caractere of cle) somme = (somme * 31 + caractere.charCodeAt(0)) >>> 0;
  return DEGRADES[somme % DEGRADES.length]!;
}

/** Jour et mois abrégé, pour la pastille de date des cartes (« 12 », « mars »). */
export function jourMois(iso: string): { jour: string; mois: string } {
  const date = new Date(iso);
  return {
    jour: new Intl.DateTimeFormat("fr-FR", { day: "numeric" }).format(date),
    mois: new Intl.DateTimeFormat("fr-FR", { month: "short" }).format(date).replace(".", ""),
  };
}
