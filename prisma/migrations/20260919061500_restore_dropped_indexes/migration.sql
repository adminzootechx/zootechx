-- Both of these were created by hand in earlier migrations but never declared
-- in schema.prisma, so the next `migrate dev` read them as drift and dropped
-- them. They are declared now, which is what stops it happening again.
--
-- Sow.leadId backs a lead's list of proposals; Invoice.proformaInvoiceId backs
-- the link from a proforma to the tax invoice raised off it. Both are read on
-- a detail page, and without the index both read the whole table.

CREATE INDEX IF NOT EXISTS "Sow_leadId_idx" ON "Sow"("leadId");
CREATE INDEX IF NOT EXISTS "Invoice_proformaInvoiceId_idx" ON "Invoice"("proformaInvoiceId");
