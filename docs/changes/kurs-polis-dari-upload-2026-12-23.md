# Kurs per polis dari kolom rate upload

- **Tanggal:** 2026-12-23
- **Branch:** `feat/kurs-dari-rekap`
- **PR:** (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Lanjutan `upload-polis-rekap-finance-2026-12-23.md` (PR #376). Tim finance LCH akan mencocokkan Rekap Produksi dan laporan Produksi OJK Januari–Maret 2026 dengan rekap mereka.

Semua report memakai kurs tetap (USD 16.200, SGD 12.050, EUR 17.600), dan mata uang lain dihitung 1:1. Rekap finance memakai kurs transaksi yang berbeda antar polis, juga di bulan yang sama. Dengan kurs tetap, premi Rupiah tiga bulan itu lebih kecil sekitar 2,7% dari rekap finance.

## Yang berubah

- **Upload membaca kolom `rate`** dan menyimpannya di polis: nilai Rupiah untuk 1 unit mata uang polis. Sebelumnya kolom ini abu-abu dan diabaikan.
  - Kosong atau 0: kurs tetap report, seperti sebelumnya.
  - Mata uang tanpa kurs tetap (misalnya JPY) wajib berisi rate. Sebelumnya diterima dan nilainya terhitung 1:1.
  - IDR: 1 atau kosong.
  - Ditolak bila lebih dari dua kali atau kurang dari separuh kurs tetap. "16.786" yang diketik di Excel berbahasa Inggris terbaca 16,786, dan nilai Rupiahnya jadi seribu kali lebih kecil di semua report.
  - Satu polis satu kurs: rate yang berbeda antar baris satu polis ditolak.
- **Semua nilai Rupiah polis memakai kurs itu:** Rekap Produksi (Excel dan PDF), Per Polis, Produksi OJK, Reserve Basis, Laporan MOM, Loss Ratio, form accrual, Report Operational, Dashboard, dan Policy Database.
- Polis tanpa kurs sendiri, termasuk semua polis dari slip dan polis yang sudah ada, tetap memakai kurs tetap report. Angkanya tidak berubah.
- Form polis menampilkan kursnya di bawah Mata Uang. Mengganti mata uang polis menghapus kurs itu.
- Keterangan di Produksi OJK, Laporan MOM, dan Reserve Basis menyebut kurs yang dipakai. Dasar periodenya juga dibetulkan dari "tanggal mulai polis" menjadi "bulan produksi", sesuai cut off tanggal 5.

## File utama

- `lib/calc.ts`: `policyRate` dan `policyIdr`, satu-satunya aturan kurs polis.
- `lib/policy-import.ts`: `parseRate`.
- `lib/production-recap.ts`, `lib/ojk-production.ts`, `lib/loss-ratio-report.ts`, `lib/loss-ratio.ts`, `lib/data/analytics.ts`: memakai `policyRate`.

## Dampak

- **Database:** migrasi `20261223100000_policy_exchange_rate` menambah kolom `policies.exchange_rate` yang boleh kosong. Data lama tidak berubah.
- **Env:** tidak ada.
- **Deploy:** migrasi jalan otomatis saat build. Merge setelah PR #376, lalu sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint untuk file yang diubah, dan `npm run build` lolos.
- `node --import tsx --test tests/*.test.ts`: 610 lolos. Tes baru di `tests/policy-exchange-rate.test.ts`: kurs tiap polis di semua report, kolom OC yang tetap mata uang polis, rate salah ketik, dan Rekap Produksi yang diupload lagi menghasilkan kurs yang sama.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Klaim tetap memakai kurs tetap report.** Tanggal dan kurs pembayaran klaim belum dicatat.
- Kurs hanya bisa diisi lewat upload, belum lewat form polis. Untuk mengoreksi kurs satu polis, hapus polisnya lalu upload lagi.
- Endorsement tidak mewarisi kurs polis induknya, karena rekap finance memakai kurs bulan pembukuan tiap baris.
