# Marine Hull: klausula lampiran setelah tanda tangan

- **Tanggal:** 2026-12-01
- **Branch:** `feat/hull-klausula-lampiran`
- **PR:** (diisi setelah PR dibuat)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Agus, 1 Desember 2026, dengan contoh `documents/contoh slip/PT PATRIA MARITIME LINES - Quotation Slip H&M 2026.pdf`: "ada klausula setelah halaman signed".

QS Patria 2026 menulis di akhir GENERAL CONDITIONS "12 + 12 MONTHS BREAK AND REVIEW CLAUSE AND CONTINUITY BONUS CLAUSE AS ATTACHED.". Halaman 7, sesudah tanda tangan, memuat dua klausula itu lengkap: judul tebal bergaris bawah lalu wording, termasuk butir bernomor.

Cetak Marine Hull format CI (#328) mencetak semua klausula di CONDITIONS dan tidak punya halaman klausula setelah tanda tangan.

## Yang berubah

- **Kelompok klausula baru "Lampiran setelah TTD"** di pilihan Pasang ke slip Marine Hull format Patria dan Fleet Schedule, setelah General Conditions.
  - Klausula di kelompok ini tidak dicetak di CONDITIONS.
  - PS, QS, Quotation Internal, CN, dan CI mencetaknya di halaman baru setelah tanda tangan, urut seperti di form, dengan format seperti klausula CI lainnya: judul tebal bergaris bawah lalu wording lengkap.
  - Kalimat rujukannya, misalnya "… AS ATTACHED.", tetap diisi sendiri sebagai klausula atau Special Conditions di General Conditions.
- **Format MHL tidak mendapat pilihan ini,** karena signed slip MHL sudah mencetak semua wording di CLAUSE WORDINGS setelah tanda tangan.
- **Daftar CLAUSES yang tidak memakai layout CI** (Word Cover Note dan format MHL) mencetak klausula lampiran sebagai kelompok terakhir berjudul ATTACHED CLAUSES.
- **Petunjuk kelompok klausula** di form menjelaskan Lampiran setelah TTD.
- **Data:** token kelompok `hull:attached` di `clauseGroups`, sama seperti token section. Tidak ada perubahan skema.

## File utama

- `lib/marine-hull.ts`: kelompok `attached`, urutan (selalu terakhir), judul ATTACHED CLAUSES, pilihan form, dan `group` di `hullClauseBlocks`.
- `components/documents/doc-blocks.tsx`: `ClauseGroup.attached`.
- `components/documents/hull-documents.tsx`: `HullConditions` tanpa klausula lampiran, dan `HullAttachedClauses` setelah tanda tangan.
- `components/documents/slip-documents.tsx`: halaman klausula lampiran di PS, QS, CN, dan CI.
- `components/underwriting/placing-slip-form.tsx`: petunjuk.
- `tests/marine-hull.test.ts`.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah khusus. Setelah merge, sinkronkan fork.
- **Slip lama:** tidak berubah. Klausula tetap di section asalnya sampai dipindah ke Lampiran setelah TTD.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 492 lolos. Tes baru:
  - klausula lampiran urut terakhir dan ditandai `attached`;
  - CONDITIONS tanpa lampiran, dengan deductible tetap di bawah ITC;
  - format MHL tanpa pilihan Lampiran.
- **Lokal, Playwright,** slip Patria 4 kapal dengan klausula:
  - **Section (A):** ITC Hulls, VIOLENT THEFT, Parts Removed.
  - **Section (B):** ITC IV, VIOLENT THEFT.
  - **General:** LMA3100 dan "12 + 12 MONTHS BREAK AND REVIEW CLAUSE AND CONTINUITY BONUS CLAUSE AS ATTACHED.".
  - **Lampiran setelah TTD:** Break and Review Clause dan Continuity Bonus Clause, dengan butir 1 dan 2 bergaris bawah. Keduanya master clause uji sementara di database lokal.
  - **Form:** kelompok "Lampiran setelah tanda tangan" tampil setelah General Conditions, dan tetap ada setelah simpan dan muat ulang.
  - **Cetak:**
    - QS dan CI 3 halaman: CONDITIONS dan tanda tangan di halaman 2, lalu Break and Review dan Continuity Bonus di halaman 3, seperti halaman 7 QS Patria 2026;
    - PS dan CN dicetak tanpa galat.
  - Slip uji, master clause uji, dan sesi uji dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Master clause untuk Break and Review dan Continuity Bonus** dibuat sendiri oleh Team LCH di Master Clauses. Angka dan tahun polis di wording-nya bisa diedit per slip lewat Edit wording.
- **Continuity bonus belum dihitung sistem.** Bonus 5% upfront dan 10% di akhir periode hanya dicetak sebagai klausula, belum menjadi diskon atau pengembalian premi.
