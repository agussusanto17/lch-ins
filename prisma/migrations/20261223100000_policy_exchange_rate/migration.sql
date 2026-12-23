-- Kurs ke Rupiah per polis dari kolom rate upload Per Polis (tim finance LCH, 23 Desember 2026).
-- Kosong berarti kurs tetap report, jadi polis lama tidak berubah.
ALTER TABLE "policies" ADD COLUMN "exchange_rate" DECIMAL(18,6);
