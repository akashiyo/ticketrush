import { Controller, Get } from "@nestjs/common";

/** Points d'accès publics, sans authentification. */
@Controller()
export class PublicsController {
  /** Santé, pour le contrôle de santé du Compose. */
  @Get("sante")
  sante(): { statut: "ok" } {
    return { statut: "ok" };
  }
}
