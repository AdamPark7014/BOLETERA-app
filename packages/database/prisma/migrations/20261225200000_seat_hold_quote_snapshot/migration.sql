-- Foto del precio al apartar: precio por forma de pago y reglas de cobro vigentes. Nula en los apartados anteriores.
-- Agregar la columna es inmediato, pero pide la tabla para sí: si una venta la tiene ocupada, a los 5 s se rinde en vez
-- de dejar formados a los demás compradores. Si se rinde: `prisma migrate resolve --rolled-back` y repetir.
SET lock_timeout = '5s';
ALTER TABLE "SeatHold" ADD COLUMN IF NOT EXISTS "quote" JSONB;
RESET lock_timeout;
