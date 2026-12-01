# Rapikan lampiran DAFTAR UNIT KENDARAAN dan PERHITUNGAN PREMI PER TAHUN POLIS

- **Tanggal:** 2026-12-01
- **Branch:** `fix/hapus-catatan-daftar-unit-kendaraan`
- **PR:** #335 (https://github.com/agussusanto17/lch-ins/pull/335)
- **Dikerjakan oleh:** Zero dengan Antigravity

## Latar belakang

- Pada dokumen Motor Vehicle multi-tahun (lebih dari 1 tahun polis), lampiran `DAFTAR UNIT KENDARAAN` menampilkan rincian rate/premi, kolom `Total Premi`, tabel ringkasan `Total Premium` – `Total Payable`, serta catatan kaki `"Premi per kendaraan adalah jumlah semua tahun polis; rinciannya di lampiran PERHITUNGAN PREMI PER TAHUN POLIS."`.
- Karena seluruh rincian rate, premi per tahun polis, dan total per kendaraan sudah dimuat pada lampiran `PERHITUNGAN PREMI PER TAHUN POLIS`, informasi tarif/premi di `DAFTAR UNIT KENDARAAN` menjadi ganda dan catatan kaki internalnya tidak diperlukan. Ringkasan pembayaran (`Total Premium`, `Discount`, `Additional Discount`, `Admin Cost`, `Stamp Duty`, `Total Payable`) semestinya berada tepat di bawah lampiran perhitungan per tahun polis.

## Yang berubah

- **Lampiran `DAFTAR UNIT KENDARAAN` (`VehicleScheduleAppendix`):**
  - Menghapus paragraf catatan kaki `"Premi per kendaraan adalah jumlah semua tahun polis; rinciannya di lampiran PERHITUNGAN PREMI PER TAHUN POLIS."`.
  - Khusus polis Motor Vehicle multi-tahun (`isMultiYearMotor(slip)`): menyembunyikan teks `Rate · Premi` pada kolom `Coverage` dan `Perluasan`, menyembunyikan `· Premi` pada kolom `TPL` dan `PA` (menyisakan `Limit`), menghapus kolom `Total Premi`, serta memindahkan tabel ringkasan pembayaran ke `PERHITUNGAN PREMI PER TAHUN POLIS`. Polis MV 1 tahun tetap menampilkan rincian lengkap karena tidak memiliki lampiran multi-tahun.
- **Lampiran `PERHITUNGAN PREMI PER TAHUN POLIS` (`MultiYearPremiumAppendix`):**
  - Menambahkan komponen bersama `SchedulePayableSummary` tepat di bawah tabel perhitungan per tahun polis, serta meneruskan prop `internal` dari `QuotationSlipDocument` agar `Additional Discount` (dan biaya ditanggung LCH) tetap akurat pada Quotation Internal.

## File utama

- `components/documents/doc-blocks.tsx`: ekstraksi `SchedulePayableSummary`, penyederhanaan kolom multi-tahun di `VehicleScheduleAppendix`, penghapusan catatan kaki, dan penempatan `SchedulePayableSummary` di `MultiYearPremiumAppendix`.
- `components/documents/slip-documents.tsx`: meneruskan `internal={internal}` ke `MultiYearPremiumAppendix` pada `QuotationSlipDocument`.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah tambahan.

## Verifikasi

- `npx tsx --test tests/*.test.ts`: 486/486 lolos.
- `npx eslint components/documents/doc-blocks.tsx components/documents/slip-documents.tsx`: lolos (0 error, 0 warning).
- `npx tsc --noEmit`: lolos (0 error).
- `npm run build`: lolos.
- Verifikasi visual PDF & tampilan layar di Chrome headless pada slip Motor Vehicle multi-tahun (2 tahun polis, 2 kendaraan): tabel `DAFTAR UNIT KENDARAAN`, `PERHITUNGAN PREMI PER TAHUN POLIS` + ringkasan pembayaran, serta footer navy LCH di tiap halaman PDF tampil sesuai.
