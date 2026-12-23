# Rekap Produksi bisa ditarik per akun

- **Tanggal:** 2026-12-23
- **Branch:** `feat/rekap-per-akun`
- **PR:** #<nomor>
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Agus, 23 Desember 2026, dengan screenshot dialog Loss Ratio Akun per Asuransi: Rekap Produksi perlu bisa ditarik per akun seperti report itu, untuk Excel dan PDF.

Sebelumnya rekap selalu berisi semua akun. Untuk satu akun, Excel harus disaring sendiri lewat kolom Grouping Insured, dan PDF tidak bisa disaring sama sekali.

## Yang berubah

- Dialog Rekap Produksi (Excel), Rekap Produksi Versi 2 (Excel atau PDF), dan Rekap Produksi bagi role yang hanya mendapat PDF punya pilihan **Akun: Semua akun / Satu akun**.
  - **Semua akun** adalah default, dan isi rekapnya sama seperti sebelumnya.
  - **Satu akun** menampilkan kolom Nama akun dengan daftar yang bisa dicari. Akunnya wajib dipilih dari daftar.
- **Akun = isi kolom Grouping Insured di rekap:** Grouping Insured polis (endorsement, pembatalan, dan deklarasi yang kosong ikut polis induknya), lalu Grouping Insured klien, lalu nama klien, lalu nama tertanggung.
- **Excel satu akun:** sheet Rekap Produksi dan Per Polis hanya berisi akun itu, dan sheet Keterangan menyebut akunnya.
- **PDF satu akun:** nama akun ditulis di bawah judul dan di footer setiap halaman.
- **Nama file menyebut akunnya**, misalnya `rekap-produksi-v2-<akun>-<mulai>-sd-<akhir>`. Pola yang sama dipakai Excel dan PDF.
- Akun tanpa polis di periode itu: Excel tidak diunduh dan muncul pemberitahuan. PDF menulis "Tidak ada polis akun … di periode ini."
- Hak akses tidak berubah: Excel tetap hanya untuk role Report Lengkap, role lain mendapat PDF.
- Perbaikan kecil yang ikut:
  - Jumlah polis di pemberitahuan unduhan sekarang jumlah polis yang tertulis di file. Sebelumnya polis induk MOP tanpa premi ikut terhitung, padahal memang tidak ditulis di rekap.
  - Sheet Keterangan menulis "Periode bulan produksi". Teks lamanya, "Periode tanggal mulai polis", tidak berlaku lagi sejak cut off tanggal 5 (4 Desember 2026).
  - Pesan "Pilih akun." tampil di kolom akun, juga di Loss Ratio Akun. Sebelumnya yang jadi merah malah kolom tanggal.

## File utama

- `lib/production-recap.ts`: `recapAccountRows` (baris satu akun), `RecapScope`, dan `fillProductionRecap` yang menerima akun dan mengembalikan jumlah polis yang tertulis.
- `lib/server/production-recap.ts`: `listRecapAccounts`, daftar akun untuk dialog. Aturan Grouping Insured dipindah ke `groupingInsuredOf` supaya daftar dan rekap memakai aturan yang sama.
- `lib/report-catalog.ts`: pilihan `recapAccount`, akun di `reportPdfHref`, dan `recapFileName`.
- `app/(app)/reports/actions.ts`: `recapAccountsAction`.
- `components/reports/report-catalog.tsx`: pilihan Semua akun / Satu akun di dialog.
- `app/(print)/reports/print/rekap-produksi-v2/page.tsx` dan `components/reports/production-recap-pdf.tsx`: PDF satu akun.
- `lib/production-recap-pdf.ts`: `cssContent`, supaya nama akun di footer tidak bisa memutus CSS halaman cetak.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah tambahan selain sync fork setelah merge.

## Verifikasi

- `node --import tsx --test tests/*.test.ts`: 597 lolos, 0 gagal. Tujuh tes baru: baris per akun dan jumlah semua akun di versi 1 dan 2, EF MAG yang ikut akun polis notanya, isi workbook satu akun, PDF satu akun, nama akun di footer, pilihan akun per role, dan nama file.
- `npx tsc --noEmit`, `eslint` untuk file yang berubah, dan `npm run build` lolos.
- Dicoba di browser dengan hasil build dan database lokal (14 akun, 30 polis):
  - **Excel:** file satu akun sama persis, baris per baris, dengan file lengkap yang disaring kolom Grouping Insured, untuk versi 1 (kedua sheet) dan versi 2. Total (Income)/Beban 14 akun sama dengan total file lengkap di kedua versi.
  - **PDF:** dicetak dengan Chrome ke A4 landscape untuk semua akun, satu akun, akun tanpa polis di periodenya, dan nama akun yang berisi tanda kutip, `</style>`, dan `<script>`. Nama itu hanya tampil sebagai teks.
  - **Admin tanpa Report Lengkap** mendapat pilihan akun yang sama, tanpa pilihan format dan tanpa Excel.
  - **Nama yang diketik tanpa dipilih dari daftar**, lewat Enter maupun klik tombol unduh, ditolak dengan "Pilih akun."
  - Loss Ratio Akun per Asuransi tetap mewajibkan akun dan tetap terunduh.

## Catatan untuk yang melanjutkan

- **Akun disaring dari baris rekap yang sudah jadi, bukan dari polisnya.** Karena itu jumlah semua akun selalu sama dengan rekap lengkap, dan Cek Dobel tetap membandingkan dengan polis akun lain.
- **EF MAG di versi 2 dan PDF ikut akun polis notanya.** Bila polis nota milik akun lain, EF MAG itu muncul di rekap akun lain tersebut. Ini akibat aturan versi 2, dan ditulis di dialog dan di sheet Keterangan. Untuk melihat EF MAG di akun polis asalnya, pakai Excel versi 1.
- **Kenapa tombol Semua akun / Satu akun, bukan satu kolom yang boleh kosong:** percobaan pertama memakai kolom kosong = semua akun. Nama yang diketik tanpa dipilih dari daftar dianggap kosong, jadi yang keluar rekap semua akun. File seperti itu bisa terkirim ke satu klien padahal berisi data klien lain.
- **Loss Ratio per Asuransi masih memakai pola kolom kosong itu untuk pilihan Asuransi**, dan masalahnya sama: nama asuransi yang diketik tanpa dipilih mengunduh semua asuransi. Belum diubah di sini.
- **Akun dibedakan dari teksnya.** Satu grup yang ditulis dengan dua nama menjadi dua akun, di sini dan di Loss Ratio. Rapikan lewat Grouping Insured di klien atau di polisnya.
- Daftar akun berisi semua akun yang punya polis, bukan hanya yang punya polis di periode terpilih.
- Kepala sheet LR 01 dan LR 02 di Produksi OJK (`writeIntro`, `lib/ojk-production.ts`) masih menulis "Periode tanggal mulai polis", padahal periodenya sudah bulan produksi.
- Lanjutan dari `rekap-produksi-versi-2-2026-12-04.md`, `rekap-produksi-v2-pdf-2026-12-22.md`, dan `role-report-lengkap-2026-12-22.md`.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
