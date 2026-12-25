-- Marca de evento de muestra (25-12-2026). Aditiva: los eventos existentes quedan como reales. Solo la semilla la enciende.
ALTER TABLE "Event" ADD COLUMN "esMuestra" BOOLEAN NOT NULL DEFAULT false;

-- Una muestra ya cargada (marcada solo en metadata) queda protegida desde que se aplica la migración.
UPDATE "Event" SET "esMuestra" = true WHERE "metadata"->>'muestra' = 'true';
