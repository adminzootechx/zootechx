-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "channels" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "format" TEXT,
ADD COLUMN     "postTime" TEXT;
