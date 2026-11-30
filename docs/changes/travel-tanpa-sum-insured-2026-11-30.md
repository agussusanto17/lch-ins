# Travel Insurance: slip boleh tanpa sum insured, nilai 0 tidak dicetak

- **Tanggal:** 2026-11-30
- **Branch:** `fix/travel-tanpa-tsi`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Celah ini ketahuan saat membuat panduan input Travel Insurance setelah #331. Contoh Zurich Travel Insurance (Soegianto & Family) tidak punya sum insured: limitnya per manfaat di tabel manfaat, dan preminya Flat Rp 9.204.000.

- **Release slip** mewajibkan sum insured lebih dari 0 ("Isi sum insured."). Akibatnya slip Travel harus diisi nilai karangan dulu supaya bisa di-release.
- **Cetak:** Interest Insured menulis "IDR 0" dan "Total Sum Insured IDR 0".

## Yang berubah

- **Release slip Travel Insurance tidak mewajibkan sum insured,** di client (`releaseIssues`) dan server (`validatePlacingSlipForRelease`). COB dan type of cover lain tetap wajib.
- **Cetak PS, QS, CN, CI, dan Word export Cover Note:** slip Travel dengan total sum insured 0 mencetak Interest Insured tanpa nilai dan tanpa baris Total Sum Insured. Kalau nilai tetap diisi, misalnya limit medis, cetaknya seperti biasa.
- **Polis dari CI** sudah menerima sum insured 0 untuk polis Baru dan Renewal, jadi tidak ada perubahan di Policy Database.

## File utama

- `lib/slip-participants.ts`: `requiresSumInsured`.
- `components/underwriting/slip-model.ts` dan `lib/server/tariffs.ts`: aturan release.
- `components/documents/doc-blocks.tsx`: `InterestBlock`.
- `lib/cover-note-docx.ts`.
- `tests/travel.test.ts`.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah tambahan.
- **Slip lain tidak berubah.**

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 481 lolos. Tes baru: slip Travel dengan premi Flat dan nilai 0 tidak tertahan "Isi sum insured.", sedangkan type of cover lain tetap tertahan.
- **Lokal, Playwright:** slip Travel "SOEGIANTO & FAMILY" dengan interest tanpa nilai dan premi Flat Rp 9.204.000. Cetak Placing Slip tanpa "IDR 0" dan tanpa Total Sum Insured; Total Premium dan Total Payable Rp 9.204.000.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
