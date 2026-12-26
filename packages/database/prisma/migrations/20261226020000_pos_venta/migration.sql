-- La venta de cada caja y el dinero que devolvió (26-12-2026). Aditiva: tablas nuevas, sin tocar ninguna existente.
CREATE TYPE "PosVentaCierre" AS ENUM ('GERENTE', 'SERVIDOR', 'DEVOLUCION');

CREATE TABLE "PosVenta" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clientSaleId" TEXT NOT NULL,
    "terminalId" TEXT,
    "sessionId" TEXT,
    "cashierId" TEXT,
    "monto" DECIMAL(12,2),
    "efectivo" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "sinCobro" BOOLEAN NOT NULL DEFAULT false,
    "moneda" "Currency" NOT NULL DEFAULT 'MXN',
    "forma" TEXT NOT NULL,
    "referencia" TEXT,
    "sinReferenciaMotivo" TEXT,
    "motivo" TEXT,
    "holdIds" TEXT[],
    "limiteRegistro" TIMESTAMP(3),
    "orderId" TEXT,
    "cerradaEn" TIMESTAMP(3),
    "cerradaPor" "PosVentaCierre",
    "cerradaUsuario" TEXT,
    "registraDevoluciones" BOOLEAN NOT NULL DEFAULT false,
    "rechazadaEnEfectivo" DECIMAL(12,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PosVenta_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PosDevolucion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clientSaleId" TEXT NOT NULL,
    "llave" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "monto" DECIMAL(12,2),
    "delCajon" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "moneda" "Currency" NOT NULL DEFAULT 'MXN',
    "forma" TEXT NOT NULL,
    "referencia" TEXT,
    "motivo" TEXT,
    "terminalId" TEXT,
    "sessionId" TEXT,
    "userId" TEXT NOT NULL,
    "refundId" TEXT,
    "espejado" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "porRegistrar" BOOLEAN NOT NULL DEFAULT false,
    "efectivoSinPin" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PosDevolucion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PosVenta_organizationId_clientSaleId_key" ON "PosVenta"("organizationId", "clientSaleId");
CREATE INDEX "PosVenta_organizationId_cerradaEn_idx" ON "PosVenta"("organizationId", "cerradaEn");
CREATE INDEX "PosVenta_organizationId_orderId_idx" ON "PosVenta"("organizationId", "orderId");
CREATE INDEX "PosVenta_sessionId_idx" ON "PosVenta"("sessionId");
CREATE UNIQUE INDEX "PosDevolucion_organizationId_clientSaleId_llave_key" ON "PosDevolucion"("organizationId", "clientSaleId", "llave");
CREATE INDEX "PosDevolucion_sessionId_idx" ON "PosDevolucion"("sessionId");
