-- Comisión al promotor 0 % por omisión (decisión de Adam, 16-12-2026). Solo cambia el valor por omisión de las
-- organizaciones nuevas; las existentes se ajustan a mano, organización por organización.
ALTER TABLE "Organization" ALTER COLUMN "commissionRate" SET DEFAULT 0;
