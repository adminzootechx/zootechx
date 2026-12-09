-- AlterTable
ALTER TABLE "User" ADD COLUMN     "failedLogins" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "firstFailedAt" TIMESTAMP(3),
ADD COLUMN     "lockedUntil" TIMESTAMP(3);
