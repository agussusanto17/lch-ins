# PPh 23 2% dari brokerage di Ringkasan Penutupan, slip, dan form polis

- **Tanggal:** 2026-12-04
- **Branch:** `feat/pph23-brokerage`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Masukan Harry (4 Desember 2026): "tambah pajak pph 23 sebesar 2% diambil dari Brokerage":

- **Include VAT:** 2% × efektif brokerage;
- **Exclude VAT:** 2% × brokerage.

Catatan #298 (PPN excl. VAT) sudah menulis bahwa PPh 23 atas komisi belum dihitung di ringkasan.

## Yang berubah

- **Aturan PPh 23 (`lib/calc.ts`):** `PPH23_RATE` = 2%, `pph23(brokerageSebelumPpn)`, dan `brokeragePph23(slip)`.
  - **Incl. VAT:** 2% × efektif brokerage, yaitu brokerage ÷ 1,022. Contoh: premi 10.000.000, 15% incl. VAT → 2% × 1.467.710,37 = 29.354,21.
  - **Excl. VAT:** 2% × brokerage. Contoh: 2% × 1.500.000 = 30.000.
- **Ringkasan Penutupan (form slip):**
  - Baris baru "PPh 23 2% atas brokerage", ditulis "+", sebelum Nett Premium.
  - **Nett Premium ke asuransi** = Gross Premium − diskon − brokerage − additional fee − PPN + PPh 23. Asuransi memotong PPh 23 dari brokerage, jadi nilainya ikut disetor bersama premi.
  - **Pendapatan LCH** = brokerage + additional fee + PPN − PPh 23. Keterangannya menulis PPN, PPh 23, dan pendapatan sebelum pajak.
  - Rincian per asuransi dapat kolom PPh 23, sesuai share. Asuransi terakhir menampung selisih pembulatan.
  - Net ke asuransi + pendapatan LCH tetap sama dengan Gross Premium.
- **Bagian Brokerage form slip:** baris "PPh 23 2% (dipotong asuransi)" dan "Brokerage diterima LCH" (brokerage + PPN − PPh 23). Tidak tampil untuk slip open cover, yang nilainya per deklarasi.
- **Form polis:**
  - keterangan Brokerage menambah "· PPh 23 2% IDR … dipotong asuransi";
  - Nett Premium di keterangan Diskon ikut ditambah PPh 23, sama dengan Ringkasan Penutupan.

## Asumsi

- **PPh 23 hanya dari brokerage**, sesuai catatan Harry. Additional fee (EF) tidak dipotong PPh 23.
- **Asuransi yang memotong PPh 23.** LCH menyetor premi neto ditambah PPh 23, lalu asuransi menyetorkannya ke negara. Bila praktiknya berbeda, cukup ubah tanda PPh 23 di `closingSummary` dan `nettPremium`.

## Tidak berubah

- **Report:** Rekap Produksi, Reserve Basis, Laporan MOM, Loss Ratio, dan Report Operational tetap menulis komisi sebelum pajak. PPh 23 yang dipotong adalah kredit pajak LCH, bukan beban.
- **Dokumen cetak:** tetap tidak mencetak net premium (instruksi LCH).
- **Nominal brokerage tersimpan** di slip dan polis.

## File utama

- `lib/calc.ts`: `PPH23_RATE`, `pph23`, `brokeragePph23`, dan parameter `pph23` di `nettPremium`.
- `lib/closing-summary.ts` dan `components/underwriting/closing-summary.tsx`: PPh 23 di ringkasan dan rincian per asuransi.
- `components/underwriting/placing-slip-form.tsx`: bagian Brokerage.
- `components/policies/policy-form.tsx`: keterangan Brokerage dan Nett Premium.
- Tes:
  - `tests/closing-summary.test.ts`: satu tes baru;
  - `tests/ef-mag.test.ts`, `tests/gross-premium-loss-ratio.test.ts`, dan `tests/ppn-excl-vat.test.ts`: angka net dan pendapatan disesuaikan.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tanpa migrasi. Setelah merge, sinkronkan fork.
- **Angka Nett Premium ke asuransi dan Pendapatan LCH berubah sebesar PPh 23 di semua slip dan polis yang punya brokerage.** Test case SIT yang mencatat angka itu perlu diperbarui. Contohnya SIT-117: net 5.772.018,50 menjadi 5.795.098,25, dan pendapatan 2.090.481,50 menjadi 2.067.401,75.

## Verifikasi

- `npx tsc --noEmit`, eslint, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 524 lolos.
  - Tes baru PPh 23 incl. dan excl. VAT: 29.354,21 dan 30.000, net + pendapatan = premi.
  - Delapan tes lama disesuaikan. Selisih tiap angka net sama dengan PPh 23-nya.
- **Browser lokal, slip 021/LCH-PLCMT/PS-MV/XI/2026** (premi 14.387.500, 15% incl. VAT, Astra Buana 60% dan Sinar Mas 40%), dibuka tanpa disimpan:
  - **Bagian Brokerage:**
    - brokerage sebelum PPN 2.111.668,30;
    - PPh 23 42.233,37;
    - brokerage diterima LCH 2.115.891,63.
  - **Ringkasan Penutupan:**
    - "+ IDR 42.233,37";
    - Nett Premium 10.617.045,87;
    - Pendapatan LCH 3.770.454,13 (sebelum pajak 3.729.830,42);
    - PPh 23 per asuransi 25.340,02 dan 16.893,35.
  - **Form polis 021/LCH-PLCMT/CI-MV/XI/2026:**
    - keterangan brokerage menulis PPh 23 42.233,37;
    - Nett Premium 10.617.045,87, sama dengan ringkasan.
  - Sesi uji dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Credit Note Phase 2** (`credit_notes.pph23_amount`) sebaiknya memakai `pph23(brokerage sebelum PPN)` per asuransi, sama seperti rincian Ringkasan Penutupan.
