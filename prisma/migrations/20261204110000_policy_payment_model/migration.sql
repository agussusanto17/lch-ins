-- Pembayaran premi polis: via rekening LCH atau langsung ke asuransi (Harry, 4 Desember 2026).
-- Pilihan dari lookup payment_model di Master Data; polis lama dibiarkan kosong.
ALTER TABLE "policies" ADD COLUMN "payment_model_id" UUID;

ALTER TABLE "policies" ADD CONSTRAINT "policies_payment_model_id_fkey" FOREIGN KEY ("payment_model_id") REFERENCES "lookup_values"("id") ON DELETE SET NULL ON UPDATE CASCADE;
