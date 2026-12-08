-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'ACCOUNTS';

-- CreateTable
CREATE TABLE "RoleModuleAccess" (
    "role" "Role" NOT NULL,
    "module" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoleModuleAccess_pkey" PRIMARY KEY ("role","module")
);

-- CreateTable
CREATE TABLE "TimesheetEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,
    "date" DATE NOT NULL,
    "startHour" INTEGER NOT NULL,
    "hours" DECIMAL(4,2) NOT NULL,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimesheetEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TimesheetEntry_userId_date_idx" ON "TimesheetEntry"("userId", "date");

-- CreateIndex
CREATE INDEX "TimesheetEntry_projectId_idx" ON "TimesheetEntry"("projectId");

-- AddForeignKey
ALTER TABLE "TimesheetEntry" ADD CONSTRAINT "TimesheetEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimesheetEntry" ADD CONSTRAINT "TimesheetEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Data: retired roles. Accounts are suspended, never deleted, so history stays.
UPDATE "User" SET "status" = 'SUSPENDED', "sudoUntil" = NULL
  WHERE "role" IN ('SUB_ADMIN', 'CLIENT') AND "status" <> 'SUSPENDED';

-- Data: leads now use three stages (New, Contacted, Negotiation).
-- Leads already converted into a client keep WON, which marks them converted.
UPDATE "Lead" SET "status" = 'CONTACTED' WHERE "status" IN ('QUALIFIED', 'PROPOSAL_SENT');
UPDATE "Lead" SET "status" = 'NEGOTIATION'
  WHERE "status" IN ('LOST', 'DORMANT') OR ("status" = 'WON' AND "convertedClientId" IS NULL);
