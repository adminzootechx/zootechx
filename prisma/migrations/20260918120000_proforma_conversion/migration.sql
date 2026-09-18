-- A proforma asks a client for money; the tax invoice records the sale once it
-- arrives. Linking the two lets them be shown as a pair, and lets a conversion
-- be refused when one already exists.
ALTER TABLE "Invoice" ADD COLUMN "proformaInvoiceId" TEXT;

ALTER TABLE "Invoice"
  ADD CONSTRAINT "Invoice_proformaInvoiceId_fkey"
  FOREIGN KEY ("proformaInvoiceId") REFERENCES "Invoice"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Invoice_proformaInvoiceId_idx" ON "Invoice"("proformaInvoiceId");
