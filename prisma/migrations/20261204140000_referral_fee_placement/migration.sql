-- Referral fee di placing slip, diambil dari brokerage (Agus, 4 Desember 2026): persen dari
-- brokerage sebelum PPN atau nominal dalam mata uang slip, salah satu saja. Polis menyimpan persen
-- dari slip; nominal tetap di kolom referral_fee_amount yang sudah ada sejak upload Per Polis.
ALTER TABLE "placing_slips" ADD COLUMN "referral_fee_pct" DECIMAL(12,6) NOT NULL DEFAULT 0;
ALTER TABLE "placing_slips" ADD COLUMN "referral_fee_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;

ALTER TABLE "policies" ADD COLUMN "referral_fee_pct" DECIMAL(12,6) NOT NULL DEFAULT 0;
