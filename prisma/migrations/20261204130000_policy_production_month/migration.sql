-- Bulan produksi polis untuk cut off produksi tanggal 5 bulan berikutnya (Harry dan Agus,
-- 4 Desember 2026). Data lama memakai bulan tanggal mulai, sama dengan dasar Rekap Produksi
-- sebelumnya, jadi report bulan-bulan lalu tidak berubah.
ALTER TABLE "policies" ADD COLUMN "production_month" DATE;

UPDATE "policies" SET "production_month" = date_trunc('month', "inception_date")::date;

ALTER TABLE "policies" ALTER COLUMN "production_month" SET NOT NULL;

-- CreateIndex
CREATE INDEX "policies_production_month_idx" ON "policies"("production_month");
