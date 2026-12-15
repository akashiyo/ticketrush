-- Ouverture de la vente fixée par l'organisateur, annoncée à la File dans EvenementPublie
-- (ADR 008, dette D-014 remboursée). Null pour un brouillon qui n'en a pas encore.
ALTER TABLE "organisateurs"."evenement" ADD COLUMN "ouverture_vente_le" timestamp with time zone;