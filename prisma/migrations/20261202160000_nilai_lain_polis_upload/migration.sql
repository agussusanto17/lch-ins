-- Pendapatan dan beban lain per polis dari upload Per Polis (Agus dan Harry, 2 Desember 2026):
-- O/I-SPONSORSHIP, MARKETING-CASHBACK, EXPENSE-COMMISIONS, MARKETING-REFERRAL FEE, dan
-- MARKETING-PREMI BEBAN LCH. Polis lama bernilai 0, sama dengan report sebelumnya.
ALTER TABLE "policies"
  ADD COLUMN "sponsorship_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "cashback_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "commission_expense_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "referral_fee_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "lch_premium_expense_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;
