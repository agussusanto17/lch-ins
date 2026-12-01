# Health: lampiran daftar peserta beserta plannya

- **Tanggal:** 2026-12-01
- **Branch:** `feat/health-daftar-peserta`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

#333 menambah perhitungan premi Health dari jumlah peserta per produk, plan, dan kategori. Untuk draft WA ke Harry, Agus menjawab: "perlu ada lampiran nama nama pesertanya bro dan masuk plan mana".

## Yang berubah

- **Daftar Peserta untuk slip Health,** memakai fitur daftar peserta PA/Travel. Tidak ada sum insured per orang.
  - **Kolom:** Nama (wajib), No. Identitas, Tanggal Lahir, Jenis Kelamin, **Hubungan** (Karyawan, Istri, Suami, Anak), dan **Plan** (wajib).
  - **Template dan impor Excel peserta Health:**
    - baris tanpa plan gagal dengan pesan "Plan kosong";
    - judul kolom seperti Status, Relationship, Level, atau Grade juga dikenali.
  - **Ringkasan jumlah peserta per plan** di form, misalnya PLAN 1: 41 · PLAN 2: 309.
  - **Peringatan di form** bila jumlah orang di daftar berbeda dengan jumlah peserta di Perhitungan Premi Peserta.
  - **Release** mewajibkan nama dan plan setiap peserta.
- **Kolom baru `slip_participants.relationship`** untuk hubungan peserta. Plan memakai kolom `level` yang sudah ada; PA memakai kolom yang sama untuk level jabatan dengan alias "plan".
- **Cetak PS, QS, CN, dan CI:**
  - baris **Participants** "N participants, as per list attached";
  - lampiran **DAFTAR PESERTA**: ringkasan jumlah per plan, lalu No, Nama, No. Identitas, Hubungan, Plan, Tgl Lahir, Jenis Kelamin, Usia pada tanggal mulai polis, dan total peserta;
  - Word export Cover Note menulis baris Participants.
- **Peserta Health tidak menjadi daftar peserta polis,** sama seperti Travel (#331). Daftar peserta polis tetap khusus PA, karena klaim polis berdaftar peserta mewajibkan manfaat PA.
- **PA tidak berubah.** Template dan lampiran PA tetap memakai kolomnya sendiri, tanpa kolom Hubungan.

## File utama

- `lib/slip-participants.ts`:
  - mode `health`, `HEALTH_PARTICIPANT_KEYS`, `PA_PARTICIPANT_KEYS`, kolom Hubungan;
  - impor wajib plan, `participantIssues`;
  - `participantsPerPlan` dan `healthParticipantsText`.
- `components/underwriting/slip-participants.tsx`: kolom dan template Health, ringkasan per plan.
- `components/underwriting/placing-slip-form.tsx`: kartu Daftar Peserta Health dan peringatan jumlah.
- `components/documents/doc-blocks.tsx`: baris Participants dan lampiran DAFTAR PESERTA Health.
- `lib/cover-note-docx.ts`.
- `lib/server/placing-slips.ts`, `lib/participant-schema.ts`, `lib/data/types.ts`: kolom relationship.
- `prisma/schema.prisma` dan migrasi `20261201090000_hubungan_peserta`.
- `tests/health.test.ts`.

## Dampak

- **Database:** migrasi `20261201090000_hubungan_peserta` menambah kolom `slip_participants.relationship` (TEXT, boleh NULL).
- **Env:** tidak ada.
- **Deploy:** migrasi jalan otomatis saat build (Vercel dan VPS).
- **Slip PA, Travel, dan COB lain tidak berubah.**

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 486 lolos. Tes baru: impor peserta Health (hubungan dibaca, baris tanpa plan gagal), jumlah per plan, teks Participants, dan aturan release.
- **Lokal, Playwright,** slip Health Salam Pacific dengan perhitungan premi 762 peserta, ditambah impor 10 peserta contoh (Plan 1 sampai 4):
  - **Form:** ringkasan "PLAN 1: 3 · PLAN 2: 3 · PLAN 3: 3 · PLAN 4: 1", dan peringatan 10 orang vs 762 peserta muncul.
  - **Cetak Placing Slip:** baris Participants, dan lampiran DAFTAR PESERTA dengan Hubungan, Plan, dan usia.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
