-- Travel Insurance (Agus, 30 November 2026): tabel manfaat slip (Schedule of Benefits) dengan limit
-- per kolom, misalnya International dan Domestic seperti ringkasan produk Zurich Travel Insurance.
ALTER TABLE "placing_slips" ADD COLUMN "benefit_schedule" JSONB;

-- Label Detail Tambahan "Additional Benefit" untuk Travel Insurance (contoh Zurich: Manfaat Tambahan
-- Proteksi Covid-19), setelah Policy Type. Label yang sudah ada tidak diubah.
UPDATE "cover_types"
SET "detail_labels" = CASE
      WHEN array_position("detail_labels", 'Policy Type') IS NULL
        THEN array_append("detail_labels", 'Additional Benefit')
      ELSE "detail_labels"[1:array_position("detail_labels", 'Policy Type')]
        || ARRAY['Additional Benefit']::text[]
        || "detail_labels"[array_position("detail_labels", 'Policy Type') + 1:]
    END,
    "updated_at" = now()
WHERE "code" = '1208'
  AND NOT ('Additional Benefit' = ANY ("detail_labels"));
