-- Precio por forma de pago (25-12-2026). Aditiva: NULL = se cobra el precio normal, como hasta ahora.
ALTER TABLE "Event" ADD COLUMN "transferPercentOff" DECIMAL(5,2),
ADD COLUMN "cashPercentOff" DECIMAL(5,2);

ALTER TABLE "Offer" ADD COLUMN "transferPrice" DECIMAL(12,2),
ADD COLUMN "cashPrice" DECIMAL(12,2);
