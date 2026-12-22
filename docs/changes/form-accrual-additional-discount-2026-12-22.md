# Form accrual hanya mengambil additional discount

- **Tanggal:** 2026-12-22
- **Branch:** `fix/form-accrual-additional-discount`
- **PR:** #(isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Lanjutan dari [form-accrual-marketing-expense-2026-12-22.md](form-accrual-marketing-expense-2026-12-22.md) (#372). Setelah menarik form di produksi, Agus bertanya dari mana angkanya karena nilainya besar, dan minta form hanya mengambil additional discount.

Form #372 menyusun lima akun beban marketing: additional discount, cashback, premi beban LCH, referral fee, dan beban komisi. Di produksi per 22 Desember 2026 hanya additional discount yang terisi. Nilainya besar karena ada slip dengan additional discount 100%, jadi seluruh premi brutonya menjadi beban LCH.

Perubahan ini membatasi isi form. Persen additional discount di data polis tidak diubah, jadi total form tetap besar selama persennya 100%.

## Yang berubah

- Form hanya dibuat untuk additional discount yang ditanggung LCH: satu form per bulan produksi per klien. Cashback, premi beban LCH, referral fee, dan beban komisi tidak lagi dibuatkan form, walaupun terisi di data polis.
- Estimasi accrual = persen additional discount polis × premi bruto bagian asuransi. Admin cost dan stamp duty polis yang dibayar penuh LCH tidak lagi ikut di form.
- Di bawah tabel polis ada baris **Sumber angka** yang menyebut isian asal dan persennya, misalnya "Additional Discount polis di Policy Database, 100% dari premi bruto."
- Baris **Korespondensi report** menulis selisihnya bila ada polis yang dibayar penuh LCH, karena kolom MARKETING EXP-DISCOUNT di report tetap memuat admin cost dan stamp duty (#321).
- PDF dan file Word berisi sama. Keterangan kartu di halaman Report dan pesan untuk periode kosong disesuaikan.
- Laporan MOM, Reserve Basis, dan Rekap Produksi tidak berubah.

## File utama

- `lib/marketing-accrual.ts`: penyusunan form per bulan dan klien, serta teks Sumber angka dan Korespondensi report.
- `lib/production-recap.ts`: `additionalDiscountLines` menggantikan `marketingExpenseLines`.
- `lib/server/marketing-accrual.ts`: nomor form untuk akun `discount`.
- `components/reports/marketing-accrual-form.tsx` dan `lib/marketing-accrual-docx.ts`: tampilan PDF dan Word.

## Dampak

- **Database:** tidak ada migrasi. Kolom `account` di `marketing_accrual_forms` tetap dipakai sebagai kunci nomor dan sekarang selalu berisi `discount`, jadi nomor form additional discount yang sudah terbit tidak berubah.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah tambahan selain sync fork setelah merge.

## Verifikasi

- `npx tsc --noEmit`, `npx eslint` untuk file yang berubah, dan `npm run build` lolos.
- `node --import tsx --test tests/*.test.ts`: 590 lolos. Tes form accrual sekarang memeriksa:
  - total form per bulan = kolom Additional_Discount Rekap Produksi, dan ditambah admin cost serta stamp duty = MARKETING EXP-DISCOUNT Laporan MOM;
  - polis yang berisi cashback, referral fee, premi beban LCH, dan beban komisi tidak menambah form atau baris;
  - slip PAR + EQVET dengan additional discount 100% dan sembilan asuransi: accrual sama dengan premi bruto.
- Uji di `next start` lokal dengan Admin LCH, periode 1 November s/d 31 Desember 2026. Tiga polis lokal diberi additional discount 100%, 5%, dan 7,5%; polis 5% juga diberi cashback dan referral fee. Datanya dikembalikan setelah uji:
  - Dua form muncul, November 6.250.000 dan Desember 765.000. Cashback 150.000 dan referral fee 108.000 tetap ada di Reserve Basis dan Laporan MOM, tidak di form.
  - MARKETING EXP-DISCOUNT di Reserve Basis dan Laporan MOM: November 6.310.000, selisih 60.000 seperti yang ditulis di form; Desember 765.000, sama.
  - Nomor form tidak berubah saat dibuka ulang. Periode tanpa additional discount menampilkan pesannya.
  - PDF dari Chrome berukuran A4, satu halaman per form. File Word berisi angka dan keterangan yang sama; belum dibuka di Microsoft Word.

## Catatan untuk yang melanjutkan

- Additional discount 100% berarti polis dibayar penuh LCH, jadi accrual-nya sebesar premi bruto. Bila persennya salah input, koreksinya di data, bukan di form:
  - polis yang masih bernomor sementara ikut revisi slip. Setelah cut off bulan produksinya (tanggal 5 bulan berikutnya), hanya revisi oleh Admin yang mengubah nilai polis;
  - polis dari slip yang sudah bernomor final tidak ikut revisi slip, dan isian Additional Discount-nya terkunci di form polis. Belum ada cara mengoreksinya dari layar.
- Bila akun beban lain diminta lagi, susunan lima akunnya ada di #372.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
