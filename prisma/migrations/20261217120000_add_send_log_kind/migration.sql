-- AlterTable
-- Todos los envíos anteriores fueron primeros emails: el DEFAULT los etiqueta
-- como "inicial" sin necesidad de backfill.
ALTER TABLE "prospect_send_logs" ADD COLUMN     "kind" VARCHAR(20) NOT NULL DEFAULT 'inicial';
