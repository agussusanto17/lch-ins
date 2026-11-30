# Health: perhitungan premi per peserta dan tabel manfaat per plan

- **Tanggal:** 2026-11-30
- **Branch:** `feat/health-premi-peserta`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Agus, 30 November 2026: "kerjakan health sekarang", setelah Travel (#331, #332). Rujukannya contoh no. 33 Harry, `documents/contoh slip/Proposal PT Salam Pacific Indonesia Lines.pdf`: proposal asuransi kesehatan karyawan dari Asuransi MAG.

- **Tiga produk:** Rawat Inap, Rawat Jalan, Rawat Gigi. Masing-masing punya Plan 1 sampai 4 (RI 1000 / 600 / 500 / 300, dan seterusnya).
- **Tabel faedah:** limit per manfaat untuk setiap plan.
- **Premi tahunan per orang per kategori:** Pria, Wanita, Anak, atau per peserta untuk rawat gigi.
- **Perhitungan premi:**
  - premi per orang × jumlah peserta, per produk, plan, dan kategori;
  - baris loading 25%, 50%, atau 125% (premi per orang × 1,25 / 1,5 / 2,25) untuk peserta tertentu;
  - total: Rawat Inap 2.113.039.500, Rawat Jalan 3.326.277.150, Rawat Gigi 238.080.000, jumlah 5.677.396.650 untuk 762 peserta.

Sampai 20 November, slip Health hanya bisa memakai premi Flat per manfaat dengan proposal sebagai lampiran ("Dengan catatan" di workbook cakupan contoh slip).

## Yang berubah

- **Perhitungan Premi Peserta** untuk slip COB Health:
  - **Kolom:** Produk, Plan, Kategori, Premi per orang, Loading %, Jumlah. Premi tiap baris = premi per orang × (1 + loading) × jumlah.
  - **Total per produk** (jumlah peserta dan premi) dan total keseluruhan.
  - **Jumlah peserta slip** = peserta produk terbanyak, karena peserta yang sama ikut beberapa produk.
  - **Template Excel, Upload Excel, Unduh Excel:**
    - kolom PRODUK, PLAN, KATEGORI, PREMI PER ORANG, LOADING (%), JUMLAH PESERTA;
    - kolom PREMI berisi rumus dan tidak dibaca;
    - angka seperti "4.248.000" dan "25%" dikenali.
  - **Tersimpan di `placing_slips.health_premium` (JSONB).** Ikut saat slip diduplikasi atau di-renew.
- **Interest dan premi dari tabel,** seperti jadwal kapal Marine Hull:
  - Satu objek Interest "762 participants, as per premium calculation attached", tanpa nilai.
  - Satu baris premi Flat per produk (Rawat Inap, Rawat Jalan, Rawat Gigi).
  - Discount, admin cost, brokerage, installment, polis, dan report memakai total yang sama.
  - Server menyusun ulang baris itu saat slip disimpan.
  - **Di form:**
    - Interest Insured dan Rate & Premium menampilkan ringkasan dari tabel;
    - saklar Section 1 & 2 dan Open cover disembunyikan.
  - Tanpa tabel, slip Health tetap diisi manual seperti sebelumnya.
- **Tabel Manfaat (#331) dipakai juga untuk Health,** dengan kolom bawaan Plan 1 sampai Plan 4. Baris A., B., C. menjadi judul kelompok produk.
- **Release:**
  - slip Health tidak mewajibkan sum insured, sama seperti Travel;
  - setiap baris perhitungan premi wajib punya produk, premi per orang, dan jumlah peserta.
- **Cetak PS, QS, CN, dan CI:**
  - Interest Insured tanpa nilai.
  - RATE & PREMIUM per produk.
  - Lampiran **PREMIUM CALCULATION**:
    - per produk: plan, kategori, premi per orang (setelah loading), loading, jumlah peserta, premi;
    - subtotal per produk dan Total Premium.
  - Lampiran **SCHEDULE OF BENEFITS**. Lebar kolom limit kini menyesuaikan jumlah kolom: 4 plan Health 14% per kolom, 2 kolom Travel tetap 22%.

## File utama

- `lib/health-premium.ts` (baru): tipe, hitungan, `healthSlipRows`, aturan release, pembersih JSON, baca Excel, template.
- `components/underwriting/slip-health-premium.tsx` (baru): editor Perhitungan Premi Peserta.
- `components/underwriting/placing-slip-form.tsx`: kartu Perhitungan Premi Peserta, ringkasan di Interest Insured dan Rate & Premium.
- `components/underwriting/slip-benefit-schedule.tsx` dan `lib/benefit-schedule.ts`: tabel manfaat untuk Health, dengan kolom bawaan Plan 1–4.
- `lib/calc.ts` (`recalcSlip`) dan `lib/server/placing-slips.ts` (`withHealthRows`): interest dan premi dari tabel.
- `components/underwriting/slip-model.ts` dan `lib/server/tariffs.ts`: aturan release.
- `lib/slip-participants.ts`: `requiresSumInsured` juga untuk Health.
- `components/documents/doc-blocks.tsx` dan `components/documents/slip-documents.tsx`: `HealthPremiumAppendix`, lebar kolom tabel manfaat.
- `app/(app)/placement/actions.ts`, `lib/data/types.ts`, `lib/slip-audit.ts`, `components/audit/audit-fields.ts`.
- `prisma/schema.prisma` dan migrasi `20261130140000_health_premi_peserta`.
- `tests/health.test.ts`.

## Dampak

- **Database:** migrasi `20261130140000_health_premi_peserta` menambah kolom `placing_slips.health_premium` (JSONB, boleh NULL).
- **Env:** tidak ada.
- **Deploy:** migrasi jalan otomatis saat build (Vercel dan VPS).
- **Slip lain tidak berubah.** Slip Health lama tanpa tabel premi tetap seperti sebelumnya.
- **Belum:**
  - daftar nama peserta Health per orang; sejauh ini cukup jumlah per plan dan kategori;
  - Word export Cover Note belum memuat lampiran PREMIUM CALCULATION dan tabel manfaat.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 485 lolos. Tes baru (`tests/health.test.ts`):
  - 47 baris proposal MAG menghasilkan total per produk dan total keseluruhan yang sama persis dengan proposal (762 peserta), termasuk premi per orang setelah loading;
  - interest dan baris premi flat dari tabel (id dan deductible baris lama tetap), Health tanpa sum insured, kolom tabel manfaat Plan 1–4;
  - baca Excel: judul, angka berpemisah, persen, rumus, baris total dilewati, pesan baris salah;
  - aturan release dan pembersihan tabel tersimpan.
- **Lokal, Playwright:** slip Health "PT SALAM PACIFIC INDONESIA LINES".
  - Upload perhitungan premi 47 baris dan tabel faedah 20 baris dari Excel.
  - Form: total 5.677.396.650 dan 762 peserta.
  - Cetak Placing Slip:
    - Interest "762 participants" tanpa nilai;
    - premi per produk;
    - PREMIUM CALCULATION sama dengan proposal;
    - SCHEDULE OF BENEFITS Plan 1–4 dalam satu halaman.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
