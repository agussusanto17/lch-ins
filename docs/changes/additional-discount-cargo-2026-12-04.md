# Additional discount untuk slip open cover (Marine Cargo MOP)

- **Tanggal:** 2026-12-04
- **Branch:** `feat/additional-discount-cargo`
- **PR:** #<nomor> (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Permintaan Agus (4 Desember 2026), dengan screenshot slip Marine Cargo open cover: "cargo tambahkan additional diskon juga seperti property".

Additional discount Quotation (MoM review Phase 1 poin 7, #275, #318, #319) adalah diskon tambahan yang ditanggung LCH. Persennya dihitung dari gross premium, hanya dicetak di Quotation Slip Internal LCH, dan masuk report sebagai beban MARKETING-DISCOUNT BEBAN LCH.

Di slip open cover, field ini tidak muncul sama sekali karena seluruh panel premi disembunyikan: slip open cover tidak punya premi, premi baru ada per deklarasi. Akibatnya:

- polis MOP selalu tercatat dengan additional discount 0;
- deklarasi juga selalu 0, karena server hanya menyimpan additional discount untuk polis Baru dan Renewal;
- upload Per Polis menolak kolom MARKETING-DISCOUNT BEBAN LCH di baris deklarasi.

## Yang berubah

- **Slip open cover, mode Quotation dan Closing:** field **Additional Discount (%)** muncul di bawah tabel rate open cover.
  - Persennya dihitung dari premi tiap deklarasi.
  - Batasnya 100%, karena deklarasi tidak berdiskon, jadi tidak dikurangi Discount slip.
- **Cetak Quotation Slip Internal LCH:** di bawah "Premium : As per declaration" tercetak "Additional Discount : 10,00% of premium per declaration". Quotation Slip biasa, CI, dan dokumen lain tidak berubah.
- **Polis MOP dari slip:** persen additional discount slip ikut ke polis MOP (sebelumnya dipaksa 0). Polis MOP tanpa premi deposit tidak menghasilkan beban, karena preminya 0.
- **Deklarasi:**
  - form Tambah deklarasi dan upload deklarasi Excel mengambil persen dari polis MOP-nya, sama seperti brokerage dan fee;
  - memilih polis MOP sebagai induk di form polis juga mengisi persennya;
  - field Additional Discount (%) tampil di form deklarasi dan bisa diubah per deklarasi. Nominalnya = persen × Premi ke Asuransi;
  - server sekarang menyimpan additional discount untuk tipe Deklarasi (sebelumnya hanya Baru dan Renewal).
- **Report:** tidak ada perubahan rumus. Rekap Produksi, Per Polis, Reserve Basis, Laporan MOM, dan Report Operational sudah menghitung beban per polis, jadi deklarasi dengan additional discount langsung memunculkan baris MARKETING-DISCOUNT BEBAN LCH.
- **Upload Per Polis:** kolom MARKETING-DISCOUNT BEBAN LCH_OC boleh diisi di baris deklarasi MOP. Endorsement dan pembatalan tetap ditolak, dan sheet Petunjuk template diperbarui.

## Asumsi

Dasar perhitungan deklarasi adalah **premi ke asuransi menurut rate MOP** (kolom Premi ke Asuransi). Premi Tagihan ke Klien tidak dipakai. Ini sama dengan Property, yang memakai gross premium sebelum diskon. Kalau Team LCH ternyata ingin dasar premi tagihan ke klien (rate yang diupload), yang perlu diubah adalah `marketingDiscount` di `lib/production-recap.ts` dan `policyAdditionalDiscount` untuk deklarasi.

## File utama

- `components/underwriting/placing-slip-form.tsx`: field additional discount untuk slip open cover, batas 100%.
- `components/documents/doc-blocks.tsx`, `components/documents/slip-documents.tsx`: baris additional discount di cetak QS Internal open cover.
- `lib/policy-from-slip.ts`, `lib/open-cover.ts` (`declarationPreset`): persen ikut ke polis MOP dan deklarasi.
- `lib/server/policies.ts`: tipe Deklarasi boleh menyimpan additional discount.
- `components/policies/policy-form.tsx`: field untuk deklarasi, keterangan untuk polis MOP dan deklarasi, induk MOP mengisi persen.
- `lib/policy-import.ts`: MARKETING-DISCOUNT BEBAN LCH di baris deklarasi.
- Tes: `tests/policy-from-slip.test.ts`, `tests/declaration-import.test.ts`, `tests/additional-discount-polis.test.ts`, `tests/policy-import.test.ts`.

## Dampak

- **Database:** tidak ada migrasi. Kolom `additional_discount_pct` sudah ada di `placing_slips` dan `policies`.
- **Data lama:** tidak diubah.
  - Polis MOP dan deklarasi yang sudah ada tetap 0.
  - Polis MOP lama baru mendapat persen kalau slipnya direvisi setelah CI (revisi slip diteruskan ke polis). Deklarasi lama perlu diisi manual di form deklarasi kalau memang perlu.
  - Deklarasi tidak ikut berubah saat persen di polis MOP diubah, sama dengan brokerage dan fee.
- **Env:** tidak ada.
- **Deploy:** cukup merge lalu sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 530 lolos. Tes baru atau yang diubah:
  - polis MOP dari slip open cover membawa persen additional discount;
  - `declarationPreset` menyalin persen polis MOP (kosong jadi 0);
  - Rekap Produksi: polis MOP tanpa premi tidak ditulis. Deklarasi premi 500.000 dengan 10% menghasilkan baris COMM −75.000, O/I-MARGIN −50.000, dan MARKETING-DISCOUNT BEBAN LCH 50.000 (10%);
  - upload Per Polis: MARKETING-DISCOUNT di deklarasi tersimpan sebagai 10%; di ENDORSE ditolak dengan pesan baru.
- **Cek lokal dengan sesi uji:**
  - Slip 023/LCH-PLCMT/PS-MOP/XI/2026 diisi 10% sementara di DB lokal:
    - halaman Quotation menampilkan field dan keterangan di bawah rate open cover;
    - cetak QS Internal mencetak "Additional Discount : 10,00% of premium per declaration";
    - QS biasa tidak mencetaknya.
  - Polis MOP 023/LCH-PLCMT/CI-MOP/XI/2026 diisi 10% sementara. Deklarasi uji yang dibuat lewat `declarationPreset` + `createPolicies` tersimpan dengan additional discount 10%.
  - Deklarasi uji, audit-nya, nilai sementara slip dan polis MOP, serta sesi uji sudah dihapus atau dikembalikan.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- Pane browser Claude sekarang membuang cookie sesi uji yang dipasang lewat `document.cookie` saat pindah halaman lewat tool navigate. Cek tampilan di atas dilakukan dengan mengambil HTML halaman lewat `fetch` (sesi uji tetap terkirim), lalu menampilkannya di tab.
- Upload deklarasi Excel (General Marine Report) belum punya kolom additional discount sendiri. Persennya selalu dari polis MOP.
