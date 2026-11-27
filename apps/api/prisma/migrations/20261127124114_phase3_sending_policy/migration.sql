-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "applyMethod" TEXT,
ADD COLUMN     "deadline" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "OutboxMessage" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "recipientEmail" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "bodyText" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
    "scheduledFor" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "gmailThreadId" TEXT,
    "gmailMessageId" TEXT,
    "bounced" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutboxMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PolicyConfig" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "topBandMin" INTEGER NOT NULL DEFAULT 80,
    "midBandMin" INTEGER NOT NULL DEFAULT 65,
    "lowBandMin" INTEGER NOT NULL DEFAULT 50,
    "autoSendTopBand" BOOLEAN NOT NULL DEFAULT false,
    "autoSendMidBand" BOOLEAN NOT NULL DEFAULT false,
    "vetoWindowHours" INTEGER NOT NULL DEFAULT 2,
    "dailySendCap" INTEGER NOT NULL DEFAULT 5,
    "sendWindowStart" INTEGER NOT NULL DEFAULT 8,
    "sendWindowEnd" INTEGER NOT NULL DEFAULT 18,
    "followUpDays" INTEGER NOT NULL DEFAULT 5,
    "maxFollowUps" INTEGER NOT NULL DEFAULT 1,
    "killSwitch" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PolicyConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FollowUp" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "outboxId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "draftText" TEXT NOT NULL,
    "scheduledFor" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SendLog" (
    "id" TEXT NOT NULL,
    "outboxId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SendLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OutboxMessage_messageId_key" ON "OutboxMessage"("messageId");

-- CreateIndex
CREATE INDEX "OutboxMessage_jobId_idx" ON "OutboxMessage"("jobId");

-- CreateIndex
CREATE INDEX "OutboxMessage_status_scheduledFor_idx" ON "OutboxMessage"("status", "scheduledFor");

-- CreateIndex
CREATE INDEX "OutboxMessage_messageId_idx" ON "OutboxMessage"("messageId");

-- CreateIndex
CREATE INDEX "PolicyConfig_updatedAt_idx" ON "PolicyConfig"("updatedAt");

-- CreateIndex
CREATE INDEX "FollowUp_jobId_idx" ON "FollowUp"("jobId");

-- CreateIndex
CREATE INDEX "FollowUp_status_idx" ON "FollowUp"("status");

-- CreateIndex
CREATE INDEX "SendLog_jobId_idx" ON "SendLog"("jobId");

-- CreateIndex
CREATE INDEX "SendLog_outboxId_idx" ON "SendLog"("outboxId");

-- CreateIndex
CREATE INDEX "SendLog_createdAt_idx" ON "SendLog"("createdAt");
