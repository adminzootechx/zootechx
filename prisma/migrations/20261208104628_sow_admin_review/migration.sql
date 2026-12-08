-- CreateEnum
CREATE TYPE "SowReview" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

-- AlterTable
ALTER TABLE "Sow" ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "reviewStatus" "SowReview",
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT;
