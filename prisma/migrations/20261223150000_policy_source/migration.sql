-- Entitas LCH (source) per polis untuk polis tanpa placing slip, dari kolom Group New Source Rev upload
-- Per Polis (tim finance LCH, 23 Desember 2026). Kosong berarti ikut polis induk atau cabang klien,
-- jadi polis lama tidak berubah.
ALTER TABLE "policies" ADD COLUMN "source_id" UUID;

ALTER TABLE "policies" ADD CONSTRAINT "policies_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;
