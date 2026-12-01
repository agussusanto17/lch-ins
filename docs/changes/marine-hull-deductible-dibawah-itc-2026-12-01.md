# Penyesuaian posisi Deductible Clause 12 di bawah Institute Time Clauses (Marine Hull CI)

- **Tanggal:** 2026-12-01
- **Branch:** `fix/marine-hull-deductible-clause-12`
- **PR:** #336
- **Dikerjakan oleh:** Zero bersama Antigravity

## Latar belakang

Pada cetak dokumen Marine Hull format CI (`HullConditions` di `components/documents/hull-documents.tsx`), blok deductible (`DEDUCTIBLE CLAUSE 12: ...`) sebelumnya dicetak paling atas di baris `CONDITIONS :` sebelum daftar klausula Section (A). Sesuai review dokumen cetak oleh user, deductible Clause 12 harus ditempatkan tepat di bawah klausula `INSTITUTE TIME CLAUSES` pada Section (A), baru diikuti sisa klausula Section (A) (`VIOLENT THEFT...`, `PARTS REMOVED CLAUSE`, dst.) dan section berikutnya (`SECTION (B)`, `SECTION (C)`, `GENERAL CONDITIONS`).

## Yang berubah

- Menambahkan helper `splitHullConditionsGroups` di `lib/marine-hull.ts` untuk memisahkan klausula pada kelompok pertama tanpa judul (Section A) di batas klausula yang cocok dengan pola `INSTITUTE TIME CLAUSES` (`beforeDeductible` dan `afterDeductible`), sementara `SECTION (B)`, `SECTION (C)`, dan kelompok berjudul lainnya tetap utuh di `remainingGroups`. Jika kelompok pertama bukan Section (A) tanpa judul atau tidak memuat klausula `INSTITUTE TIME CLAUSES`, deductible tetap dicetak di posisi atas agar tidak membelah section lain atau menghilangkan deductible.
- Memperbarui komponen `HullConditions` di `components/documents/hull-documents.tsx` agar merender `beforeDeductible` (`INSTITUTE TIME CLAUSES`), lalu `deductibleIntro` dan `deductibles`, kemudian `afterDeductible`, `remainingGroups`, dan `specialConditions`.
- Menambahkan unit test untuk `splitHullConditionsGroups` di `tests/marine-hull.test.ts` (skenario normal Section A + SECTION B, skenario hanya SECTION B tanpa Section A, dan skenario tanpa klausula ITC).

## File utama

- `lib/marine-hull.ts`: helper `splitHullConditionsGroups` dan tipe `HullConditionGroup`.
- `components/documents/hull-documents.tsx`: urutan render di `HullConditions`.
- `tests/marine-hull.test.ts`: unit test pengurutan `CONDITIONS` CI Marine Hull.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah khusus setelah merge selain sinkronisasi fork seperti biasa.

## Verifikasi

- `npx tsx --test tests/*.test.ts`: lulus (`487` test pass, `0` fail).
- `npx eslint components/documents/hull-documents.tsx lib/marine-hull.ts tests/marine-hull.test.ts`: lulus tanpa error maupun warning.
- `npx tsc --noEmit`: lulus tanpa error.
- `graphify update .`: berhasil memperbarui graph (`7127` node, `21988` edge).
- `npm run build`: lulus (`next build` selesai tanpa error).
- Verifikasi E2E browser (`ego-browser`) pada `/placement/slip/[id]` dengan build produksi (`next start`): `CONDITIONS` menampilkan `INSTITUTE TIME CLAUSES - HULLS ...` lebih dulu, diikuti `DEDUCTIBLE CLAUSE 12: USD125,000.00 ...`, lalu `VIOLENT THEFT...`, `PARTS REMOVED CLAUSE`, `SECTION (B) – ...`, dan klausula `SECTION (B)`. Data uji sementara dibersihkan kembali setelah screenshot diambil.

## Catatan untuk yang melanjutkan

- Penempatan ini berlaku untuk semua dokumen Marine Hull berformat CI (Placing Slip, Quotation Slip, Quotation Slip Internal, Cover Note, dan Closing Slip) karena semuanya memakai `HullCiBody` → `HullConditions`.
- Dokumen Marine Hull non-CI (MHL) tetap menggunakan blok terpisah `DEDUCTIBLE & CONDITIONS` dan `CLAUSES`.
