-- Salas por evento y accesos del cliente (docs/SALAS-Y-ACCESOS.md). Aditiva: solo crea tipos, tablas e índices.
-- CreateEnum
CREATE TYPE "RoomCircle" AS ENUM ('DIRECCION', 'CUENTA', 'CLIENTE', 'CAMPO');

-- CreateEnum
CREATE TYPE "RoomThreadTopic" AS ENUM ('AVANCE', 'INCIDENCIA', 'PREGUNTA', 'PAGOS', 'ACCESO', 'AVISO');

-- CreateEnum
CREATE TYPE "RoomThreadPriority" AS ENUM ('BAJA', 'NORMAL', 'ALTA', 'URGENTE');

-- CreateEnum
CREATE TYPE "RoomThreadStatus" AS ENUM ('ABIERTO', 'EN_ATENCION', 'RESUELTO');

-- CreateEnum
CREATE TYPE "RoomMessageKind" AS ENUM ('USER', 'SYSTEM', 'AI');

-- CreateEnum
CREATE TYPE "ClientAccountKind" AS ENUM ('PUNTO', 'PERSONA');

-- CreateEnum
CREATE TYPE "ClientAccountType" AS ENUM ('SUCURSAL', 'PUNTO_DE_VENTA', 'TAQUILLA', 'PUERTA', 'STAFF', 'ADMIN_CLIENTE');

-- CreateTable
CREATE TABLE "EventRoom" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdById" TEXT,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomMember" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "circle" "RoomCircle" NOT NULL,
    "canStartThreads" BOOLEAN NOT NULL DEFAULT true,
    "canReply" BOOLEAN NOT NULL DEFAULT true,
    "canReplyTo" "RoomCircle"[],
    "muted" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "addedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoomMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomThread" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "creatorCircle" "RoomCircle" NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "topic" "RoomThreadTopic" NOT NULL DEFAULT 'PREGUNTA',
    "priority" "RoomThreadPriority" NOT NULL DEFAULT 'NORMAL',
    "status" "RoomThreadStatus" NOT NULL DEFAULT 'ABIERTO',
    "circles" "RoomCircle"[],
    "private" BOOLEAN NOT NULL DEFAULT false,
    "allowReplies" BOOLEAN NOT NULL DEFAULT true,
    "assigneeId" TEXT,
    "aiSummary" TEXT,
    "summaryAt" TIMESTAMP(3),
    "protocolKey" VARCHAR(60),
    "protocolSteps" JSONB,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAuthorCircle" "RoomCircle",
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoomThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomMessage" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "authorId" TEXT,
    "authorCircle" "RoomCircle",
    "kind" "RoomMessageKind" NOT NULL DEFAULT 'USER',
    "body" TEXT NOT NULL,
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoomMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientAccount" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "ClientAccountKind" NOT NULL,
    "type" "ClientAccountType" NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "branch" VARCHAR(120),
    "username" VARCHAR(120) NOT NULL,
    "recoveryEmail" VARCHAR(255),
    "managerUserId" TEXT,
    "clientUserId" TEXT,
    "createdById" TEXT,
    "disabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VaultSecret" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "iv" VARCHAR(32) NOT NULL,
    "tag" VARCHAR(32) NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "rotatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rotatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VaultSecret_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EventRoom_eventId_key" ON "EventRoom"("eventId");

-- CreateIndex
CREATE INDEX "EventRoom_organizationId_idx" ON "EventRoom"("organizationId");

-- CreateIndex
CREATE INDEX "RoomMember_userId_active_idx" ON "RoomMember"("userId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "RoomMember_roomId_userId_key" ON "RoomMember"("roomId", "userId");

-- CreateIndex
CREATE INDEX "RoomThread_roomId_lastMessageAt_idx" ON "RoomThread"("roomId", "lastMessageAt");

-- CreateIndex
CREATE INDEX "RoomThread_assigneeId_status_idx" ON "RoomThread"("assigneeId", "status");

-- CreateIndex
CREATE INDEX "RoomThread_createdById_idx" ON "RoomThread"("createdById");

-- CreateIndex
CREATE INDEX "RoomMessage_threadId_createdAt_idx" ON "RoomMessage"("threadId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClientAccount_userId_key" ON "ClientAccount"("userId");

-- CreateIndex
CREATE INDEX "ClientAccount_organizationId_idx" ON "ClientAccount"("organizationId");

-- CreateIndex
CREATE INDEX "ClientAccount_managerUserId_idx" ON "ClientAccount"("managerUserId");

-- CreateIndex
CREATE INDEX "ClientAccount_clientUserId_idx" ON "ClientAccount"("clientUserId");

-- CreateIndex
CREATE UNIQUE INDEX "VaultSecret_accountId_key" ON "VaultSecret"("accountId");

-- AddForeignKey
ALTER TABLE "RoomMember" ADD CONSTRAINT "RoomMember_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "EventRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomThread" ADD CONSTRAINT "RoomThread_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "EventRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomMessage" ADD CONSTRAINT "RoomMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "RoomThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaultSecret" ADD CONSTRAINT "VaultSecret_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "ClientAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

