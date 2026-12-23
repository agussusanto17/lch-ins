# Kurs dan source per polis dari upload

- **Tanggal:** 2026-12-23
- **Branch:** `feat/kurs-source-dari-rekap`
- **PR:** (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Lanjutan `upload-polis-rekap-finance-2026-12-23.md` (PR #376). Tim finance LCH akan mencocokkan Rekap Produksi dan laporan Produksi OJK Januari–Maret 2026 dengan rekap mereka.

Dua kolom rekap mereka diabaikan upload, jadi angkanya tidak akan cocok:

1. **Kurs.** Semua report memakai kurs tetap (USD 16.200, SGD 12.050, EUR 17.600), dan mata uang lain dihitung 1:1. Rekap finance memakai kurs transaksi yang berbeda antar polis, juga di bulan yang sama. Dengan kurs tetap, premi Rupiah tiga bulan itu lebih kecil sekitar 2,7% dari rekap finance.
2. **Source (entitas LCH).** Polis dari upload tidak punya placing slip, jadi source-nya diambil dari cabang klien. Tertanggung yang belum ada di Database Klien selalu jadi LCH-ID, padahal sebagian polis di rekap finance milik LCH Singapore. Laporan MOM ikut salah membagi pendapatan kedua entitas.

Data sebanyak itu tidak bisa diulang dengan mudah karena polis dihapus satu per satu, jadi kedua kolom ini perlu terbaca sejak upload pertama.

## Yang berubah

### Kurs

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

### Source

- **Upload membaca kolom `Group New Source Rev`**, yang sebelumnya abu-abu dan diabaikan. Isinya kode Source di Master Data (LCH-ID, LCH-SG), "kode - nama" seperti yang ditulis Rekap Produksi, atau nama persis.
  - Nama yang hanya mirip ditolak, karena nama kedua entitas hampir sama. Begitu juga kode source dari asuransi.
  - Satu polis satu source: isian yang berbeda antar baris satu polis ditolak.
- Urutan source di report: Source placing slip, isian polis, isian polis induk, lalu cabang klien. Polis dari slip dan polis lama tidak berubah.
- Form polis punya isian Source untuk polis tanpa placing slip, supaya isian dari upload bisa dikoreksi. Isian ini tetap terbuka setelah bulan produksinya ditutup, seperti Klasifikasi OJK. Renewal dan endorsement baru mengikuti polis induknya.

## File utama

- `lib/calc.ts`: `policyRate` dan `policyIdr`, satu-satunya aturan kurs polis.
- `lib/policy-import.ts`: `parseRate` dan `matchSource`.
- `lib/server/production-recap.ts`: urutan source polis.
- `lib/production-recap.ts`, `lib/ojk-production.ts`, `lib/loss-ratio-report.ts`, `lib/loss-ratio.ts`, `lib/data/analytics.ts`: memakai `policyRate`.

## Dampak

- **Database:** dua migrasi menambah kolom yang boleh kosong di `policies`: `20261223100000_policy_exchange_rate` (`exchange_rate`) dan `20261223150000_policy_source` (`source_id`). Data lama tidak berubah.
- **Env:** tidak ada.
- **Deploy:** migrasi jalan otomatis saat build. Merge setelah PR #376, lalu sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint untuk file yang diubah, dan `npm run build` lolos.
- `node --import tsx --test tests/*.test.ts`: 617 lolos. Tes baru:
  - `tests/policy-exchange-rate.test.ts`: kurs tiap polis di semua report, kolom OC yang tetap mata uang polis, rate salah ketik, dan Rekap Produksi yang diupload lagi menghasilkan kurs yang sama;
  - `tests/policy-source.test.ts`: isian yang dikenali dan ditolak, Rekap Produksi yang diupload lagi menghasilkan source yang sama, dan pembagian di Laporan MOM.
- Uji penuh di database salinan lokal: rekap tiga bulan diubah ke format Per Polis dan diupload lewat dialog (15.128 baris, 14.764 record, sekitar 6 menit).
  - Premi dan komisi Rekap Produksi sama dengan file untuk tiap akun, tiap bulan, dan tiap source, dengan selisih pembulatan di bawah Rp 5.000.
  - Dengan 14.764 record, Produksi OJK terunduh dalam 2,5 detik dan Rekap Produksi Excel 6 detik. Halaman Dashboard, Policy Database, dan Report Operational mengirim sekitar 26 MB per buka (1 MB setelah dikompres), dibuka dalam 1,5 detik di server lokal.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Dashboard, Policy Database, dan Report Operational memuat semua polis sekaligus.** Untuk satu kuartal masih layak. Sebelum data satu tahun penuh masuk, ketiganya perlu mengambil data per halaman atau ringkasan dari server.
- **PDF Rekap Produksi tiga bulan untuk semua akun tidak praktis** (sekitar 900 halaman). Pakai Excel, atau PDF per akun.
- Kolom spil/non spil mengikuti tanda SPIL Program klien, jadi polis milik klien SPIL sendiri (kapal, gedung) juga tertulis SPIL.
- **Klaim tetap memakai kurs tetap report.** Tanggal dan kurs pembayaran klaim belum dicatat.
- Kurs hanya bisa diisi lewat upload, belum lewat form polis. Untuk mengoreksi kurs satu polis, hapus polisnya lalu upload lagi.
- Endorsement tidak mewarisi kurs polis induknya, karena rekap finance memakai kurs bulan pembukuan tiap baris.
