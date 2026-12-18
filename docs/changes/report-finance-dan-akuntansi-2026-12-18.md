# Pemindahan Report Finance dan Akuntansi ke menu masing-masing

- **Tanggal:** 2026-12-18
- **Branch:** `feat/report-finance-accounting`
- **PR:** # (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Antigravity

## Latar belakang

Di halaman **Report** (`/report-excel`), kartu **Produksi OJK (LR 01 & LR 02)** masih berada di bagian Produksi, sedangkan bagian **Finance** (**Reserve Basis Bulanan** dan **Laporan MOM**) masih berada di menu Report umum. Seluruh report tersebut masih memakai aturan akses `/reports`, sehingga bisa dilihat oleh Marketing, Teknik, dan Klaim.

User meminta agar report yang ditandai tersebut dipindahkan keluar dari halaman Report ke menu **Finance** dan **Akuntansi** di sidebar, dan aksesnya dibatasi hanya untuk **Admin, Finance, Accounting, dan Direksi**.

## Yang berubah

- **Menu sidebar Finance mendapat sub-menu `Report Finance` (`/finance/reports`):**
  - Menampilkan **Reserve Basis Bulanan** dan **Laporan MOM**.
- **Menu sidebar Akuntansi mendapat sub-menu `Report Akuntansi` (`/accounting/reports`):**
  - Menampilkan **Produksi OJK (LR 01 & LR 02)**.
- **Halaman Report (`/report-excel`):**
  - Hanya menampilkan grup **Produksi** (**Rekap Produksi**, **Rekap Produksi Versi 2**) dan **Klaim** (**Statistik Klaim per Status**, **Loss Ratio per Asuransi**, **Loss Ratio Akun per Asuransi**).
- **Hak akses & server action:**
  - `/finance/reports` dan `/accounting/reports` di `ACCESS_MATRIX` hanya terbuka untuk **Admin, Finance, Accounting, dan Direksi** (Marketing, Teknik, Klaim, dan Policy Admin ditolak).
  - `productionRecapAction` memverifikasi izin akses sesuai `reportId` yang diminta.
- **Breadcrumb topbar:**
  - Menambahkan label penuh untuk `/finance/reports` (`Report Finance`) dan `/accounting/reports` (`Report Akuntansi`) agar segmen `reports` tidak terbaca sebagai `Report Operational`.

## File utama

- `lib/report-catalog.ts`: menambah properti `menu`, memindahkan `reserve-basis` & `laporan-mom` ke `/finance/reports` dan `produksi-ojk` ke `/accounting/reports`, serta memfilter `visibleReports` per `menu`.
- `lib/access.ts`: menambah baris `/finance/reports` dan `/accounting/reports` di `ACCESS_MATRIX`.
- `app/(app)/finance/reports/page.tsx`: halaman baru **Report Finance**.
- `app/(app)/accounting/reports/page.tsx`: halaman baru **Report Akuntansi**.
- `app/(app)/report-excel/page.tsx`: meneruskan `menu="/report-excel"` ke `ReportCatalog`.
- `app/(app)/reports/actions.ts`: pengecekan akses `productionRecapAction` berdasarkan `reportId`.
- `components/reports/report-catalog.tsx`: mendukung prop `menu`, meneruskan `reportId` ke server action, dan memuat `useFormOptions` hanya saat pilihan asuransi dipakai.
- `components/layout/nav-items.ts`: menambah menu `Report Finance` di grup Finance dan `Report Akuntansi` di grup Akuntansi.
- `components/layout/app-topbar.tsx`: menambah label breadcrumb dan `PAGES` untuk `/finance/reports` dan `/accounting/reports`.
- `tests/report-catalog.test.ts` & `tests/access.test.ts`: memperbarui tes katalog report dan matriks akses.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah tambahan.

## Verifikasi

- `npx eslint` pada seluruh file yang diubah/dibuat: lolos (0 error).
- `npx tsc --noEmit`: lolos (0 error).
- `npx tsx --test tests/*.test.ts`: 559/559 tes lolos.
- `npm run build`: lolos sukses (`/finance/reports`, `/accounting/reports`, dan `/report-excel` terbangun).

## Catatan untuk yang melanjutkan

- Menu **Report Operational** (`/reports`) dan **Report** (`/report-excel`) tetap terbuka untuk Finance dan Accounting (Lihat) agar kedua role tetap dapat mengunduh **Rekap Produksi** dan melihat grafik produksi.
- Halaman placeholder **Laporan Keuangan** (`/accounting/statements`, `soon: true`) tidak diubah dan tetap menunggu format neraca/laba rugi.
