# Sum insured dan model pembayaran premi di Rekap Produksi

- **Tanggal:** 2026-12-04
- **Branch:** `feat/rekap-sum-insured-pembayaran-premi`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Permintaan Harry yang diteruskan Agus (4 Desember 2026):

- "Tambah kolom sum insured di report"
- "keterangan premi direct asuransi atau via LCH"

Ini PR pertama dari tiga PR bertumpuk untuk permintaan yang sama. PR berikutnya: Rekap Produksi versi 2 (EF MAG jadi komisi atas nama polis lain, EF non-MAG jadi O/I-SPONSORSHIP), lalu cut off produksi tanggal 5 bulan berikutnya.

Sebelumnya Rekap Produksi tidak punya kolom sum insured sama sekali. Polis juga tidak mencatat apakah premi dibayar klien lewat rekening LCH atau langsung ke asuransi. Lookup `payment_model` ("Via rekening LCH", "Langsung ke asuransi") sudah ada di Master Data sejak awal, tapi baru dipakai Debit Note (Bagian B).

## Yang berubah

- **Polis: isian baru Model Pembayaran Premi.**
  - Pilihannya dari Master Data > Model Pembayaran Premi.
  - Tampil di form polis Baru dan Renewal, di sebelah Tanggal Premi Dibayar. Renewal dari Policy Database menyalin pilihan polis sebelumnya.
  - Endorsement, pembatalan, dan deklarasi tidak menyimpan isian sendiri; report memakai pilihan polis induknya.
  - Kolom baru di export Policy Database. Riwayat perubahan menampilkan namanya ("Model pembayaran premi").
  - Labelnya sengaja **Model Pembayaran Premi**, sama dengan nama di Master Data, karena "Pembayaran Premi" sudah dipakai untuk pilihan Sekaligus/Installment.
- **Rekap Produksi (sheet format LCH).** Tiga kolom sistem baru di ujung, sebelum Cek Dobel: `Sum_Insured_OC`, `Sum_Insured` (IDR), dan `Model Pembayaran Premi`. 49 kolom contoh LCH tidak bergeser.
  - Sum insured ditulis seperti premi: hanya di baris COMM, dan untuk polis installment hanya di baris cicilan pertama. Sum insured tidak dibagi per cicilan.
  - Model Pembayaran Premi ditulis di semua baris polis.
- **Sheet Per Polis.** Kolom `Model Pembayaran Premi` setelah Group New Source Rev, lalu `Sum_Insured_OC` dan `Sum_Insured_IDR` sebelum Premium_Gross_OC.
- **Sheet Keterangan:** dua paragraf baru untuk kolom-kolom itu.
- **Upload Per Polis.**
  - Kolom `Model Pembayaran Premi` dibaca untuk NEW dan RENEWAL: nama atau kode Master Data, juga singkatan "Via LCH" dan "Direct"/"Langsung".
  - Isian yang tidak dikenal menggagalkan barisnya dengan pesan berisi pilihan yang ada. Kosong berarti belum diisi. Di ENDORSE, CANCEL, dan deklarasi isian ini diabaikan.
  - Kolom `Sum_Insured_OC`/`Sum_Insured_IDR` dari export Per Polis diabaikan, tidak lagi ditolak sebagai "kolom nilai tidak dikenal". Sum insured polis tetap diambil dari kolom TSI.
  - Template upload tidak memuat kedua kolom itu, jadi hanya ada satu kolom sum insured (TSI). Petunjuk TSI sekarang menyebut nilainya 100%, bukan bagian asuransi.

## Asumsi

- **Sum insured di report = bagian asuransi sesuai share** (TSI polis × share). Rekap Produksi dan Per Polis ditulis satu baris per asuransi dengan premi per share, jadi sum insured mengikuti supaya kolomnya bisa dijumlah (pivot) tanpa dobel.
  - Endorsement dan pembatalan berisi tambahan atau pengurangan UP, sesuai isian polisnya. Deklarasi MOP berisi nilai deklarasi.
  - Kalau Harry ingin TSI 100% polis di setiap baris, yang perlu diubah adalah `sumInsured` di `insurerLines` (`lib/production-recap.ts`).
- **Polis lama tidak diisi otomatis.** Data lama tidak menyimpan informasi ini, jadi kolomnya kosong sampai diisi di form polis. Polis yang tercatat otomatis dari CI juga kosong.

## File utama

- `prisma/schema.prisma`, `prisma/migrations/20261204110000_policy_payment_model/`: kolom `policies.payment_model_id` (FK ke `lookup_values`, ON DELETE SET NULL).
- `lib/server/policies.ts`: simpan dan validasi pilihan (hanya Baru dan Renewal), opsi form `paymentModels`, audit.
- `app/(app)/policies/actions.ts`: validasi form dan upload.
- `components/policies/policy-form.tsx`, `components/policies/policy-database.tsx`: isian form, salin saat renewal, kolom export, konteks upload.
- `lib/production-recap.ts`, `lib/server/production-recap.ts`: kolom Rekap Produksi dan Per Polis, model pembayaran dari polis induk.
- `lib/policy-import.ts`, `lib/server/policy-import.ts`: baca kolom upload, `matchPaymentModel`, template.
- `components/audit/audit-fields.ts`: label riwayat perubahan.
- Tes: `tests/production-recap.test.ts`, `tests/policy-import.test.ts`.

## Dampak

- **Database:** migrasi `20261204110000_policy_payment_model` menambah satu kolom nullable dan FK. Berjalan otomatis saat build; data lama tidak diubah.
- **Env:** tidak ada.
- **Deploy:** merge lalu sinkronkan fork. Migrasi ikut jalan saat build di Vercel dan VPS.
- **Report lain:** Reserve Basis, Laporan MOM, Loss Ratio, dan laporan OJK tidak berubah.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang diubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 532 lolos. Tes baru atau yang diubah:
  - Rekap: polis USD TSI 2.000.000 co-insurance 60/40 menghasilkan `Sum_Insured_OC` 1.200.000 dan 800.000 di baris COMM, 0 di baris EF, dan jumlahnya tepat TSI polis;
  - Rekap: polis installment 2 cicilan menulis sum insured hanya di cicilan 1;
  - Per Polis: sum insured per share dan model pembayaran;
  - upload: "Direct" terbaca `direct`, ENDORSE diabaikan, "Kartu kredit" ditolak dengan pesan pilihan Master Data, kolom `Sum_Insured_OC` tidak ditolak;
  - urutan header Rekap (56 kolom) dan Per Polis.
- **Cek lokal dengan sesi uji (Playwright, Chrome headless):**
  - Form edit polis 018/LCH-PLCMT/CI-MV/XI/2026 menampilkan Model Pembayaran Premi di sebelah Tanggal Premi Dibayar.
  - Pilih "Via rekening LCH" lalu Simpan: tersimpan di database, dan riwayat perubahan hanya mencatat field itu.
  - Rekap Produksi Jan–Nov 2026 untuk polis itu: baris NEW Astra 315.000.000 dan Sinar Mas 210.000.000 (share 60/40 dari 525.000.000).
  - Endorsement 019 (+35.000.000) dan pembatalan 020 (−560.000.000) ikut "Via rekening LCH" dari polis induk.
  - Export Excel: 56 kolom di sheet Rekap Produksi, 44 kolom di Per Polis, format angka `#,##0.00`.
- **Upload di server:** `importPolicyDrafts` dengan model `direct` menyimpan polis dengan pilihan "Langsung ke asuransi"; tanpa model tersimpan kosong.
- Data uji, isian sementara polis 018, audit-nya, dan sesi uji sudah dihapus atau dikembalikan.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- Pane browser Claude tidak bisa dipakai untuk uji form ber-login: cookie sesi uji hilang saat pindah halaman, dan halaman yang ditulis lewat `document.write` tidak ter-hydrate (error stream RSC). Uji interaksi dilakukan dengan Playwright + `context.addCookies`.
- Isian ini belum ada di placing slip/CI. Kalau Team LCH ingin mengisinya sejak slip, salin dari slip di `lib/policy-from-slip.ts` seperti field lain.
