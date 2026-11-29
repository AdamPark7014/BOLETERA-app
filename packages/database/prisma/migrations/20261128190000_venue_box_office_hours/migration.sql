-- Horario de taquilla del recinto: con valor, el recinto sale en «Puntos de venta».
ALTER TABLE "Venue" ADD COLUMN IF NOT EXISTS "boxOfficeHours" TEXT;
