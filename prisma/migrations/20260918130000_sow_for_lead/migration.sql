-- A proposal is written for whoever might sign it, and until they sign, that is
-- a lead rather than a client. Signing is what creates the client.
--
-- Existing proposals all have a client and keep it; nothing is migrated away.

ALTER TABLE "Sow" ALTER COLUMN "clientId" DROP NOT NULL;
ALTER TABLE "Sow" ADD COLUMN "leadId" TEXT;

ALTER TABLE "Sow"
  ADD CONSTRAINT "Sow_leadId_fkey"
  FOREIGN KEY ("leadId") REFERENCES "Lead"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Sow_leadId_idx" ON "Sow"("leadId");

-- A proposal addressed to nobody cannot be sent, signed or invoiced, so it must
-- not be storable. Prisma has no way to say this, so the database does.
ALTER TABLE "Sow"
  ADD CONSTRAINT "Sow_has_a_party"
  CHECK ("clientId" IS NOT NULL OR "leadId" IS NOT NULL);
