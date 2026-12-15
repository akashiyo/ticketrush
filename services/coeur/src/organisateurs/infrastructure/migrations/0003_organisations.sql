-- Organisations créées par l'inscription des organisateurs en libre-service (ADR 024, S-7).
-- Sous Row-Level Security comme les autres tables (ADR 016) : une organisation ne voit que sa ligne.
CREATE TABLE "organisateurs"."organisation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"nom" text NOT NULL,
	"cree_par" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE organisateurs.organisation ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE organisateurs.organisation FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY isolation_organisation ON organisateurs.organisation
  USING (id = NULLIF(current_setting('app.organisation_id', true), '')::uuid)
  WITH CHECK (id = NULLIF(current_setting('app.organisation_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT ON organisateurs.organisation TO organisateurs_app;
