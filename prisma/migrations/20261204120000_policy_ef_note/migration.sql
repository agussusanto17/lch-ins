-- Polis nota EF MAG: EF MAG dicatat sebagai komisi atas nama tertanggung polis lain lewat nota
-- manual, untuk Rekap Produksi versi 2 (Harry dan Agus, 4 Desember 2026). Polis lama kosong.
ALTER TABLE "policies" ADD COLUMN "ef_note_policy_id" UUID;

ALTER TABLE "policies" ADD CONSTRAINT "policies_ef_note_policy_id_fkey" FOREIGN KEY ("ef_note_policy_id") REFERENCES "policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
