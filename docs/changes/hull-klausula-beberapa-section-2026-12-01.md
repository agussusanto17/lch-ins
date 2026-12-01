# Marine Hull: klausula yang sama di beberapa section

- **Tanggal:** 2026-12-01
- **Branch:** `feat/hull-klausula-beberapa-section`
- **PR:** (diisi setelah PR dibuat)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Harry, 1 Desember 2026, dengan potongan slip Marine Hull Section (B): "klausula ini kan ada 2 di Hull & machinery dan di Increased value, ini gimana ya? gw mau buat di master clauses ga bisa dobel dibilang sudah ada".

Klausulanya VIOLENT THEFT, PIRACY AND BARRATRY EXCLUSION CLAUSE JH2005/046. Di CI Patria klausula ini dicetak di Section (A) setelah Institute Time Clauses – Hulls, lalu sekali lagi di SECTION (B) setelah Institute Time Clauses – Hulls – Disbursements and Increased Value.

Sejak #328, kelompok section disimpan per klausula: satu klausula master hanya bisa masuk satu section. Untuk mencetaknya dua kali, Harry mencoba membuat clause baru dengan judul sama di Master Clauses, dan itu ditolak (judul dan kelompok master harus unik). Membuat clause dobel di master memang bukan jalan keluarnya.

## Yang berubah

- **Slip Marine Hull berjadwal kapal** (format Patria, Fleet Schedule, maupun MHL): satu clause master bisa dipasang di beberapa section, misalnya Section (A), Section (B), dan General Conditions. Master Clauses tetap satu.
- **Picker klausula di kartu Deductible & Clauses:**
  - pilihan baru **Pasang ke** (Section (A) H&M, Section (B) IV, Section (C) War, General Conditions);
  - klik klausula di daftar master memasang atau melepasnya di section itu saja;
  - centang di daftar master mengikuti section tujuan, dan label seperti "Section (A)" menandai section lain yang sudah memakai klausula itu;
  - urutan (naik/turun) dan Edit wording berlaku per section;
  - wording yang sudah diedit ikut disalin saat klausula dipasang di section lain;
  - dropdown section di tiap baris tidak bisa memindahkan klausula ke section yang sudah berisi klausula yang sama;
  - tombol lepas (×) hanya melepas baris itu;
  - Pasang paket klausula masuk ke section tujuan;
  - petunjuk di atas daftar terpilih menyebut klausula untuk dua section tidak perlu dibuat dobel di Master Clauses.
- **Cetak PS, QS, CN, CI, dan Word Cover Note:** klausula dicetak di setiap section tempat ia dipasang, sesuai urutan section itu. Deductible tetap tepat di bawah ITC Section (A) (#336).
- **Data:**
  - **Baris `slip_clauses`:** satu baris per klausula per kelompok. Section Marine Hull tetap disimpan di `group_title` (token `hull:hm`, `hull:iv`, dst.), dan sort order per baris.
  - **Kunci di form:** pemasangan kedua memakai kunci `<id master>#2` dst. (`clauseMasterId`, `clauseCopyKey`, `slipClauseKeys` di `lib/clause-groups.ts`), supaya override wording dan urutan tersimpan per section.
  - **Simpan:** server mengambil clause master dari kunci itu dan menolak dua baris klausula yang sama di kelompok yang sama.
- **Tidak berubah:**
  - Property dan CAR/EAR ber-section tetap satu klausula di satu kelompok (aturan #118);
  - slip tanpa section dengan judul kelompok bebas tetap satu kelompok per klausula di picker;
  - Master Clauses tetap menolak judul dobel.

## File utama

- `lib/clause-groups.ts`: kunci pemasangan (`clauseMasterId`, `clauseCopyKey`, `slipClauseKeys`), `clauseKeyInGroup`, `clauseGroupsOfMaster`, `addClauseToGroup`.
- `components/underwriting/clause-picker.tsx`: Pasang ke, centang per section, label section lain, lepas per baris, dropdown terkunci.
- `lib/server/placing-slips.ts`: muat kunci per pemasangan, simpan satu baris per klausula per kelompok.
- `lib/data/clauses.ts` (`resolveSlipClauses`): kunci `<id>#n` mengambil isi masternya.
- `lib/validation.ts`: cek klausula dobel Property membandingkan id master.
- `lib/marine-hull.ts`: label pendek section di pilihan kelompok.
- `components/underwriting/placing-slip-form.tsx`: petunjuk kelompok klausula Marine Hull.
- `prisma/schema.prisma` dan migrasi `20261201150000_klausula_beberapa_section`.
- `tests/clause-groups.test.ts` dan `tests/marine-hull.test.ts`.

## Dampak

- **Database:**
  - migrasi `20261201150000_klausula_beberapa_section` mengganti unique index `slip_clauses (slip_id, section, clause_id)` menjadi `(slip_id, section, clause_id, group_title)`;
  - tidak ada kolom baru, dan data lama tetap memenuhi index baru.
- **Env:** tidak ada.
- **Deploy:** migrasi jalan otomatis saat build (Vercel dan VPS).
- **Slip lama:** tidak berubah. Untuk mencetak klausula di section lain, buka slip, pilih section di Pasang ke, lalu klik klausulanya.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 491 lolos. Tes baru:
  - kunci pemasangan;
  - pasang di section lain (posisi di akhir section, wording editan ikut, tidak dobel);
  - `resolveSlipClauses` untuk kunci `<id>#2`;
  - cetak CONDITIONS Patria dengan VIOLENT THEFT di (A) dan (B), urut per section, deductible tetap di bawah ITC.
- `prisma migrate deploy` lokal lolos. `prisma migrate diff` tidak menunjukkan selisih untuk `slip_clauses`.
- **Lokal, Playwright,** slip Patria 4 kapal dengan klausula dipasang lewat Pasang ke:
  - **Klausula yang dipasang:**
    - (A): ITC Hulls, VIOLENT THEFT, Parts Removed, Pilots;
    - (B): ITC Disbursements and IV, VIOLENT THEFT, Including All Other Clause;
    - (C): War;
    - General: LMA3100.
  - **Daftar master:** dengan Pasang ke Section (B), VIOLENT THEFT tercentang dengan label "Section (A)".
  - **Simpan dan muat ulang:** dua baris `slip_clauses` untuk VIOLENT THEFT (`hull:hm` dan `hull:iv`), dan form menampilkan keduanya di section masing-masing.
  - **Cetak PS dan CI:** sama seperti CI Patria.
    - CONDITIONS: ITC, deductible, VIOLENT THEFT, Parts Removed, Pilots;
    - SECTION (B): ITC IV, VIOLENT THEFT, Including All Other;
    - lalu SECTION (C) dan GENERAL CONDITIONS.
  - **Interaksi:**
    - dropdown VIOLENT THEFT di (B) mengunci Section (A);
    - klik master saat Pasang ke Section (A) hanya melepas yang di (A);
    - tombol × di (B) hanya melepas baris itu.
  - Slip uji dan sesi uji dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Kunci `<id master>#n`** hanya hidup di form dan data slip. Kode yang mencari clause master dari `clauseIds` harus memakai `clauseMasterId`.
- **Picker kelompok bebas** (slip tanpa section non-Marine Hull) belum memakai Pasang ke. Server dan database sudah menerima klausula yang sama di dua kelompok, jadi kalau nanti diminta, cukup picker yang diubah.
