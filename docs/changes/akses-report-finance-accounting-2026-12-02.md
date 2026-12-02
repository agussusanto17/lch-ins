# Menu Report bisa dibuka Finance dan Accounting

- **Tanggal:** 2026-12-02
- **Branch:** `feat/akses-report-finance-accounting`
- **PR:** #<nomor> (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

- Report Reserve Basis Bulanan dan Laporan MOM (#301, #314) dibuat untuk Finance. Bu Tresna, yang menyiapkan Laporan MOM, terdaftar dengan role Accounting.
- Di matriks hak akses, menu Report dan Report Operational masih Tidak untuk Finance dan Accounting:
  - matriks LCH 21 Oktober dan #112 membuka Report hanya untuk Admin dan Teknik;
  - #197 lalu menambah Lihat untuk Marketing, Klaim, dan Direksi.
- Akibatnya kedua role itu tidak melihat menu Report dan tidak bisa mengunduh report mereka sendiri.
- Celah ini ketemu saat membahas upload rekap produksi Finance (contoh Januari–Juni 2026 dari Harry). Agus, 2 Desember 2026: "kita kerjakan ini dulu".

## Yang berubah

- **Baris `/reports` (Report Operational) dan `/report-excel` (Report) di matriks hak akses:**
  - Finance dan Accounting menjadi **Lihat**: menu tampil, halaman bisa dibuka, dan report bisa diunduh. Halaman report tidak punya aksi ubah, jadi Lihat sudah cukup untuk filter, print, dan export.
  - Role lain tidak berubah: Admin dan Teknik Kelola; Marketing, Klaim, dan Direksi Lihat; Policy Admin Tidak.
- **Report yang tampil untuk Finance dan Accounting:**
  - Rekap Produksi dan Produksi OJK (grup Produksi);
  - Reserve Basis Bulanan dan Laporan MOM (grup Finance).
- **Report klaim tetap tertutup untuk kedua role:**
  - Statistik Klaim, Loss Ratio per Asuransi, dan Loss Ratio Akun per Asuransi tidak tampil;
  - di Report Operational, tab Klaim tidak tampil.
  - `canSeeReportClaims` tidak berubah: hanya Admin, Marketing, Klaim, dan Direksi.

## File utama

- `lib/access.ts`: baris `/reports` dan `/report-excel`.
- `tests/access.test.ts`: matriks kedua menu, akses Lihat untuk Finance dan Accounting, dan aturan klaim untuk keduanya.
- `tests/report-catalog.test.ts`: report yang tampil untuk Finance, Accounting, dan Policy Admin.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tanpa migrasi. Setelah merge, sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, `node --import tsx --test tests/*.test.ts`, dan `npm run build`: lolos.
- **Panel browser lokal, user "Finance LCH" (role finance)** dengan sesi login sementara:
  - sidebar menampilkan Report dan Report Operational;
  - halaman Report berisi grup Produksi (Rekap Produksi, Produksi OJK) dan Finance (Reserve Basis Bulanan, Laporan MOM), tanpa grup Klaim;
  - Reserve Basis Bulanan Desember 2026 terunduh ("terunduh 1 akun"), jadi server action ikut mengizinkan;
  - Report Operational terbuka dengan tab Produksi Polis dan Polis, tanpa Klaim.
- **User lokal "ACCOUNTING LCH"** diarahkan ke Ganti Kata Sandi karena akun itu wajib ganti sandi saat login pertama. Sandinya tidak diubah. Akses Accounting dicek lewat tes karena aturannya sama dengan Finance.
- Sesi uji dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Matriks di Sheet Hak Akses LCH** (`documents/Hak Akses Pengguna LCH.xlsx`) belum ikut diperbarui, sama seperti perubahan #197.
- **Upload rekap produksi Finance belum dibuat.** Rencananya halaman sendiri di menu Report:
  - Finance, Accounting, dan Admin bisa upload;
  - role lain yang membuka Report hanya Lihat.
  Halaman itu nanti butuh baris matriks sendiri dengan Kelola untuk Finance dan Accounting.
