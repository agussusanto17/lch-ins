# Marine Hull: keterangan periode 12 + 12 di bawah tanggal slip

- **Tanggal:** 2026-12-02
- **Branch:** `feat/hull-periode-hint-form`
- **PR:** (diisi setelah PR dibuat)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Harry, 2 Desember 2026, dengan potongan PERIOD QS Patria 2026 (I) dan II)): "bro kalo periode 2 gini inputnya dimana ?".

Sejak #339 tidak ada isian khusus. Periode slip Marine Hull yang lebih dari 12 bulan otomatis dibagi per 12 bulan. Keterangannya hanya ada di ringkasan premi Rate & Premium, jauh dari isian tanggal, jadi cara mengisinya tidak terlihat.

## Yang berubah

- **Keterangan baru di bawah Inception Date dan Expiry Date** pada form slip Marine Hull berjadwal kapal:
  - **Periode 12 bulan atau belum diisi:** cara mengisi 12 + 12 months, yaitu Expiry Date diisi sampai akhir periode kedua, misalnya 22/12/2026 s/d 21/12/2028. PERIOD otomatis dicetak I) dan II), dan premi dihitung per periode.
  - **Periode lebih dari 12 bulan:** daftar periode yang akan dicetak, misalnya "I) 22 Des 2026 – 21 Des 2027; II) 22 Des 2027 – 21 Des 2028", dan premi jadwal kapal yang dihitung per periode lalu dijumlah.
- **Romawi periode polis** (`hullPeriodRoman`) dipindah ke `lib/marine-hull.ts`. Dipakai cetak PERIOD, form, dan keterangan cicilan.

## File utama

- `components/underwriting/placing-slip-form.tsx`: keterangan di bawah tanggal.
- `lib/marine-hull.ts`: `hullPeriodRoman`.
- `components/documents/hull-documents.tsx` dan `components/underwriting/hull-installments.tsx`: memakai `hullPeriodRoman`.

## Dampak

- **Database, env, deploy:** tidak ada. Setelah merge, sinkronkan fork.
- **Cetak dan perhitungan:** tidak berubah.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: lolos.
- **Lokal, Playwright,** form slip baru Marine Hull:
  - **Sebelum tanggal diisi:** keterangan cara mengisi 12 + 12 months muncul di bawah tanggal.
  - **Setelah diisi 22/12/2026 s/d 21/12/2028:** muncul "Polis 2 periode, dicetak per periode di PERIOD: I) 22 Des 2026 – 21 Des 2027; II) 22 Des 2027 – 21 Des 2028. …".
  - Slip tidak disimpan, dan sesi uji dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
