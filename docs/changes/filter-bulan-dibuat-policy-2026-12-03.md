# Filter bulan dan tahun dibuat di Policy Database

- **Tanggal:** 2026-12-03
- **Branch:** `feat/filter-tanggal-dibuat-polis`
- **PR:** #<nomor> (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Agus, 3 Desember 2026, dengan tangkapan layar Policy Database dan panah di ruang kosong antara filter Semua berkas dan Export: "ini ditambahkan filter bulan dan tahun dibuat".

## Yang berubah

- **Filter baru di sebelah Semua berkas:**
  - Pilihan awalnya **Semua bulan dibuat**. Di bawahnya ada pilihan setahun ("Tahun 2026") dan per bulan ("Desember 2026"), yang terbaru lebih dulu.
  - Hanya bulan yang punya polis yang tampil.
  - Satu dropdown dipakai untuk bulan dan tahun, supaya muat satu baris di layar Agus dan tidak ada pilihan yang kosong.
- **Yang dipakai adalah tanggal polis dicatat di sistem (WIB),** bukan periode polis. Polis hasil upload memakai tanggal upload-nya. Tombolnya menulis "Dibuat Des 2026" supaya tidak terbaca sebagai periode, kolom lain di tabel yang sama.
- **Berlaku bersama filter lain:** jumlah di tab tipe, Export, dan Print mengikuti hasil saringan.

## File utama

- `lib/created-period.ts` (baru): pilihan filter, penyaringan, dan teks tombol.
- `components/policies/policy-database.tsx`: filternya.
- `lib/server/policies.ts` dan `lib/data/types.ts`: tanggal dibuat (`createdDate`) di data polis. Form dan upload polis tidak mengirimnya.
- `lib/date.ts`: `wibDate`, dipindah dari `lib/server/production-recap.ts` supaya kedua tempat memakai fungsi yang sama.
- `tests/created-period.test.ts` (baru).

## Dampak

- **Database:** tidak ada. Kolom `created_at` sudah ada.
- **Env:** tidak ada.
- **Deploy:** tanpa migrasi. Setelah merge, sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 521 lolos. Empat tes baru mencakup pilihan filter, penyaringan, teks tombol, dan pergantian hari serta tahun di WIB.
- **Browser lokal,** database berisi 30 polis:
  - Oktober 2026 menampilkan 14 polis dan November 2026 menampilkan 16, sama dengan query database sampai jumlah per tipe.
  - Gabungan dengan pencarian "SIT/RNW" menampilkan 2 polis, sama dengan database.
  - Pada lebar konten 1296 px, seperti layar Agus, semua filter muat satu baris. Di layar HP tidak ada scroll samping.
  - Sesi uji dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Tanggal dibuat belum tampil di tabel maupun di export.** Kalau LCH ingin melihatnya, tambahkan kolom.
- **Filter bulan produksi (tanggal mulai polis) belum ada.** Polis hasil upload rekap Januari–Juni akan masuk bulan upload-nya di filter ini, bukan bulan produksinya.
