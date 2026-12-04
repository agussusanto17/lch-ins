-- Nama penerima referral fee, isian bebas (Agus, 4 Desember 2026).
ALTER TABLE "placing_slips" ADD COLUMN "referral_fee_recipient" TEXT;
ALTER TABLE "policies" ADD COLUMN "referral_fee_recipient" TEXT;
