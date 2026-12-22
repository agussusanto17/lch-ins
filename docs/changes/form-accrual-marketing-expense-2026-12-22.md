# Form accrual untuk setiap marketing expense

- **Tanggal:** 2026-12-22
- **Branch:** `feat/form-accrual-marketing`
- **PR:** belum ada
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Harry mengirim template Word "Form Pengajuan Accrual Cashback / Referral Fee" (ACC-CBRF) dan minta form itu dibuatkan untuk setiap marketing expense, dengan isi yang cocok dengan report. Fungsinya seperti memo internal: dasar pencatatan accrual di pembukuan, bukan pencairan dana.

Marketing expense di report terutama berasal dari additional discount di Placement. Sisanya cashback, premi beban LCH, referral fee, dan beban komisi. Semua nilainya sudah ada di Laporan MOM dan Reserve Basis (kolom MARKETING EXP-*) dan di Rekap Produksi, jadi form mengambil angka yang sama.

Agus setuju langsung dibuat dengan asumsi berikut. Asumsi ini belum dikonfirmasi Harry:

1. Satu form per penerima per bulan, dan dipisah per akun beban supaya bisa dicocokkan dengan kolom report.
2. Additional discount diisi sebagai "Nasabah / Tertanggung (Cashback)", dengan keterangan bahwa nilainya langsung mengurangi tagihan premi klien dan tidak dibayarkan terpisah.
3. Pajak dan net diisi manual.

## Yang berubah

- Halaman Report punya kelompok baru **Marketing** berisi **Form Accrual Marketing Expense**. Report ini tidak punya Excel: dialognya hanya meminta periode, lalu tombol **Buka form** membuka halaman cetak.
- Halaman cetak menampilkan satu form per halaman A4, dengan format dan teks dari template Harry. Dari sana form bisa disimpan sebagai PDF (Print / Save PDF) atau Word (Save Word). File Word bisa diedit untuk melengkapi isian manual.
- Satu form = satu bulan produksi, satu akun beban, satu penerima. Tabel polisnya satu baris per polis per asuransi, seperti sheet Per Polis.

| Akun beban | Sumber nilai | Penerima |
|---|---|---|
| MARKETING EXP-DISCOUNT | Additional discount yang ditanggung LCH, termasuk admin dan meterai bila polis dibayar penuh oleh LCH | Klien |
| MARKETING EXP-CASHBACK | Cashback dari upload polis | Klien |
| MARKETING EXP-PREMI BEBAN LCH | Premi beban LCH dari upload polis | Klien |
| MARKETING EXP-REFERRAL FEE | Referral fee dari placing slip dan upload polis | Nama penerima referral fee |
| MARKETING EXP-COMM | Beban komisi dari upload polis, tanpa sharing LCH Singapore | Belum dicatat di sistem |

- **Diisi sistem:** nomor form, periode, tanggal pengajuan, nama, jabatan, dan email pengaju, jenis penerima, nama dan NPWP atau NIK klien, tabel polis, total, syarat realisasi, dan baris "Korespondensi report" yang menyebut kolom report, sub akun Rekap Produksi, bulan produksi, dan Grouping Insured.
- **Diisi manual:** unit, NIK pegawai, no. WA, NIK/NPWP penerima referral fee, nomor PKS, pajak, net, tanda tangan, dan Bagian E (Accounting).
- **Nomor form** `ACC-CBRF/YYYY/MM/NNN`, urut per bulan accrual. Nomor diberikan saat form pertama kali dibuka dan tidak berubah saat dibuka atau dicetak ulang.
- Pengaju adalah user yang membuka halaman, dan tanggal pengajuan adalah hari itu.
- Baris bernilai 0 tidak ditulis. Baris negatif (pembatalan) tetap ditulis supaya totalnya sama dengan report.
- Halaman cetak sekarang bisa menampilkan toast. Sebelumnya layout cetak tidak punya Toaster, jadi pesan berhasil atau gagal dari Save Word tidak pernah terlihat, termasuk Save Word di Cover Note.

## File utama

- `lib/marketing-accrual.ts`: daftar akun beban, penyusunan form dari data report, dan teks template.
- `lib/production-recap.ts`: `marketingExpenseLines`, beban marketing per polis per asuransi dengan pembulatan yang sama dengan `recapIncome`.
- `lib/server/marketing-accrual.ts`: mengambil data, memberi nomor form, dan mengisi identitas klien.
- `components/reports/marketing-accrual-form.tsx`: tampilan form dan aturan `@page`.
- `lib/marketing-accrual-docx.ts`: file Word dengan isi yang sama.
- `app/(print)/reports/print/form-accrual-marketing/page.tsx`: halaman cetak.
- `lib/report-catalog.ts` dan `components/reports/report-catalog.tsx`: `printOnly`, untuk report tanpa Excel.
- `app/(print)/layout.tsx`: Toaster untuk halaman cetak, tidak ikut tercetak.

## Dampak

- **Database:** migrasi `20261222090000_marketing_accrual_forms` membuat tabel `marketing_accrual_forms` dan menambah jenis dokumen `ACC` di `document_types`. Data lama tidak diubah.
- **Env:** tidak ada.
- **Deploy:** migrasi jalan sendiri saat build. Tidak ada langkah tambahan selain sync fork setelah merge.

## Verifikasi

- `npx tsc --noEmit` lolos.
- `npx eslint` untuk file yang berubah lolos.
- `node --import tsx --test tests/*.test.ts`: 583 lolos, 12 di antaranya test baru di `tests/marketing-accrual.test.ts`. Salah satunya memastikan total form per bulan dan per akun sama dengan `recapIncome`, sumber angka Laporan MOM dan Reserve Basis.
- `npm run build` lolos.
- Uji di `next start` lokal dengan Admin LCH, periode 1 November s/d 31 Desember 2026. Tiga polis lokal diberi additional discount, cashback, dan referral fee, lalu dikembalikan setelah uji:
  - Empat form muncul dengan total yang sama dengan kolom MARKETING EXP di file Reserve Basis dan Laporan MOM yang diunduh dari dialog Report: discount November 625.000 dan Desember 540.000, referral fee 867,30, cashback 150.000.
  - Nomor form tidak berubah saat halaman dibuka ulang. Lima permintaan serentak ke form yang belum bernomor menghasilkan nomor yang sama, tanpa nomor dobel atau bolong.
  - PDF dari Chrome berukuran A4, satu halaman per form. Dicoba juga dengan 4, 5, dan 40 baris polis: judul kolom berulang dan blok tanda tangan utuh.
  - File Word dari Save Word berisi nomor dan total yang sama. Tampilannya baru dicek lewat pratinjau macOS dan struktur filenya, belum dibuka di Microsoft Word.
  - Periode tanpa marketing expense dan periode terbalik menampilkan pesan yang sesuai.

## Catatan untuk yang melanjutkan

- Yang disimpan hanya nomor form. Isinya dihitung ulang dari data polis setiap kali dibuka, jadi form yang sudah ditandatangani bisa berbeda dari cetak ulangnya bila polisnya diubah. Cetak form setelah cut off bulan itu (tanggal 5 bulan berikutnya).
- Bila klien atau penerima sebuah beban diganti, form untuk penerima baru mendapat nomor baru. Nomor lama tidak dipakai lagi dan tidak dihapus.
- Penerima MARKETING EXP-COMM belum dicatat di sistem, jadi semua beban komisi satu bulan masuk satu form dengan nama kosong. Referral fee tanpa nama penerima diperlakukan sama.
- NIK/NPWP klien berasal dari Database Klien. Bila kosong di sana, form mencetak garis isian.
- Footer PDF memuat nomor form dan periode, tanpa nomor halaman, karena penghitung halaman browser berjalan untuk seluruh file. File Word memakai "Halaman X dari Y" per form.
- Form dengan lebih dari sekitar empat polis berlanjut ke halaman kedua. Judul kolom berulang, dan blok tanda tangan tidak terpotong.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
