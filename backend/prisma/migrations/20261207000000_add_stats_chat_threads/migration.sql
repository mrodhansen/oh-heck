-- CreateEnum
CREATE TYPE "StatsChatRole" AS ENUM ('USER', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "StatsChatStatus" AS ENUM ('IDLE', 'THINKING', 'FAILED');

-- CreateEnum
CREATE TYPE "AiFeature" AS ENUM ('STATS_CHAT', 'SCORECARD_VISION');

-- CreateTable
CREATE TABLE "StatsChatThread" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "StatsChatStatus" NOT NULL DEFAULT 'IDLE',
    "thinkingStartedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StatsChatThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StatsChatMessage" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "role" "StatsChatRole" NOT NULL,
    "content" TEXT NOT NULL,
    "model" TEXT,
    "steps" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StatsChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsageEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "feature" "AiFeature" NOT NULL,
    "model" TEXT NOT NULL,
    "isRequestStart" BOOLEAN NOT NULL DEFAULT true,
    "promptTokens" INTEGER NOT NULL DEFAULT 0,
    "completionTokens" INTEGER NOT NULL DEFAULT 0,
    "totalTokens" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiUsageEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StatsChatThread_userId_updatedAt_idx" ON "StatsChatThread"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "StatsChatMessage_threadId_position_idx" ON "StatsChatMessage"("threadId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "StatsChatMessage_threadId_position_key" ON "StatsChatMessage"("threadId", "position");

-- CreateIndex
CREATE INDEX "AiUsageEvent_userId_createdAt_idx" ON "AiUsageEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AiUsageEvent_userId_feature_createdAt_idx" ON "AiUsageEvent"("userId", "feature", "createdAt");

-- CreateIndex
CREATE INDEX "AiUsageEvent_createdAt_idx" ON "AiUsageEvent"("createdAt");

-- AddForeignKey
ALTER TABLE "StatsChatThread" ADD CONSTRAINT "StatsChatThread_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatsChatMessage" ADD CONSTRAINT "StatsChatMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "StatsChatThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiUsageEvent" ADD CONSTRAINT "AiUsageEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

