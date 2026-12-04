-- CreateTable
CREATE TABLE "ReplyMessage" (
    "id" TEXT NOT NULL,
    "gmailMessageId" TEXT NOT NULL,
    "gmailThreadId" TEXT,
    "inReplyTo" TEXT,
    "fromAddress" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "snippet" TEXT NOT NULL,
    "bodyText" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "jobId" TEXT,
    "matchMethod" TEXT,
    "classification" TEXT NOT NULL DEFAULT 'other',
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "suggestedJobStatus" TEXT,
    "inviteDetails" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReplyMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewBrief" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "replyId" TEXT,
    "content" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterviewBrief_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TodoItem" (
    "id" TEXT NOT NULL,
    "jobId" TEXT,
    "replyId" TEXT,
    "title" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3),
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'assessment',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TodoItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutreachTarget" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "websiteUrl" TEXT,
    "storeUrl" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutreachTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutreachContact" (
    "id" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT,
    "status" TEXT NOT NULL DEFAULT 'published',
    "source" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "selected" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutreachContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutreachEmailDraft" (
    "id" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "contactId" TEXT,
    "subject" TEXT NOT NULL,
    "bodyText" TEXT NOT NULL,
    "originalNotes" TEXT NOT NULL,
    "diff" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutreachEmailDraft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReplyMessage_gmailMessageId_key" ON "ReplyMessage"("gmailMessageId");

-- CreateIndex
CREATE INDEX "ReplyMessage_jobId_idx" ON "ReplyMessage"("jobId");

-- CreateIndex
CREATE INDEX "ReplyMessage_confirmed_classification_idx" ON "ReplyMessage"("confirmed", "classification");

-- CreateIndex
CREATE INDEX "ReplyMessage_receivedAt_idx" ON "ReplyMessage"("receivedAt");

-- CreateIndex
CREATE INDEX "InterviewBrief_jobId_idx" ON "InterviewBrief"("jobId");

-- CreateIndex
CREATE INDEX "TodoItem_completed_dueAt_idx" ON "TodoItem"("completed", "dueAt");

-- CreateIndex
CREATE INDEX "OutreachTarget_status_idx" ON "OutreachTarget"("status");

-- CreateIndex
CREATE INDEX "OutreachTarget_createdAt_idx" ON "OutreachTarget"("createdAt");

-- CreateIndex
CREATE INDEX "OutreachContact_targetId_idx" ON "OutreachContact"("targetId");

-- CreateIndex
CREATE INDEX "OutreachContact_email_idx" ON "OutreachContact"("email");

-- CreateIndex
CREATE INDEX "OutreachEmailDraft_targetId_idx" ON "OutreachEmailDraft"("targetId");

-- CreateIndex
CREATE INDEX "OutreachEmailDraft_status_idx" ON "OutreachEmailDraft"("status");

-- AddForeignKey
ALTER TABLE "OutreachContact" ADD CONSTRAINT "OutreachContact_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "OutreachTarget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutreachEmailDraft" ADD CONSTRAINT "OutreachEmailDraft_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "OutreachTarget"("id") ON DELETE CASCADE ON UPDATE CASCADE;
