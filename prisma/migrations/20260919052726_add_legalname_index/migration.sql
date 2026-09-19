-- DropIndex
DROP INDEX "Invoice_proformaInvoiceId_idx";

-- DropIndex
DROP INDEX "Sow_leadId_idx";

-- CreateIndex
CREATE INDEX "Client_legalName_idx" ON "Client"("legalName");
