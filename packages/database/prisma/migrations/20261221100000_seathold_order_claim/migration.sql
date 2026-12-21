-- Reclamo atómico de apartados por orden (21-12-2026): dos órdenes con llaves distintas ya no pueden usar los mismos holds.
-- Aditivo y nulo: los apartados existentes quedan libres; las órdenes nuevas los reclaman al abrirse. Sin FK ni DROP.
ALTER TABLE "SeatHold" ADD COLUMN "orderId" TEXT;
CREATE INDEX "SeatHold_orderId_idx" ON "SeatHold"("orderId");
