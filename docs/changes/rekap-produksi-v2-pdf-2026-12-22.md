# Rekap Produksi Versi 2 bisa dibuka sebagai PDF

- **Tanggal:** 2026-12-22
- **Branch:** `feat/rekap-v2-pdf`
- **PR:** (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Harry minta Rekap Produksi Versi 2 juga bisa diekspor ke PDF. Di file Excel contohnya, 19 dari 64 kolom ditandai kuning sebagai kolom yang tidak perlu di PDF: akun pnl dan sub akunnya, RM fee, (Income)/Beban, Percentage, margin, model pembayaran premi, PPh 23, additional discount, admin cost, stamp duty, dan Cek Dobel.

Sisa 45 kolom pun masih terlalu lebar untuk A4 landscape. Masalah utamanya bukan jumlah kolom, tetapi butir barisnya. Excel menulis satu baris per polis × asuransi × cicilan × unsur pendapatan, jadi identitas polis yang sama diulang puluhan kali. Banyak baris juga hanya berisi nilai akuntansi (sponsorship, marketing discount, margin), dengan Sum Insured, premi, diskon, dan komisi nol semua.

Agus menyetujui usulan layout per polis, dengan setiap nilai ditulis dua baris: mata uang asli polis di atas, IDR di bawah. Excel tetap bisa diunduh. Dialog Report sekarang menawarkan pilihan format.

## Yang berubah

- Dialog Rekap Produksi Versi 2 punya pilihan **Format: Excel / PDF**, dengan Excel sebagai default. Pilihan Excel tetap mengunduh file yang sama seperti sebelumnya. Pilihan PDF membuka halaman cetak di tab yang sama, lalu user menyimpannya lewat tombol Print / Save PDF.
- Kartu report yang punya PDF bertuliskan "Unduh Excel atau PDF". Report lain tidak berubah.
- Isi PDF, A4 landscape:
  - **Ringkasan per bulan produksi:** jumlah polis, Sum Insured, premi gross, diskon, dan komisi.
  - **Rincian per polis**, dikelompokkan per bulan produksi:
    - identitas polis ditulis sekali: nomor polis, slip, tertanggung, COB, type of cover, tipe, source, SPIL, periode, dan cicilan;
    - di sebelahnya satu baris per asuransi, atau per sertifikat untuk endorsement, pembatalan, dan deklarasi;
    - cicilan dijumlah, dan jumlah cicilan serta rentang jatuh temponya ditulis di identitas polis.
  - Subtotal per polis (bila lebih dari satu baris), per bulan, dan total periode.
  - Kolom **Mata uang**: kode mata uang polis di atas dan IDR di bawah, sejajar dengan dua baris nilai. Polis non-IDR juga menulis kursnya. Jumlah yang berisi beberapa mata uang hanya ditulis dalam IDR.
  - Nomor halaman "Halaman X dari Y" dan judul kolom berulang di setiap halaman (Chrome dan Edge).
- Baris yang keempat nilainya nol tidak ditulis: sponsorship, marketing discount, margin, dan beban lain yang nilainya hanya ada di kolom akuntansi. Totalnya tetap sama dengan Excel.
- Polis dihitung per nomor polis. Endorsement atau deklarasi di bulan lain tidak menambah hitungan.
- Judul tab halaman PDF sama dengan nama file Excel (`rekap-produksi-v2-<mulai>-sd-<akhir>`), jadi nama file default saat Save as PDF juga sama.

## File utama

- `lib/production-recap-pdf.ts`: menyusun baris Excel versi 2 (`recapRows(..., 2)`) menjadi bulan → polis → asuransi atau sertifikat, beserta jumlahnya dalam mata uang asli dan IDR.
- `components/reports/production-recap-pdf.tsx`: tampilan PDF dan aturan `@page` (landscape, margin, nomor halaman).
- `app/(print)/reports/print/rekap-produksi-v2/page.tsx`: halaman cetak, dengan hak akses dan validasi periode yang sama dengan unduhan Excel.
- `components/documents/document-shell.tsx`: prop `plain` untuk report yang mengatur halamannya sendiri, tanpa kop dan footer surat.
- `lib/report-catalog.ts`: `pdfPath` di definisi report dan `reportPdfHref`.
- `components/reports/report-catalog.tsx`: pilihan format di dialog.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah tambahan selain sync fork setelah merge.

## Verifikasi

- `npx tsc --noEmit` lolos.
- `npx eslint` untuk file yang berubah lolos.
- `node --import tsx --test tests/*.test.ts`: 571 lolos. Ada 6 test baru di `tests/production-recap-pdf.test.ts` dan 1 di `tests/report-catalog.test.ts`.
- `npm run build` lolos.
- Uji di `next start` lokal dengan Admin LCH, periode 1 Januari s/d 31 Desember 2026, data lokal:
  - Excel tetap terunduh dengan nama file yang sama seperti sebelumnya.
  - PDF terbuka dari dialog. Total per bulan dan total periode sama dengan jumlah kolom di Excel tadi: 17 polis, termasuk satu polis USD, endorsement, pembatalan, dan deklarasi MOP.
  - Hasil cetak Chrome 4 halaman A4 landscape. Nomor halaman dan judul kolom muncul di setiap halaman, dan blok polis tidak terpotong.
  - Periode kosong atau terbalik di URL menampilkan pesan yang sama dengan dialog.
  - Tombol Kembali membawa ke halaman Report.

## Catatan untuk yang melanjutkan

- Angka PDF diambil dari `recapRows` versi 2, bukan dihitung ulang. Perubahan rumus Rekap Produksi otomatis ikut ke PDF.
- Komisi EF MAG ditulis di bawah polis nota EF MAG, seperti di Excel versi 2. Polis nota itu bisa muncul sebagai blok sendiri walaupun premi polis nota sendiri tidak ada di periode itu.
- Sum Insured tertulis "–" bila polisnya di Policy Database tidak berisi sum insured. Di file contoh Harry, ini terjadi pada beberapa polis Marine Cargo dan Marine Hull. Excel juga menulis 0.
- Report lain bisa diberi PDF dengan mengisi `pdfPath` dan membuat halaman di `app/(print)`. Test di `tests/report-catalog.test.ts` memastikan halamannya ada dan hak aksesnya sama dengan menu report.
- Safari tidak mencetak judul kolom dan nomor halaman di setiap halaman. Toolbar halaman sudah memberi peringatan.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
