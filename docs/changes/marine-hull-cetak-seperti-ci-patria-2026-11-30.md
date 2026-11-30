# Marine Hull: cetak format Patria seperti CI contoh, klausula per section, dan VESSEL tidak dobel

- **Tanggal:** 2026-11-30
- **Branch:** `fix/marine-hull-cetak-patria`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Harry, 30 November 2026, setelah mencoba slip Marine Hull PT Patria Maritime Lines (draft 4 kapal) dari #327:

1. **"dobel bro di section vessels".** Baris VESSEL tercetak dua kali:
   - teks dari jadwal kapal, `BULK CARRIER “PATRIA NAWASENA 1” & 3 OTHERS (AS PER SCHEDULE ATTACHED)`;
   - teks yang sama, yang Harry ketik di baris Detail Tambahan "Vessel".

   Baris itu sejak #324 dicetak di bawah teks kapal, untuk kalimat tambahan seperti "INCLUDING, IF REQUIRED, NEW AND/OR ACQUIRED …". Form tidak menjelaskan hal itu.
2. **"hilangkan"** untuk kalimat di bawah tabel dokumen Jadwal Kapal: "Premium = insured value × rate. Total Sum Insured … · Total Premium …".
3. **"pakai section A / B / C sesuai slip"**, untuk daftar Clauses. Di CI contoh, CONDITIONS dikelompokkan per section:
   - klausula H&M langsung setelah CONDITIONS;
   - lalu SECTION (B) – INCREASED VALUE …;
   - lalu SECTION (C) – WAR;
   - lalu GENERAL CONDITIONS WHICH ARE APPLICABLE TO ALL SECTIONS (A), (B) & (C).
4. **"yang contoh patria format tampilan dokumen printout seperti contoh bro bisa?"**, dengan rujukan `documents/contoh slip/PT PATRIA MARITIME LINES - Closing Instruction (Finalized Slip) H&M 2025.pdf`.
5. **Format lampiran non-Patria** (Fleet Schedule PT Trijaya Global Marindo) dikerjakan di PR terpisah.

## Yang berubah

- **Cetak slip jadwal kapal format Patria mengikuti CI contoh,** di Placing Slip, Quotation Slip (termasuk Internal LCH), Cover Note, dan Closing Instruction.
  - Satu tabel "LABEL : isi" dengan label huruf besar: ASSURED, PERIOD, INTEREST, VESSEL, INSURED VALUE, Detail Tambahan (misalnya TRADING LIMITS), CONDITIONS, RATE, lalu BROKERAGE atau PREMIUM, SUBJECTIVITY, SECURITY.
  - **PERIOD:** `22ND DECEMBER 2025 TO 21ST DECEMBER 2026 BOTH DAYS INCLUSIVE, …`, akhiran tanggal superscript. Tanggal tanda tangan ditulis `JAKARTA, 30TH NOVEMBER 2026`.
  - **INTEREST:** SECTION (A) / (B) / (C) dengan wording-nya. Hanya section yang dipakai jadwal yang dicetak.
  - **VESSEL:** teks kapal tebal, dengan "(AS PER SCHEDULE ATTACHED)" di baris sendiri, lalu kalimat tambahan dari Detail Tambahan "Vessel(s)".
  - **TRADING LIMITS dan isian Detail Tambahan lain:** baris "APPLICABLE TO SECTION …" dicetak tebal bergaris bawah.
  - **CONDITIONS:**
    - kalimat pengantar dan deductible;
    - klausula per section dengan wording lengkap: judul tebal bergaris bawah, atau judul saja bila wording kosong, tanpa nomor;
    - special conditions di akhir, satu paragraf per baris.

    Karena wording sudah di CONDITIONS, lampiran CLAUSE WORDINGS tidak dicetak.
  - **RATE:** "AS PER SCHEDULE ATTACHED".
  - **Placing Slip dan CI (ke asuransi)** persis contoh, tanpa tabel premi. BROKERAGE ditulis `15% (EXCL. VAT)`. Premi per kapal ada di dokumen Jadwal Kapal.
  - **Quotation Slip dan Cover Note (ke tertanggung)** mencetak baris PREMIUM: premi per section, total premium, lalu discount, admin cost, stamp duty, dan total payable.
  - **SECURITY:** `PT ASURANSI ASTRA BUANA – 100% SHARE`. Co-insurance mencetak perannya, misalnya `(AS LEADER)`.
  - **Tanda tangan CI** seperti contoh: nama broker di atas tanda tangan, dan CONFIRM & ACCEPTANCE untuk asuransi. Placing Slip, Quotation Slip, dan Cover Note memakai blok tanda tangan yang sama dengan sebelumnya.
  - **Tidak dicetak, ikut contoh:** Type of Cover dan Correspondence Address.
  - Format MHL tetap memakai cetak bawaan.
- **Klausula slip jadwal kapal dikelompokkan per section.**
  - Di form, pilihan kelompok tiap klausula bukan lagi judul bebas, melainkan:
    - Patria: Section (A) H&M, Section (B) IV, Section (C) War, General Conditions;
    - MHL: General Conditions, Section 1, Section 2, Section 3.

    Hanya section yang dipakai jadwal yang muncul.
  - Urutan kelompok di form dan cetak selalu seperti contoh:
    - Patria: (A), (B), (C), General;
    - MHL: GENERAL CONDITIONS dulu, lalu SECTION 1, 2, 3, seperti signed slip MHL.
  - **Judul cetak:**
    - Patria: Section (A) tanpa judul, seperti CI; `SECTION (B) – INCREASED VALUE AND/OR DISBURSEMENTS INCLUDING EXCESS LIABILITIES`; `SECTION (C) – WAR`; `GENERAL CONDITIONS WHICH ARE APPLICABLE TO ALL SECTIONS (A), (B) & (C)`, dengan daftar section mengikuti yang dipakai;
    - MHL: `GENERAL CONDITIONS`, `SECTION 1`, `SECTION 2`, `SECTION 3`.
  - Kelompok disimpan di `clauseGroups` sebagai token `hull:hm`, `hull:iv`, `hull:war`, `hull:general`, jadi judulnya ikut format dan section saat dicetak.
  - Klausula tanpa kelompok dari slip lama:
    - Patria: dianggap Section (A);
    - MHL: dicetak paling atas tanpa judul.
- **VESSEL tidak dobel.**
  - **Cetak:** baris Detail Tambahan "Vessel(s)" yang mengulang teks kapal jadwal tidak dicetak:
    - baris yang diawali teks kapal pertama, misalnya `BULK CARRIER “PATRIA NAWASENA 1”`, atau memuat namanya bertanda kutip;
    - lanjutan "(AS PER SCHEDULE ATTACHED)" di baris berikutnya.

    Kalimat lain di baris itu tetap dicetak. Slip Harry yang sudah ada langsung tercetak benar tanpa diedit.
  - **Form:** baris "Vessel(s)" di Detail Tambahan slip jadwal kapal menampilkan teks VESSEL yang dibuat otomatis, dengan petunjuk bahwa baris itu hanya untuk kalimat tambahan. Placeholder-nya contoh kalimat "INCLUDING, IF REQUIRED, NEW AND/OR ACQUIRED …".
- **Dokumen Jadwal Kapal:** kalimat "Premium = insured value × rate … Total Sum Insured … · Total Premium …" di bawah tabel dihapus.

## File utama

- `lib/marine-hull.ts`:
  - `usesHullCiLayout`;
  - `vesselNoteText`;
  - `clauseHeading` per section;
  - kelompok klausula: `hullClauseGroupOf`, `hullClauseHeading`, `hullClauseOptions`, `hullClauseGroupsForForm`, `hullClauseBlocks`, `hullClauseOrder`.
- `components/documents/hull-documents.tsx`:
  - `HullCiBody`, `HullCiSignature`, `OrdinalDate`;
  - VESSEL tanpa dobel;
  - footer Jadwal Kapal dihapus.
- `components/documents/slip-documents.tsx`: PS, QS, CN, dan CI memakai `HullCiBody` untuk format Patria.
- `components/documents/doc-blocks.tsx`:
  - `clauseGroups` per section untuk slip jadwal kapal;
  - `place` tanda tangan boleh berupa elemen.
- `components/underwriting/clause-picker.tsx`: mode `fixedGroups` (pilihan kelompok tetap, urutan otomatis).
- `components/underwriting/placing-slip-form.tsx` dan `components/underwriting/slip-detail-rows.tsx`: kelompok section dan petunjuk baris Vessel(s).
- `tests/marine-hull.test.ts`.

## Dampak

- **Database:** tidak ada migrasi. `slip_clauses.group_title` menyimpan token kelompok.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah tambahan.
- **Slip lama:**
  - Slip Marine Hull jadwal kapal format Patria langsung tercetak dengan format baru.
  - Slip COB lain dan Marine Hull tanpa jadwal kapal tidak berubah.
  - Word export Cover Note belum memakai format ini.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 474 lolos. Tes baru:
  - baris Vessel(s) yang mengulang teks kapal dibuang, kalimat tambahan tetap;
  - urutan dan judul kelompok klausula Patria, termasuk klausula tanpa kelompok, section yang tidak dipakai, dan judul bebas lama;
  - urutan dan judul kelompok klausula MHL.
- **Lokal, Playwright,** slip Marine Hull Patria 4 kapal seperti slip Harry:
  - baris Vessels dobel, Trading Limits, deductible Clause 12, special conditions;
  - 7 klausula di (A), (B), (C), dan General;
  - Astra Buana 100%.

  Hasilnya:
  - **Form:** klausula terkelompok per section dengan judul Section (A) – Hull, Materials & Machinery dst. Petunjuk tampil di baris Vessels.
  - **Cetak PS, QS Internal, CN, dan CI:** seperti CI contoh, VESSEL sekali, CONDITIONS per section dengan wording. PS dan CI tanpa tabel premi; QS dan CN dengan PREMIUM.
  - **Format MHL** (format slip uji diganti sementara): cetak bawaan, klausula GENERAL CONDITIONS lalu SECTION 1, 2, 3, VESSEL tidak dobel.
  - **Jadwal Kapal:** tanpa kalimat di bawah tabel.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
