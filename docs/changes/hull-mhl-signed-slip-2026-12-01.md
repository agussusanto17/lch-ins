# Marine Hull: cetak format MHL seperti signed slip LCH Singapore, kertas A4

- **Tanggal:** 2026-12-01
- **Branch:** `feat/hull-mhl-signed-slip`
- **PR:** (diisi setelah PR dibuat)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Harry, 1 Desember 2026:

- "kertas cetakan ukurannya A4 ya bro".
- Dengan `documents/contoh slip/Signed Slip_MHL -  PT. Salam Pacific Indonesia Lines_2022.pdf` (21 halaman A4): "contoh ini belum dibuat ya bro templatenya … ikutin format ini bro … soalnya ini bisnis singapore".

Sejak #324, slip Marine Hull format MHL dicetak dengan layout slip biasa: INTEREST INSURED, CLAUSES dengan judul SECTION 1/2/3, RATE & PREMIUM, dan CLAUSE WORDINGS bernomor. Jadwal Kapal MHL dicetak di A3 landscape.

Signed slip contoh berbentuk lain:

1. Baris ASSURED, PERIOD, INTERESTS (SECTION 1/2/3 bergaris bawah), VESSELS, INSURED VALUE, dan TRADING LIMITS.
2. GENERAL CONDITIONS (daftar judul).
3. MAIN CONDITIONS per section, dengan sub judul "APPLICABLE TO …" dan Clause 12 deductible.
4. ADDITIONAL CONDITIONS per section, WARRANTIES, dan SHARE.
5. Halaman **RATE / DEDUCTIONS AND ADDRESS SECTION**: RATE, BROKERAGE, ASSURED'S ADDRESS, CONFIRM & ACCEPTANCE.
6. Halaman **CLAUSE WORDINGS** per GENERAL/MAIN/ADDITIONAL CONDITIONS. Klausula yang sama di Section 1 dan 3 dicetak sekali di bawah "SECTIONS 1 AND 3".

## Yang berubah

- **Kelompok klausula format MHL di Pasang ke** (#337):
  - General Conditions;
  - Main Section 1 H&M, 2 War, 3 IV;
  - Additional Section 1, 2, 3;
  - Warranties.

  Token Main tetap token section (`hull:hm` dst.). Token baru: `hull:add-hm`, `hull:add-war`, `hull:add-iv`, dan `hull:warranty`. Klausula MHL tanpa kelompok tampil dan tercetak di General Conditions.
- **PS, QS, Quotation Internal, CN, dan CI format MHL** dicetak seperti signed slip:
  - **Halaman utama:**
    - ASSURED, PERIOD (termasuk 12 + 12 bulan, #339), INTERESTS, VESSELS dengan catatan Detail "Vessels", INSURED VALUE, WORDING;
    - Detail Tambahan seperti TRADING LIMITS, dengan judul "APPLICABLE TO …" bergaris bawah tanpa tebal;
    - GENERAL CONDITIONS, dengan Special Conditions di akhirnya;
    - MAIN CONDITIONS per section;
    - ADDITIONAL CONDITIONS per section;
    - WARRANTIES, EXCLUSIONS, dan SHARE ("100% OF 100% SHARE ACROSS ALL INTERESTS.", dari jumlah share security panel).
  - **Di daftar conditions:** judul klausula tanpa nomor. Judul yang diawali "APPLICABLE TO" dicetak sebagai sub judul bergaris bawah.
  - **Deductible per cover** dicetak di MAIN CONDITIONS section-nya, setelah Institute Time Clauses terakhir di section itu, atau di akhir section. Kalimat pengantar deductible ikut sebelum deductible pertama.
  - **Halaman baru RATE / DEDUCTIONS AND ADDRESS SECTION:**
    - RATE "100% AS PER SCHEDULE ATTACHED FOR ALL SECTIONS." dan "PER ANNUM PRO RATA. …";
    - PREMIUM per section untuk QS dan CN;
    - BROKERAGE untuk PS dan CI ("NIL." bila 0%);
    - ASSURED'S ADDRESS dari alamat korespondensi slip;
    - SUBJECTIVITY, SECURITY, INSTRUCTION (CI), dan REMARKS (CN);
    - tanda tangan dokumen menyusul di halaman ini. CI memakai CONFIRM & ACCEPTANCE seperti CI Patria.
  - **Halaman CLAUSE WORDINGS:** wording per GENERAL/MAIN/ADDITIONAL CONDITIONS dan WARRANTIES, judul bergaris bawah tanpa nomor.
    - Klausula tanpa wording tidak diulang.
    - Klausula yang sama di beberapa section dicetak sekali dengan judul gabungan, misalnya "SECTIONS 1 AND 3".
- **Kop, judul dokumen, dan nomor tetap** seperti dokumen slip lain. Tempat tanda tangan ditulis "JAKARTA, 1ST DECEMBER 2026" seperti CI Patria.
- **Jadwal Kapal format MHL kini A4 landscape** (sebelumnya A3).
  - Huruf 4,5px dan jarak sel 1px, supaya 40 kolom muat selebar A4.
  - Semua cetakan slip sekarang A4.
- **Form:** petunjuk kelompok klausula MHL menjelaskan urutan cetak signed slip. Dropdown kelompok per klausula sedikit lebih lebar untuk kelompok tetap.
- **Dihapus:** blok cetak lama MHL (`HullInterestBlock`, `HullPremiumAttached`) yang tidak terpakai lagi.

## File utama

- `lib/marine-hull.ts`:
  - kelompok `add-*` dan `warranty`, urutan, judul, pilihan form MHL;
  - `hullClauseSection`, `hullMhlPart`, `mhlSectionsHeading`, `mergeSectionWordings`, `usesHullMhlLayout`.
- `components/documents/hull-documents.tsx`:
  - `HullMhlBody` dan `HullMhlClauseWordings`;
  - `CiText` dengan judul tanpa tebal;
  - Jadwal Kapal A4.
- `components/documents/slip-documents.tsx`: layout MHL di PS, QS, CN, dan CI.
- `components/documents/doc-blocks.tsx`: `ClauseGroup.hullGroup`.
- `components/underwriting/clause-picker.tsx` dan `components/underwriting/placing-slip-form.tsx`: lebar dropdown dan petunjuk.
- `tests/marine-hull.test.ts`.

## Dampak

- **Database:** tidak ada. Token kelompok baru disimpan di `slip_clauses.group_title` seperti token lain.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah khusus. Setelah merge, sinkronkan fork.
- **Slip format Patria dan Fleet Schedule tidak berubah.**
- **Slip MHL lama:**
  - klausula section lama tercetak di MAIN CONDITIONS;
  - klausula tanpa kelompok tercetak di GENERAL CONDITIONS.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 496 lolos. Tes:
  - urutan dan judul kelompok MHL;
  - General untuk klausula tanpa kelompok;
  - pilihan Pasang ke MHL;
  - pemetaan bagian signed slip;
  - CLAUSE WORDINGS "SECTIONS 1 AND 3".
- **Lokal, Playwright,** slip Marine Hull format MHL 4 kapal, alamat "JL KARET NO. 104 / SURABAYA / INDONESIA", security Astra Buana 100%:
  - **Klausula:**
    - General: Law and Jurisdiction, Each Vessel, Special Cancellation;
    - Main 1: APPLICABLE TO VESSELS BUILT BEFORE 1980, ITC, Violent Theft;
    - Main 2: War;
    - Main 3: ITC IV, Violent Theft;
    - Additional 1: Bridging, Parts Removed, Pilots;
    - Warranties: Classed.
  - **CI 4 halaman:**
    - halaman 1–2: badan signed slip, dengan Clause 12 setelah ITC di Section 1, lalu SHARE;
    - halaman 3: RATE / DEDUCTIONS AND ADDRESS SECTION (BROKERAGE "NIL.", ASSURED'S ADDRESS, SECURITY) dan CONFIRM & ACCEPTANCE;
    - halaman 4: CLAUSE WORDINGS, dengan Violent Theft sekali di "SECTIONS 1 AND 3".
  - **QS:** PREMIUM Section 1/2/3 dan Total Payable di halaman RATE.
  - **PS dan CN:** 4 halaman A4.
  - **Jadwal Kapal MHL:** A4 landscape, 40 kolom muat (lebar minimum tabel 946px dari 1.047px).
  - Slip uji, master clause uji, dan sesi uji dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Teks panjang di MAIN/ADDITIONAL CONDITIONS** (paragraf "NOTWITHSTANDING …" dst.) dipasang sebagai master clause tanpa wording, judulnya paragraf itu sendiri. Sub judul "APPLICABLE TO …" juga master clause tanpa wording.
- **Baris tanggal dan referensi file** di akhir halaman utama contoh ("3RD JUNE 2022", "PT SPIL_SLIP_2022 / …") tidak dicetak. Tanggal ada di tanda tangan.
