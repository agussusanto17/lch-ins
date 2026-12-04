-- Grouping Insured jadi daftar di Master Data (lookup grouping_insured) dan melekat di klien
-- (Team LCH, 4 Desember 2026). Polis tetap menyimpan nama grup sebagai teks, supaya Rekap
-- Produksi dan Loss Ratio lama tidak berubah; grup klien menjadi isian awal di polis baru.

-- AlterTable
ALTER TABLE "clients" ADD COLUMN     "grouping_insured_id" UUID;

-- CreateIndex
CREATE INDEX "clients_grouping_insured_id_idx" ON "clients"("grouping_insured_id");

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_grouping_insured_id_fkey" FOREIGN KEY ("grouping_insured_id") REFERENCES "lookup_values"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Daftar awal = semua nama grup yang sudah tertulis di polis, persis seperti tersimpan (hanya
-- spasi di ujung dibuang). Kode dibentuk dari nama; nama berbeda dengan kode sama (misalnya
-- "D BEST GROUP" dan "D'BEST GROUP") mendapat akhiran _2, _3, supaya tidak ada yang hilang.
WITH names AS (
  SELECT DISTINCT btrim("grouping_insured") AS name
  FROM "policies"
  WHERE btrim(coalesce("grouping_insured", '')) <> ''
),
slugs AS (
  SELECT
    name,
    coalesce(nullif(left(btrim(regexp_replace(upper(name), '[^A-Z0-9]+', '_', 'g'), '_'), 56), ''), 'GRUP') AS slug
  FROM names
),
numbered AS (
  SELECT name, slug, row_number() OVER (PARTITION BY slug ORDER BY name) AS n
  FROM slugs
)
INSERT INTO "lookup_values" ("lookup_type", "code", "name", "sort_order", "is_system", "is_active", "updated_at")
SELECT
  'grouping_insured',
  CASE WHEN n = 1 THEN slug ELSE slug || '_' || n END,
  name,
  0,
  false,
  true,
  CURRENT_TIMESTAMP
FROM numbered
ON CONFLICT ("lookup_type", "code") DO NOTHING;

-- Klien yang semua polisnya memakai satu grup yang sama langsung mendapat grup itu. Klien dengan
-- grup berbeda per polis dibiarkan kosong; Team LCH memilih sendiri di Database Klien.
UPDATE "clients" AS c
SET "grouping_insured_id" = lv."id"
FROM (
  SELECT "client_id", min(btrim("grouping_insured")) AS name
  FROM "policies"
  WHERE "client_id" IS NOT NULL AND btrim(coalesce("grouping_insured", '')) <> ''
  GROUP BY "client_id"
  HAVING count(DISTINCT btrim("grouping_insured")) = 1
) AS g
JOIN "lookup_values" AS lv ON lv."lookup_type" = 'grouping_insured' AND lv."name" = g.name
WHERE c."id" = g."client_id" AND c."grouping_insured_id" IS NULL;
