# Travel Insurance: daftar tertanggung dan tabel manfaat (Schedule of Benefits)

- **Tanggal:** 2026-11-30
- **Branch:** `feat/travel-tertanggung-manfaat`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Agus, 30 November 2026: "kita sudah kerjakan placing form dan print terkait travel belum?", lalu "kerjakan travel dulu". Rujukannya contoh no. 34 Harry, `documents/contoh slip/Renewal Quotation Slip 2025 Zurich Travel Insurance - SOEGIANTO & Family - Personal - L6ZZ84.pdf`:

- **Informasi jaminan:** Coverage Area Worldwide, Benefit Plan Premiere, Type of Insured Family, Policy Type Annual 180, Additional Benefit Proteksi Covid-19.
- **Daftar calon pemegang polis:** 5 orang dengan nomor identitas atau paspor, tanggal lahir, dan usia.
- **Tabel manfaat** (A sampai H) dengan limit International dan Domestic, termasuk limit teks seperti "Actual Cost", "750,000/day, max 22,250,000", dan limit per usia.

Sejak #292 (20 November), Type of Cover 1208 Travel Insurance sudah punya label Detail Tambahan. Tetapi:

- lima tertanggung harus diketik di Interest Insured, karena daftar peserta hanya ada untuk General Accident;
- tabel manfaat hanya bisa dilampirkan sebagai berkas.

## Yang berubah

- **Daftar Tertanggung untuk slip Travel Insurance** (Miscellaneous, type of cover bernama "Travel").
  - Memakai fitur daftar peserta PA, tanpa sum insured, jabatan, lokasi kerja, dan ahli waris.
  - **Kolom:** Nama (wajib), No. Identitas / Paspor, Tanggal Lahir, dan Jenis Kelamin.
  - **Template dan impor Excel:**
    - template tertanggung Travel; judul kolom seperti daftar Zurich ("Nomor Identitas / Identity Number") juga dikenali;
    - impor tidak mewajibkan kolom Sum Insured.
  - **Release:** cukup mewajibkan nama tiap tertanggung. PA tetap mewajibkan nama dan sum insured.
  - **Interest Insured dan premi tetap diisi sendiri,** misalnya premi Flat. Daftar tertanggung tidak mengubah Interest Insured seperti pada PA.
- **Tabel Manfaat (Schedule of Benefits)** untuk slip Travel Insurance:
  - Kolom NO, Manfaat, dan kolom limit, bawaannya International dan Domestic. Judul kolom bisa diganti, dan kolom limit bisa ditambah sampai 4.
  - Limit ditulis sebagai teks apa adanya.
  - Baris berpenanda huruf (A., B.) menjadi judul kelompok dan dicetak tebal.
  - Template Excel, Upload Excel (judul BENEFIT atau MANFAAT, kolom setelahnya menjadi kolom limit, angka ditulis dengan pemisah ribuan), dan Unduh Excel.
  - Tersimpan di `placing_slips.benefit_schedule` (JSONB), dan ikut saat slip diduplikasi atau di-renew.
- **Label Detail Tambahan "Additional Benefit"** untuk Travel Insurance (1208), setelah Policy Type, lewat migrasi.
- **Cetak PS, QS, CN, dan CI:**
  - Baris **Insured Person**: satu orang ditulis nama, nomor identitas, dan tanggal lahir. Lebih dari satu: **Insured Persons** "N persons, as per list attached".
  - Lampiran **DAFTAR TERTANGGUNG**: No, Nama, No. Identitas / Paspor, Tgl Lahir, Jenis Kelamin, Usia pada tanggal mulai polis, tanpa sum insured.
  - Baris **Benefits** "As per Schedule of Benefits attached", dengan lampiran **SCHEDULE OF BENEFITS** berupa tabel manfaat per kolom.
- **Word export Cover Note:** semua tertanggung ditulis di baris Insured Person(s), karena Word tidak membawa lampiran.
- **Polis dari slip hanya menyalin peserta slip General Accident.** Tertanggung Travel tidak menjadi daftar peserta polis. Server klaim mewajibkan peserta dan jenis manfaat PA untuk polis berdaftar peserta, sedangkan form klaim hanya menampilkan pilihan itu untuk polis PA. Kalau ikut tersalin, klaim polis Travel tidak bisa disimpan.

## File utama

- `lib/slip-participants.ts`: `isTravelSlip`, `participantMode`, `travelInsuredText`, impor mode Travel, `participantIssues`.
- `lib/benefit-schedule.ts` (baru): tipe, pembersih JSON, baca Excel, dan template.
- `components/underwriting/slip-benefit-schedule.tsx` (baru): editor Tabel Manfaat.
- `components/underwriting/slip-participants.tsx`: mode Travel.
- `components/underwriting/placing-slip-form.tsx`: kartu Daftar Tertanggung dan Tabel Manfaat.
- `components/documents/doc-blocks.tsx`: baris Insured Person(s) dan Benefits, lampiran DAFTAR TERTANGGUNG, `BenefitScheduleAppendix`.
- `components/documents/slip-documents.tsx`: lampiran di keempat dokumen.
- `lib/server/placing-slips.ts`, `app/(app)/placement/actions.ts`, `lib/data/types.ts`, `lib/slip-audit.ts`, `components/audit/audit-fields.ts`: simpan, baca, salin, dan audit tabel manfaat.
- `lib/server/policies.ts`: peserta polis hanya dari slip General Accident.
- `lib/cover-note-docx.ts`.
- `prisma/schema.prisma` dan migrasi `20261130120000_travel_tabel_manfaat`.
- `tests/travel.test.ts`.

## Dampak

- **Database:** migrasi `20261130120000_travel_tabel_manfaat`.
  - Menambah kolom `placing_slips.benefit_schedule` (JSONB, boleh NULL).
  - Menambah label "Additional Benefit" ke `cover_types.detail_labels` untuk kode 1208. Label yang sudah ada tidak diubah.
- **Env:** tidak ada.
- **Deploy:** migrasi jalan otomatis saat build (Vercel dan VPS).
- **Slip dan polis lain tidak berubah.** Slip Travel lama yang tertanggungnya ditulis di Interest Insured tetap tercetak seperti sebelumnya.
- **Belum:**
  - Health (proposal MAG Salam Pacific), menyusul sesuai urutan Agus;
  - Word export Cover Note belum memuat tabel manfaat.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 480 lolos. Tes baru (`tests/travel.test.ts`):
  - mode Travel;
  - impor 5 tertanggung Zurich tanpa kolom Sum Insured, dengan cek release;
  - teks Insured Person(s);
  - baca tabel manfaat dari Excel: judul, kolom International/Domestic, angka berpemisah, limit dua baris, baris judul kelompok;
  - pembersihan tabel tersimpan.
- **Lokal, Playwright:** slip baru Miscellaneous › Travel Insurance "SOEGIANTO & FAMILY".
  - Detail Tambahan terisi enam label, termasuk Additional Benefit.
  - Impor 5 tertanggung dari Excel: dibaca 5, diimpor 5.
  - Upload tabel manfaat 32 baris (A sampai H).
  - Simpan Draft, lalu cetak Placing Slip:
    - baris Insured Persons dan Benefits;
    - DAFTAR TERTANGGUNG dengan usia 48, 44, 16, 12, 7, sama dengan daftar Zurich;
    - SCHEDULE OF BENEFITS dengan kolom International dan Domestic.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
