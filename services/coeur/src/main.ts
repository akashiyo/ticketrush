import "reflect-metadata";

import { NestFactory } from "@nestjs/core";
import { JournalJson } from "@ticketrush/observabilite";

import { AppModule } from "./app.module.js";
import { CONFIG, type Config } from "./commun/config.js";

async function demarrer(): Promise<void> {
  // Journaux JSON avec trace_id, envoyés à Loki (ADR 017). Le SDK OpenTelemetry est chargé avant
  // ce fichier : node --import @ticketrush/observabilite/demarrer dist/main.js
  const app = await NestFactory.create(AppModule, { logger: new JournalJson() });
  app.enableShutdownHooks();
  const config = app.get<Config>(CONFIG);
  await app.listen(config.port, "0.0.0.0");
}

void demarrer();
