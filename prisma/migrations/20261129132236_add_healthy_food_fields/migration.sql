-- AlterTable
ALTER TABLE "Food" ADD COLUMN     "serving" TEXT,
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'seed';