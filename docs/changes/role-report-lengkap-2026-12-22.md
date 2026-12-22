# Role Report Lengkap: Excel Rekap Produksi hanya untuk role khusus

- **Tanggal:** 2026-12-22
- **Branch:** `feat/role-rekap-lengkap`
- **PR:** #<nomor>
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Agus, 22 Desember 2026, dengan screenshot halaman Report yang dilihat Admin:

- Rekap Produksi (Excel format lengkap) disembunyikan, hanya untuk user dan peran khusus.
- Rekap Produksi Versi 2 diganti nama menjadi Rekap Produksi dan hanya tampil sebagai PDF, tanpa pilihan format.
- Tampilan Admin yang sekarang pindah ke peran dan user baru; perannya dibuatkan.

## Yang berubah

- **Role baru Report Lengkap** (`report_full`), dipilih di menu Pengguna seperti role lain. Role ini:
  - hanya membuka Dashboard, Report, dan Report Operational, semuanya Lihat;
  - melihat semua kelompok report seperti Admin sebelum perubahan ini, termasuk Klaim dan Finance & Accounting;
  - bisa ditambahkan ke role lain. Contohnya Admin + Report Lengkap punya semua menu Admin dan Excel lengkapnya.
- **Halaman Report, kelompok Produksi:**

  | Role | Yang tampil |
  | --- | --- |
  | Report Lengkap | Rekap Produksi (Excel) dan Rekap Produksi Versi 2 (Excel atau PDF), sama seperti yang dilihat Admin sebelumnya |
  | Role lain, termasuk Admin | Satu report bernama Rekap Produksi, langsung membuka PDF versi 2 tanpa pilihan format |

- **Judul di PDF dan nama filenya mengikuti nama report di menu user yang membuka:** `rekap-produksi-<mulai>-sd-<akhir>` untuk role lain, dan tetap `rekap-produksi-v2-<mulai>-sd-<akhir>` untuk Report Lengkap. Role itu juga punya Excel Rekap Produksi yang angkanya berbeda (EF MAG tidak ditulis sebagai komisi), jadi nama filenya tidak boleh sama.
- **Pembatasan berlaku di server, bukan hanya di tampilan.** `productionRecapAction`, sumber data Excel, sekarang menolak role lain. Sebelumnya, semua role dengan akses menu Report bisa mengambil data lengkapnya dengan memanggil action itu tanpa `reportId` atau dengan id report lain. Sekarang `reportId` wajib, dan data hanya diberikan untuk report yang menyusun Excel darinya.
- **Teks yang ikut disesuaikan:**
  - Upload polis dan sheet Petunjuk di template-nya: polis dobel diarahkan ke Report Operational, karena PDF tidak punya kolom Cek Dobel. Aturan tandanya sama (`duplicateFlags`).
  - Upload polis: sheet Per Polis disebut berasal dari Excel Rekap Produksi.
  - Form polis, isian Polis Nota EF MAG: "Rekap Produksi versi 2" menjadi "PDF Rekap Produksi".
  - Petunjuk yang menyebut kolom atau angka yang hanya ada di Excel sekarang menulis "Excel Rekap Produksi", karena bagi role lain Rekap Produksi berarti PDF. Letaknya di form polis (margin, model pembayaran premi, referral fee), placing slip (sharing komisi, referral fee), Sub akun EF di Master Data, dan sheet Keterangan Laporan MOM dan Reserve Basis. Untuk dua report itu bedanya nyata: komisi di PDF sudah termasuk EF MAG, jadi angkanya tidak bisa dicocokkan ke PDF.
  - Keterangan halaman Report: "unduh Excel atau buka PDF-nya".

## File utama

- `lib/access.ts`: role baru, kolom ke-9 matriks hak akses, dan `canDownloadFullRecap`.
- `lib/report-catalog.ts`: `fullRecap` dan `pdfView` di definisi report, `reportForRoles` (report seperti yang dilihat role), dan `recapDataDenied` (aturan pengambilan data).
- `app/(app)/reports/actions.ts`: `productionRecapAction` memakai `recapDataDenied`.
- `app/(print)/reports/print/rekap-produksi-v2/page.tsx`: judul dan nama file PDF per role.
- `components/reports/report-catalog.tsx`: kartu dan dialog report PDF tanpa pilihan format.
- `components/users/user-role-badge.tsx`: warna badge role baru.

## Dampak

- **Database:** tidak ada migrasi. `users.roles` berupa daftar kode, dan kodenya divalidasi dari `lib/access.ts`. Seed role ditambah satu baris.
- **Env:** tidak ada.
- **Deploy:** sinkronkan fork setelah merge. **Begitu live, belum ada user yang bisa mengunduh Excel Rekap Produksi** sampai Admin memberi role Report Lengkap di menu Pengguna. Role berlaku tanpa login ulang, cukup muat ulang halaman.

## Verifikasi

- `node --import tsx --test tests/*.test.ts`: 590 lolos, 0 gagal. Tujuh tes baru: menu yang terbuka untuk Report Lengkap, gabungannya dengan role lain, Excel lengkap hanya untuk role itu (Admin pun tidak), warna badge tiap role berbeda, isi kelompok Produksi per role, nama report di PDF per role, dan pengambilan data rekap per report.
- `npx tsc --noEmit`, `eslint` untuk file yang berubah, dan `npm run build` lolos.
- Dicoba di browser dengan hasil build dan database lokal, periode 2026:
  - **Admin dan Marketing** melihat satu report Rekap Produksi. Dialognya tanpa pilihan format, dan PDF-nya berjudul Rekap Produksi dengan nama file `rekap-produksi-<mulai>-sd-<akhir>`.
  - **User baru dengan role Report Lengkap**, dibuat lewat menu Pengguna: menunya hanya Dashboard, Report, dan Report Operational. Excel Rekap Produksi (3 sheet) dan Versi 2 (2 sheet) terunduh, dan PDF-nya tetap berjudul Rekap Produksi Versi 2.
  - **Admin + Report Lengkap** melihat semua menu Admin dan kedua report itu. Role-nya ditambahkan lewat Edit Pengguna, juga ke akun sendiri, dan berlaku tanpa login ulang.
  - **Role diganti saat halaman Report masih terbuka:** unduhan Excel ditolak server. Panggilan langsung ke action tanpa jenis report atau dengan jenis karangan juga ditolak, begitu juga report Finance & Accounting untuk Marketing. Admin tetap bisa mengunduh Reserve Basis.

## Catatan untuk yang melanjutkan

- **Admin bisa memberi role ini ke siapa pun, termasuk dirinya sendiri**, karena Admin yang mengelola pengguna. Pemberiannya tercatat di Audit Trail. Kalau LCH mau lebih ketat, pemberian role ini perlu dibatasi di `createUser` dan `updateUser` (`lib/server/users.ts`).
- **Export Excel lain tidak dibatasi.** Export di Policy Database memuat brokerage, additional fee, margin, dan referral fee per polis, dan tetap terbuka untuk role yang bisa membuka menu itu. Begitu juga export di Report Operational.
- Reserve Basis, Laporan MOM, dan Produksi OJK menyusun Excel di browser dari data rekap yang sama. Role kelompok Finance & Accounting tetap menerima data itu di browser, walaupun tidak punya tombol Excel Rekap Produksi.
- Daftar Peran Pengguna di Master Data (`lookup_values`) hanya diisi seed dan tidak dipakai untuk validasi, jadi role ini belum tentu muncul di sana, sama seperti Direksi dan Policy Admin.
- Matriks di Sheet Hak Akses LCH belum ikut diperbarui.
- Lanjutan dari `rekap-produksi-versi-2-2026-12-04.md` dan `rekap-produksi-v2-pdf-2026-12-22.md`.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
