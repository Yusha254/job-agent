-- Phase 6: Learning loop, proposals and regression set

-- CreateTable
CREATE TABLE "LearningSignal" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "jobId" TEXT,
    "source" TEXT,
    "value" TEXT,
    "reasonCategory" TEXT,
    "reasonText" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningSignal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningProposal" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'proposed',
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "evidence" JSONB NOT NULL,
    "proposedChange" JSONB NOT NULL,
    "currentValue" JSONB,
    "appliedChange" JSONB,
    "history" JSONB,
    "sampleSize" INTEGER NOT NULL,
    "minSampleSize" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "approvedAt" TIMESTAMP(3),
    "revertedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearningProposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegressionCase" (
    "id" TEXT NOT NULL,
    "jobId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'decision',
    "input" JSONB NOT NULL,
    "expected" JSONB NOT NULL,
    "promptVersion" TEXT,
    "policyHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegressionCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegressionRun" (
    "id" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "passed" INTEGER NOT NULL,
    "failed" INTEGER NOT NULL,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegressionRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LearningSignal_type_createdAt_idx" ON "LearningSignal"("type", "createdAt");

-- CreateIndex
CREATE INDEX "LearningSignal_jobId_idx" ON "LearningSignal"("jobId");

-- CreateIndex
CREATE INDEX "LearningProposal_type_status_idx" ON "LearningProposal"("type", "status");

-- CreateIndex
CREATE INDEX "LearningProposal_createdAt_idx" ON "LearningProposal"("createdAt");

-- CreateIndex
CREATE INDEX "RegressionCase_kind_idx" ON "RegressionCase"("kind");

-- CreateIndex
CREATE INDEX "RegressionCase_jobId_idx" ON "RegressionCase"("jobId");

-- CreateIndex
CREATE INDEX "RegressionRun_createdAt_idx" ON "RegressionRun"("createdAt");
