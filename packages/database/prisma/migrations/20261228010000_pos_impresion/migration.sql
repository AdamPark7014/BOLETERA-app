-- Impresoras térmicas de red y registro de lo que se imprime (28-12-2026). Aditiva: tablas nuevas, sin tocar ninguna existente.
CREATE TYPE "PosImpresionTipo" AS ENUM ('BOLETOS', 'RECIBO', 'PRUEBA');
CREATE TYPE "PosImpresionEstado" AS ENUM ('PENDIENTE', 'IMPRESA', 'FALLO', 'INCIERTA');

CREATE TABLE "PosImpresora" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "ubicacion" TEXT,
    "host" TEXT NOT NULL,
    "puerto" INTEGER NOT NULL DEFAULT 9100,
    "perfil" TEXT NOT NULL,
    "ajustes" JSONB,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "predeterminada" BOOLEAN NOT NULL DEFAULT false,
    "ultimaVezEn" TIMESTAMP(3),
    "ultimoError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PosImpresora_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PosImpresion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "llave" TEXT NOT NULL,
    "tipo" "PosImpresionTipo" NOT NULL,
    "estado" "PosImpresionEstado" NOT NULL DEFAULT 'PENDIENTE',
    "copia" INTEGER NOT NULL DEFAULT 0,
    "impresoraId" TEXT NOT NULL,
    "impresoraNombre" TEXT NOT NULL,
    "orderId" TEXT,
    "ticketIds" TEXT[],
    "motivo" TEXT,
    "detalle" TEXT,
    "intentos" INTEGER NOT NULL DEFAULT 1,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "terminadaEn" TIMESTAMP(3),

    CONSTRAINT "PosImpresion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PosImpresora_organizationId_activa_idx" ON "PosImpresora"("organizationId", "activa");
CREATE UNIQUE INDEX "PosImpresion_organizationId_llave_key" ON "PosImpresion"("organizationId", "llave");
CREATE INDEX "PosImpresion_organizationId_orderId_idx" ON "PosImpresion"("organizationId", "orderId");
CREATE INDEX "PosImpresion_impresoraId_createdAt_idx" ON "PosImpresion"("impresoraId", "createdAt");
