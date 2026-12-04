# Cut off produksi tanggal 5 bulan berikutnya

- **Tanggal:** 2026-12-04
- **Branch:** `feat/cut-off-produksi`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Permintaan Harry yang diteruskan Agus (4 Desember 2026):

- Harry: "cut off produksi s/d tgl 5 bulan berikutnya".
- Agus: "Produksi itu ada cut off jadi hanya bisa direvisi perbulan s/d tgl 5 setiap bulan berikutnya."

Ini PR ketiga dari tiga PR bertumpuk untuk permintaan yang sama:

1. PR #356: sum insured dan model pembayaran premi.
2. PR #357: Rekap Produksi versi 2.
3. PR ini.

Sebelumnya report produksi memilih polis menurut tanggal mulai, dan polis bisa diubah atau dihapus kapan saja. Akibatnya angka bulan yang sudah dilaporkan masih bisa berubah.

Rekap LCH Januari–Juni 2026 dari Harry punya kolom bulan prod LCH. Isinya bulan pembukuan, bukan bulan tanggal mulai:

- hanya 46% baris yang bulan prod LCH-nya sama dengan bulan sdate;
- 39% jatuh satu bulan sesudahnya;
- kolom thn/mth sama dengan bulan prod LCH di 99% baris.

## Aturan

- **Setiap polis punya bulan produksi**, yaitu bulan pembukuannya.
- **Batas revisi:** bulan M ditutup sesudah tanggal 5 bulan M+1 (WIB). Contoh: November 2026 masih bisa direvisi sampai 5 Desember 2026, lalu ditutup mulai 6 Desember.
- **Polis baru** mendapat bulan tanggal mulainya. Ini berlaku untuk polis dari form, dari CI, renewal, endorsement, pembatalan, dan deklarasi; untuk endorsement dan pembatalan yang dipakai tanggal efektif, untuk deklarasi Date of Issue.
  - Kalau bulan itu sudah ditutup, polis masuk bulan terbuka paling awal.
  - Polis yang mulai bulan depan tetap di bulan mulainya.
  - Contoh untuk polis yang dicatat 4 Desember 2026:

    | Tanggal mulai | Bulan produksi |
    |---|---|
    | 15 Oktober 2026 | November 2026 |
    | 20 November 2026 | November 2026 |
    | 10 Desember 2026 | Desember 2026 |

- **Ubah polis:** bulan produksi tetap selama tanggal mulai masih di bulan yang sama. Kalau tanggal mulai pindah bulan, bulan produksi dihitung ulang dengan aturan polis baru.
- **Polis di bulan yang sudah ditutup:**
  - nilai polis dikunci, termasuk klien, tertanggung, tipe, periode, mata uang, nilai, brokerage, asuransi, dan cicilan;
  - polisnya tidak bisa dihapus;
  - yang masih bisa diubah: no. polis, berkas, tanggal premi dibayar, remarks, grouping insured, klasifikasi OJK, lokasi penempatan, model pembayaran premi, dan polis nota EF MAG;
  - koreksi nilai dibuat lewat endorsement atau pembatalan, yang masuk bulan terbuka;
  - Admin tetap bisa mengubah dan menghapus semuanya.
- **Server menerapkan aturan yang sama dengan form,** jadi kuncinya tidak bisa dilewati lewat request langsung.

## Yang berubah

- **Form polis:**
  - Polis di bulan yang sudah ditutup menampilkan banner kuning berisi bulan dan tanggal cut off-nya, ditambah daftar isian yang masih bisa diubah.
  - Isian nilai dinonaktifkan.
  - Simpan menampilkan "Isian administrasi polis diperbarui".
  - Di bawah tanggal mulai ada keterangan bulan produksi, misalnya "Bulan produksi November 2026, bisa direvisi sampai 05 Des 2026." Untuk bulan yang sudah lewat tertulis "(sudah ditutup)".
- **Upload Per Polis:**
  - Ada kolom opsional baru **year's** dan **bulan prod LCH**, dengan format yang sama seperti rekap LCH.
  - Kalau keduanya kosong, bulan produksi diisi otomatis. Kalau hanya salah satu yang diisi, baris ditolak.
  - Satu polis hanya boleh punya satu bulan produksi.
  - Bulan yang sudah ditutup ditolak, kecuali yang mengunggah Admin.
  - Sheet Petunjuk diperbarui.
- **Report yang memakai bulan produksi:** Rekap Produksi (versi 1 dan 2), Produksi OJK, Reserve Basis, dan Laporan MOM.
  - Polis dipilih menurut bulan produksinya. Periode sebagian bulan, misalnya 15–30 November, memuat seluruh produksi November.
  - Kolom thn, mth, year's, dan bulan prod LCH di Rekap Produksi berisi bulan produksi.
  - Sheet Per Polis mendapat kolom year's dan bulan prod LCH sesudah edate, jadi sekarang 46 kolom. Hasil export bisa diunggah ulang dengan bulan yang sama.
  - Sheet Rincian Produksi OJK mendapat kolom Bulan Produksi sesudah Tanggal Mulai. Polis yang dicatat terlambat bisa masuk triwulan berikutnya, dan kolom ini menjelaskan alasannya.
  - Sheet Keterangan rekap menjelaskan cut off.
  - Kartu di halaman Report menulis dasar tanggal "bulan produksi (cut off tanggal 5 bulan berikutnya)".
- **Report yang tidak berubah:** Report Operational, Loss Ratio, Statistik Klaim, dan filter bulan/tahun Policy Database (masih memakai tanggal dibuat).
- **Export Policy Database** mendapat kolom Bulan Produksi.
- **Riwayat perubahan** menampilkan label "Bulan produksi".

## Asumsi

- **Bulan produksi polis yang sudah ada diisi dengan bulan tanggal mulainya.** Untuk periode bulan penuh, report bulan-bulan lama tidak berubah.
  - Ini termasuk polis hasil upload Per Polis sebelum PR ini (misalnya upload 2 Desember). Kolom year's dan bulan prod LCH di file aslinya belum dibaca waktu itu.
- **Bulan yang sudah lewat langsung tertutup saat deploy.** Per 4 Desember 2026, Oktober 2026 dan sebelumnya sudah tertutup, sedangkan November masih terbuka sampai 5 Desember.
- **Admin melewati kunci; role lain tidak.**
  - Di data lokal, user HARRY SETIAWAN punya role admin, marketing, dan placement. Kalau di produksi sama, Harry juga bisa mengubah bulan yang sudah ditutup.
- **Admin yang memindahkan tanggal mulai polis bulan tertutup ke bulan lain** membuat bulan produksinya pindah ke bulan terbuka paling awal, sama seperti polis yang dicatat terlambat. Kalau tanggal baru masih di bulan yang sama, bulan produksi tetap.
- **Bulan produksi tidak bisa diisi langsung di form.** Nilainya otomatis, atau diambil dari upload Per Polis.
- **Upload boleh memilih bulan terbuka mana saja,** termasuk bulan sebelum atau sesudah bulan tanggal mulai, mengikuti bulan prod LCH di rekap.
- **Ganti nama grouping insured di Master Data** tetap mengubah polis di bulan yang sudah ditutup, karena grouping insured termasuk isian yang boleh diubah.

## File utama

- `lib/production-cutoff.ts`: aturan cut off (`CUTOFF_DAY`, `isMonthClosed`, `earliestOpenMonth`, `productionMonthFor`, `parseProductionMonth`), teks banner, dan daftar isian sesudah cut off.
- `prisma/schema.prisma`, `prisma/migrations/20261204130000_policy_production_month/`: kolom `policies.production_month`.
- `lib/server/policies.ts`: bulan produksi saat polis dibuat dan diubah, kunci ubah dan hapus untuk selain Admin (`newProductionMonth`, `afterCutoffData`).
- `components/policies/policy-form.tsx`: banner, isian dikunci, keterangan bulan produksi.
- `lib/policy-import.ts`, `lib/server/policy-import.ts`, `app/(app)/policies/actions.ts`, `components/policies/policy-database.tsx`: kolom upload, cek bulan tertutup, kolom export.
- `lib/server/production-recap.ts`, `lib/production-recap.ts`, `lib/ojk-production.ts`, `lib/report-catalog.ts`: report memakai bulan produksi.
- `components/audit/audit-fields.ts`: label riwayat.
- Tes: `tests/production-cutoff.test.ts` (baru), `tests/production-recap.test.ts`, `tests/policy-import.test.ts`, `tests/report-ojk-loss-ratio.test.ts`.

## Dampak

- **Database:** migrasi `20261204130000_policy_production_month` melakukan empat hal:
  - menambah kolom `production_month` (DATE);
  - mengisinya dengan tanggal 1 bulan tanggal mulai;
  - menjadikannya NOT NULL;
  - menambah index.

  Migrasi berjalan otomatis saat build.
- **Env:** tidak ada.
- **Deploy:** merge berurutan: PR #356, lalu PR #357, lalu PR ini. Setelah itu sinkronkan fork. Migrasi ikut jalan saat build di Vercel dan VPS.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang diubah, dan `npm run build` lolos.
- `node --import tsx --test tests/*.test.ts`: 540 lolos. Tes baru mencakup:
  - batas tanggal 5 dan 6;
  - bulan terbuka paling awal, termasuk pergantian tahun;
  - bulan produksi polis yang dicatat terlambat;
  - kolom year's dan bulan prod LCH (otomatis, wajib berpasangan, bulan tidak valid, bulan tertutup ditolak kecuali Admin, satu polis satu bulan);
  - rekap, Reserve Basis, dan MOM mengikuti bulan produksi;
  - kolom baru di Per Polis dan Rincian OJK.
- **Cek server lokal** dengan skrip tsx yang memanggil fungsi server sebagai Teknik LCH (placement) dan Admin LCH, pada 4 Desember 2026:
  - Polis mulai akhir Oktober yang dicatat hari ini masuk November 2026. Setelah tanggal mulainya dipindah ke Desember, polis masuk Desember 2026.
  - Rekap November tidak memuat polis itu setelah dipindah; rekap Desember memuatnya.
  - Polis 018/LCH-PLCMT/CI-MV/XI/2026 (Januari 2026) diubah Teknik: premi tetap, tanggal premi dibayar tersimpan.
  - Teknik tidak bisa menghapus polis 018. Pesan yang muncul menyebut cut off dan jalan koreksinya.
  - Upload ke Januari 2026 ditolak untuk Teknik dan diterima untuk Admin.
  - Admin bisa mengubah nilai dan menghapus polis di bulan tertutup.
  - Teknik bisa menghapus polis di bulan terbuka.
- **Cek UI** dengan sesi uji (Playwright, Chrome headless):
  - **Teknik, polis 018:**
    - banner tampil;
    - no. polis, tanggal premi dibayar, dan grouping insured bisa diubah;
    - tertanggung, tanggal mulai, TSI, premium, dan brokerage dikunci;
    - Simpan menampilkan "Isian administrasi polis diperbarui", dan di database hanya tanggal premi dibayar yang berubah.
  - **Polis MV/2026/JKT/0451 (Agustus 2026, tanpa slip):**
    - Teknik melihat banner dan isian nilai dikunci;
    - Admin tidak melihat banner dan semua isian bisa diubah.
  - **Form Tambah Polis** menampilkan keterangan bulan produksi sesuai tabel contoh di bagian Aturan (15 Oktober, 20 November, 10 Desember).
- Isian uji polis 018, polis uji, audit-nya, dan sesi uji sudah dikembalikan atau dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Bulan prod LCH untuk polis lama.** Kalau Team LCH ingin polis lama memakai bulan prod LCH dari file aslinya, ada dua jalan: skrip satu kali yang mencocokkan no. polis lalu mengisi `production_month`, atau isian bulan produksi khusus Admin di form.
- **Jalur baru yang membuat atau mengubah polis** harus lewat `createPolicyIn` / `updatePolicy` di `lib/server/policies.ts` supaya aturan cut off ikut berlaku.
- **Hari cut off** diatur di konstanta `CUTOFF_DAY`.
- **Catatan terkait:** `rekap-sum-insured-pembayaran-premi-2026-12-04.md` (PR #356) dan `rekap-produksi-versi-2-2026-12-04.md` (PR #357).
