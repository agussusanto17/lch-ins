# Report Finance & Accounting di satu halaman Report

- **Tanggal:** 2026-12-18
- **Branch:** `fix/report-finance-accounting-satu-halaman`
- **PR:** (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Harry menandai kartu Produksi OJK dan Laporan MOM di halaman Report, dengan permintaan supaya keduanya masuk menu finance dan accounting. PR #367 mengartikannya sebagai menu baru di sidebar (Report Finance dan Report Akuntansi). Akibatnya Produksi OJK, Laporan MOM, dan Reserve Basis Bulanan hilang dari halaman Report, dan Harry mengira akunnya tidak punya akses, padahal sudah Admin.

Agus, 18 Desember 2026: "jangan menu kiri, kita rapihkan yang seharusnya". Yang dimaksud adalah kelompok di halaman Report.

## Yang berubah

- Halaman Report (`/report-excel`) punya tiga kelompok: **Produksi**, **Klaim**, dan **Finance & Accounting**. Kelompok terakhir berisi Reserve Basis Bulanan, Laporan MOM, dan Produksi OJK (LR 01 & LR 02).
- Menu sidebar Report Finance dan Report Akuntansi dihapus, beserta halaman `/finance/reports` dan `/accounting/reports`.
- Kelompok Finance & Accounting hanya tampil untuk **Admin, Finance, Accounting, dan Direksi**, sama dengan batas di #367. Role lain juga ditolak di server saat meminta report itu.
- Isi file Excel tidak berubah.

## File utama

- `lib/report-catalog.ts`: kelompok `Finance & Accounting`, penanda `finance`, dan `visibleReports` tanpa pilihan menu.
- `lib/access.ts`: `canSeeReportFinance`, sejajar dengan `canSeeReportClaims`. Baris `/finance/reports` dan `/accounting/reports` di `ACCESS_MATRIX` dihapus.
- `app/(app)/reports/actions.ts`: `productionRecapAction` menolak report Finance & Accounting untuk role lain.
- `components/layout/nav-items.ts` dan `components/layout/app-topbar.tsx`: menu dan label breadcrumb kedua halaman dihapus.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah tambahan.

## Verifikasi

- `npx tsc --noEmit`, `npm run build`, dan eslint file yang berubah: lolos. `node --import tsx --test tests/*.test.ts`: 564 lolos, 0 gagal.
- Server produksi lokal dengan sesi uji sementara (sudah dihapus), lima jenis role:
  - Marketing + Teknik + Admin: tiga kelompok, delapan report.
  - Finance: Produksi serta Finance & Accounting.
  - Marketing dan Klaim: Produksi dan Klaim. Teknik: Produksi saja. Ketiganya ditolak server saat meminta Reserve Basis, Laporan MOM, dan Produksi OJK.
- `/finance/reports` dan `/accounting/reports` menjawab 404, dan menunya tidak ada lagi di sidebar.
- Browser lokal: Reserve Basis, Laporan MOM, dan Produksi OJK terunduh dari halaman Report.

## Catatan untuk yang melanjutkan

- **Report finance atau accounting berikutnya masuk kelompok ini**, bukan menu sidebar. Catatan ini menggantikan `report-finance-dan-akuntansi-2026-12-18.md` (#367) dan saran "route sendiri" di `report-operational-2026-11-09.md`.
- Role ganda mengikuti role paling longgar, jadi Admin saja sudah cukup untuk melihat semua kelompok.
- Batas role ini berlaku per report. Rekap Produksi tetap terbuka untuk Marketing, Teknik, dan Klaim, dan file itu juga memuat pendapatan per polis (COMM, EF, margin).
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
