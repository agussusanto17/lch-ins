-- Health Insurance (Agus, 30 November 2026): perhitungan premi per peserta seperti proposal MAG untuk
-- PT Salam Pacific Indonesia Lines (produk × plan × kategori, premi per orang, loading, jumlah).
ALTER TABLE "placing_slips" ADD COLUMN "health_premium" JSONB;
