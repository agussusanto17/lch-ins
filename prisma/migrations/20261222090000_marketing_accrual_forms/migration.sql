-- Form Pengajuan Accrual Cashback / Referral Fee untuk beban marketing di report (Harry,
-- 22 Desember 2026). Hanya nomor form yang disimpan; isinya dihitung dari data produksi.

-- CreateTable
CREATE TABLE "marketing_accrual_forms" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "form_no" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "recipient_key" TEXT NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_accrual_forms_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "marketing_accrual_forms_form_no_key" ON "marketing_accrual_forms"("form_no");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_accrual_forms_month_account_recipient_key_key" ON "marketing_accrual_forms"("month", "account", "recipient_key");

-- AddForeignKey
ALTER TABLE "marketing_accrual_forms" ADD CONSTRAINT "marketing_accrual_forms_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Jenis dokumen ACC: nomor urut per bulan accrual, contoh ACC-CBRF/2026/11/001. Seed menambahkan
-- baris yang sama untuk database baru (reset_period belum ada sebelum seed pertama).
INSERT INTO "document_types" ("code", "name", "number_pattern", "reset_period_id", "updated_at")
SELECT 'ACC', 'Form Accrual Marketing Expense', 'ACC-CBRF/{YYYY}/{MM}/{seq:3}', lv."id", CURRENT_TIMESTAMP
FROM "lookup_values" lv
WHERE lv."lookup_type" = 'reset_period' AND lv."code" = 'monthly'
ON CONFLICT ("code") DO NOTHING;
